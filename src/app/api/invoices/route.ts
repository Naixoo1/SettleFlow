import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import {
  businessProfiles,
  clients,
  invoices,
  milestones,
  projectItems,
  projects,
} from "@/db/schema";
import { formatIDR, todayISODate } from "@/lib/brand";
import { classifyDbError, getRequestBaseUrl, logServerError } from "@/lib/http";
import { dispatchCommunication } from "@/lib/integrations/email";
import { createPaymentLink } from "@/lib/integrations/payment";
import { generateInvoicePdf } from "@/lib/pdf/invoice";
import {
  classifyFollowupTier,
  computeInvoiceEffectiveStatus,
  formatInvoiceNumber,
} from "@/lib/validation";
import {
  finalizeWorkspaceResponse,
  generateClientAccessToken,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const dynamic = "force-dynamic";

const createInvoiceSchema = z.object({
  clientId: z.string().min(1),
  title: z.string().min(1).max(200),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  items: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        quantity: z.coerce.number().int().min(1),
        unit: z.string().max(40).optional().default("unit"),
        unitPrice: z.coerce.number().min(0),
      })
    )
    .min(1),
  discountAmount: z.coerce.number().min(0).optional().default(0),
  taxRatePercent: z.coerce.number().min(0).max(100).optional().default(11),
  notes: z.string().max(1000).optional().default(""),
});

export async function GET(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const db = await ensureDbReady();
    const today = todayISODate();
    const [allInvoices, allClients, allProjects, allMilestones] = await Promise.all([
      db
        .select()
        .from(invoices)
        .where(eq(invoices.workspaceId, ws.workspaceId))
        .orderBy(desc(invoices.createdAt)),
      db.select().from(clients).where(eq(clients.workspaceId, ws.workspaceId)),
      db.select().from(projects).where(eq(projects.workspaceId, ws.workspaceId)),
      db
        .select()
        .from(milestones)
        .where(eq(milestones.workspaceId, ws.workspaceId)),
    ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c]));
    const projectMap = new Map(allProjects.map((p) => [p.id, p]));
    const milestoneMap = new Map(allMilestones.map((m) => [m.id, m]));

    const enriched = allInvoices.map((inv) => {
      const effectiveStatus = computeInvoiceEffectiveStatus(inv, today);
      const followup = classifyFollowupTier({ ...inv, status: effectiveStatus }, today);
      return {
        ...inv,
        clientAccessToken: inv.clientAccessToken,
        clientConfirmationStatus: inv.clientConfirmationStatus,
        clientConfirmedAt: inv.clientConfirmedAt,
        clientNote: inv.clientNote,
        clientPortalPath: inv.clientAccessToken ? `/client/${inv.clientAccessToken}` : null,
        effectiveStatus,
        balanceDue: Math.max(0, inv.totalAmount - inv.paidAmount),
        followupTier: followup.tier,
        daysDelta: followup.daysDelta,
        client: clientMap.get(inv.clientId) || null,
        project: projectMap.get(inv.projectId) || null,
        milestone: inv.milestoneId ? milestoneMap.get(inv.milestoneId) || null : null,
      };
    });

    return finalizeWorkspaceResponse(
      NextResponse.json({ invoices: enriched }),
      ws
    );
  } catch (error) {
    logServerError("api/invoices", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to list invoices.") },
        { status: 500 }
      ),
      ws
    );
  }
}

export async function POST(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return finalizeWorkspaceResponse(
        NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 }),
        ws
      );
    }

    const parsed = createInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Invalid invoice payload.", issues: parsed.error.issues },
          { status: 400 }
        ),
        ws
      );
    }

    const normalizedItems = parsed.data.items.map((item) => {
      const unitPrice = Math.round(item.unitPrice);
      const lineTotal = item.quantity * unitPrice;
      return {
        name: item.name.trim(),
        quantity: item.quantity,
        unit: item.unit.trim() || "unit",
        unitPrice,
        lineTotal,
      };
    });
    const subtotal = normalizedItems.reduce((sum, item) => sum + item.lineTotal, 0);
    const discountAmount = Math.round(parsed.data.discountAmount);
    if (discountAmount > subtotal) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Discount amount cannot exceed subtotal." },
          { status: 422 }
        ),
        ws
      );
    }
    const net = Math.max(0, subtotal - discountAmount);
    const taxRatePercent = Math.round(parsed.data.taxRatePercent);
    const taxAmount = Math.round((net * taxRatePercent) / 100);
    const totalAmount = net + taxAmount;
    if (totalAmount <= 0) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Invoice total must be greater than 0." },
          { status: 422 }
        ),
        ws
      );
    }

    const title = parsed.data.title.trim();
    const notes = parsed.data.notes.trim();
    const dueDate = parsed.data.dueDate;
    const baseUrl = getRequestBaseUrl(req);
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const now = new Date().toISOString();
    const db = await ensureDbReady();

    const projectId = crypto.randomUUID();
    const milestoneId = crypto.randomUUID();
    const invoiceId = crypto.randomUUID();
    const clientAccessToken = generateClientAccessToken();
    const clientPortalPath = `/client/${clientAccessToken}`;
    const portalUrl = `${cleanBase}${clientPortalPath}`;

    const txResult = await db.transaction(async (tx) => {
      const [client] = await tx
        .select()
        .from(clients)
        .where(
          and(
            eq(clients.id, parsed.data.clientId),
            eq(clients.workspaceId, ws.workspaceId)
          )
        );
      if (!client) {
        return { ok: false as const, status: 404, error: "Client not found." };
      }

      const [profile] = await tx
        .select()
        .from(businessProfiles)
        .where(eq(businessProfiles.workspaceId, ws.workspaceId));

      const year = new Date().getFullYear();
      const prefix = profile?.invoicePrefix || "INV";
      let seq: number;

      if (profile) {
        const [updatedProfile] = await tx
          .update(businessProfiles)
          .set({
            nextInvoiceSeq: sql`${businessProfiles.nextInvoiceSeq} + 1`,
            updatedAt: now,
          })
          .where(
            and(
              eq(businessProfiles.id, profile.id),
              eq(businessProfiles.workspaceId, ws.workspaceId)
            )
          )
          .returning();
        seq = updatedProfile
          ? updatedProfile.nextInvoiceSeq - 1
          : profile.nextInvoiceSeq;
      } else {
        const existingInvoices = await tx
          .select({ id: invoices.id })
          .from(invoices)
          .where(eq(invoices.workspaceId, ws.workspaceId));
        seq = existingInvoices.length + 1;
      }

      const invoiceNumber = formatInvoiceNumber(prefix, seq, year);

      const [createdProject] = await tx
        .insert(projects)
        .values({
          id: projectId,
          workspaceId: ws.workspaceId,
          clientId: client.id,
          title,
          description: notes,
          sourceDocName: null,
          subtotalAmount: subtotal,
          discountAmount,
          taxRatePercent,
          taxAmount,
          totalAmount,
          status: "ACTIVE",
          createdAt: now,
        })
        .returning();

      const itemRows = normalizedItems.map((item) => ({
        id: crypto.randomUUID(),
        workspaceId: ws.workspaceId,
        projectId,
        ...item,
      }));
      await tx.insert(projectItems).values(itemRows);

      const [createdMilestone] = await tx
        .insert(milestones)
        .values({
          id: milestoneId,
          workspaceId: ws.workspaceId,
          projectId,
          name: "Full Payment",
          percentage: 100,
          amount: totalAmount,
          dueDate,
          status: "INVOICED",
          sortOrder: 1,
        })
        .returning();

      await tx.insert(invoices).values({
        id: invoiceId,
        workspaceId: ws.workspaceId,
        invoiceNumber,
        projectId,
        milestoneId,
        clientId: client.id,
        subtotalAmount: net,
        taxAmount,
        totalAmount,
        paidAmount: 0,
        dueDate,
        status: "SENT",
        paymentLinkUrl: portalUrl,
        paymentProvider: "SIMULATOR",
        paymentExternalId: `sim_${invoiceId}`,
        clientAccessToken,
        clientConfirmationStatus: "UNCONFIRMED",
        clientConfirmedAt: null,
        clientNote: "",
        sentAt: now,
        createdAt: now,
      });

      return {
        ok: true as const,
        invoiceNumber,
        client,
        profile: profile || null,
        project: createdProject,
        milestone: createdMilestone,
        items: itemRows,
      };
    });

    if (!txResult.ok) {
      return finalizeWorkspaceResponse(
        NextResponse.json({ error: txResult.error }, { status: txResult.status }),
        ws
      );
    }

    const { invoiceNumber, client, profile, project, milestone, items } = txResult;

    let effectivePaymentUrl = portalUrl;
    if (
      process.env.MIDTRANS_SERVER_KEY?.trim() ||
      process.env.XENDIT_SECRET_KEY?.trim()
    ) {
      try {
        const payLink = await createPaymentLink({
          invoiceId,
          invoiceNumber,
          amount: totalAmount,
          clientName: client.companyName,
          clientEmail: client.billingEmail,
          description: notes || title || invoiceNumber,
          baseUrl,
        });
        if (payLink.provider !== "SIMULATOR" && payLink.paymentLinkUrl) {
          effectivePaymentUrl = payLink.paymentLinkUrl;
          await db
            .update(invoices)
            .set({
              paymentLinkUrl: payLink.paymentLinkUrl,
              paymentProvider: payLink.provider,
              paymentExternalId: payLink.externalId,
            })
            .where(
              and(eq(invoices.id, invoiceId), eq(invoices.workspaceId, ws.workspaceId))
            );
        }
      } catch (payError) {
        logServerError("api/invoices:createPaymentLink", payError);
      }
    }

    let attachments: Array<{ filename: string; contentBase64: string }> | undefined;
    try {
      const pdfBytes = await generateInvoicePdf({
        profile,
        client,
        project,
        milestone,
        items,
        invoice: {
          invoiceNumber,
          subtotalAmount: net,
          taxAmount,
          totalAmount,
          paidAmount: 0,
          dueDate,
          status: "SENT",
          paymentLinkUrl: effectivePaymentUrl,
          createdAt: now,
        },
      });
      const safePdfName = `${invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
      attachments = [
        {
          filename: safePdfName,
          contentBase64: Buffer.from(pdfBytes).toString("base64"),
        },
      ];
    } catch (pdfError) {
      logServerError("api/invoices:generateInvoicePdf", pdfError);
    }

    try {
      const notesLine = notes ? `\nReference: ${notes}` : "";
      const paymentLine =
        effectivePaymentUrl !== portalUrl
          ? `\nExternal Payment Link: ${effectivePaymentUrl}`
          : "";
      await dispatchCommunication({
        db,
        workspaceId: ws.workspaceId,
        invoiceId,
        clientId: client.id,
        toEmail: client.billingEmail,
        subject: `Invoice ${invoiceNumber} (${formatIDR(totalAmount)})`,
        body: `Dear ${client.picName} (${client.companyName}),\n\nPlease find your invoice ${invoiceNumber} for ${formatIDR(totalAmount)}, due on ${dueDate}.${notesLine}\n\nClient Portal (view invoice, confirm, upload receipt, or pay): ${portalUrl}${paymentLine}\n\nThank you for your business.\n${profile?.businessName || "Billing Team"}`,
        tier: "INVOICE_SEND",
        paymentLinkUrl: portalUrl,
        attachments,
      });
    } catch (emailError) {
      logServerError("api/invoices:dispatchCommunication", emailError);
    }

    return finalizeWorkspaceResponse(
      NextResponse.json(
        {
          ok: true,
          id: invoiceId,
          invoiceNumber,
          clientAccessToken,
          clientPortalPath,
          totalAmount,
        },
        { status: 201 }
      ),
      ws
    );
  } catch (error) {
    logServerError("api/invoices:POST", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to create invoice.") },
        { status: 500 }
      ),
      ws
    );
  }
}
