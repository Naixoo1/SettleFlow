import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import {
  clients,
  invoices,
  milestones,
  projectItems,
  projects,
} from "@/db/schema";
import { todayISODate } from "@/lib/brand";
import { classifyDbError, logServerError } from "@/lib/http";
import {
  computeInvoiceEffectiveStatus,
  validateClientInput,
  validateProjectAndBudget,
} from "@/lib/validation";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const dynamic = "force-dynamic";

const createProjectSchema = z.object({
  existingClientId: z.string().nullable().optional(),
  client: z.object({
    companyName: z.string(),
    picName: z.string(),
    billingEmail: z.string(),
    phone: z.string().optional().default(""),
    address: z.string().optional().default(""),
  }),
  projectTitle: z.string(),
  description: z.string().optional().default(""),
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.coerce.number(),
      unit: z.string().optional().default("unit"),
      unitPrice: z.coerce.number(),
    })
  ),
  discountAmount: z.coerce.number().optional().default(0),
  taxRatePercent: z.coerce.number().optional().default(11),
  milestones: z.array(
    z.object({
      name: z.string(),
      percentage: z.coerce.number(),
      dueDate: z.string(),
    })
  ),
});

export async function GET(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const db = await ensureDbReady();
    const today = todayISODate();
    const [allProjects, allClients, allItems, allMilestones, allInvoices] =
      await Promise.all([
        db
          .select()
          .from(projects)
          .where(eq(projects.workspaceId, ws.workspaceId))
          .orderBy(desc(projects.createdAt)),
        db.select().from(clients).where(eq(clients.workspaceId, ws.workspaceId)),
        db
          .select()
          .from(projectItems)
          .where(eq(projectItems.workspaceId, ws.workspaceId)),
        db
          .select()
          .from(milestones)
          .where(eq(milestones.workspaceId, ws.workspaceId))
          .orderBy(asc(milestones.sortOrder)),
        db
          .select()
          .from(invoices)
          .where(eq(invoices.workspaceId, ws.workspaceId)),
      ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c]));

    const enriched = allProjects.map((proj) => {
      const items = allItems.filter((i) => i.projectId === proj.id);
      const projMilestones = allMilestones
        .filter((m) => m.projectId === proj.id)
        .map((m) => {
          const linkedInvoice = allInvoices.find(
            (inv) => inv.milestoneId === m.id && inv.status !== "CANCELLED"
          );
          return {
            ...m,
            linkedInvoice: linkedInvoice
              ? {
                  id: linkedInvoice.id,
                  invoiceNumber: linkedInvoice.invoiceNumber,
                  status: computeInvoiceEffectiveStatus(linkedInvoice, today),
                  totalAmount: linkedInvoice.totalAmount,
                  paidAmount: linkedInvoice.paidAmount,
                }
              : null,
          };
        });

      return {
        ...proj,
        client: clientMap.get(proj.clientId) || null,
        items,
        milestones: projMilestones,
      };
    });

    return finalizeWorkspaceResponse(
      NextResponse.json({ projects: enriched }),
      ws
    );
  } catch (error) {
    logServerError("api/projects:GET", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to list projects.") },
        { status: 500 }
      ),
      ws
    );
  }
}

export async function POST(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const db = await ensureDbReady();
    const json = await req.json();
    const parsed = createProjectSchema.safeParse(json);
    if (!parsed.success) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Invalid project payload.", issues: parsed.error.issues },
          { status: 400 }
        ),
        ws
      );
    }

    const existingClients = await db
      .select()
      .from(clients)
      .where(eq(clients.workspaceId, ws.workspaceId));
    const draft = {
      ...parsed.data,
      items: parsed.data.items.map((it) => ({
        ...it,
        lineTotal: Math.round(it.quantity * it.unitPrice),
      })),
    };

    const validation = validateProjectAndBudget(
      draft,
      todayISODate(),
      existingClients
    );
    if (!validation.valid || !validation.computed) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: validation.errors[0].message, validation },
          { status: 422 }
        ),
        ws
      );
    }

    const now = new Date().toISOString();
    const projectId = crypto.randomUUID();
    await db.transaction(async (tx) => {
      let clientId = parsed.data.existingClientId || "";
      if (clientId) {
        const [found] = await tx
          .select()
          .from(clients)
          .where(
            and(
              eq(clients.id, clientId),
              eq(clients.workspaceId, ws.workspaceId)
            )
          );
        if (!found) clientId = "";
      }
      if (!clientId) {
        const dup = validateClientInput(draft.client, existingClients);
        if (dup.duplicateMatch) {
          clientId = dup.duplicateMatch.id;
        } else {
          clientId = crypto.randomUUID();
          await tx.insert(clients).values({
            id: clientId,
            workspaceId: ws.workspaceId,
            companyName: draft.client.companyName.trim(),
            picName: draft.client.picName.trim(),
            billingEmail: draft.client.billingEmail.trim(),
            phone: draft.client.phone.trim(),
            address: draft.client.address.trim(),
            createdAt: now,
          });
        }
      }

      await tx.insert(projects).values({
        id: projectId,
        workspaceId: ws.workspaceId,
        clientId,
        title: draft.projectTitle.trim(),
        description: draft.description.trim(),
        subtotalAmount: validation.computed!.subtotalAmount,
        discountAmount: validation.computed!.discountAmount,
        taxRatePercent: Math.round(draft.taxRatePercent),
        taxAmount: validation.computed!.taxAmount,
        totalAmount: validation.computed!.totalAmount,
        status: "ACTIVE",
        createdAt: now,
      });

      for (const item of draft.items) {
        await tx.insert(projectItems).values({
          id: crypto.randomUUID(),
          workspaceId: ws.workspaceId,
          projectId,
          name: item.name.trim(),
          quantity: Math.round(item.quantity),
          unit: item.unit.trim() || "unit",
          unitPrice: Math.round(item.unitPrice),
          lineTotal: item.lineTotal,
        });
      }

      for (let i = 0; i < draft.milestones.length; i++) {
        const m = draft.milestones[i];
        await tx.insert(milestones).values({
          id: crypto.randomUUID(),
          workspaceId: ws.workspaceId,
          projectId,
          name: m.name.trim(),
          percentage: Math.round(m.percentage),
          amount: Math.round((validation.computed!.totalAmount * m.percentage) / 100),
          dueDate: m.dueDate,
          status: "PENDING",
          sortOrder: i + 1,
        });
      }
    });

    return finalizeWorkspaceResponse(
      NextResponse.json({ id: projectId, ok: true }, { status: 201 }),
      ws
    );
  } catch (error) {
    logServerError("api/projects", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to create project.") },
        { status: 500 }
      ),
      ws
    );
  }
}
