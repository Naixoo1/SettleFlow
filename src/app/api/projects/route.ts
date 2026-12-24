import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { asc, desc, eq } from "drizzle-orm";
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

export async function GET() {
  try {
    const db = await ensureDbReady();
    const today = todayISODate();
    const [allProjects, allClients, allItems, allMilestones, allInvoices] =
      await Promise.all([
        db.select().from(projects).orderBy(desc(projects.createdAt)),
        db.select().from(clients),
        db.select().from(projectItems),
        db.select().from(milestones).orderBy(asc(milestones.sortOrder)),
        db.select().from(invoices),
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

    return NextResponse.json({ projects: enriched });
  } catch (error) {
    logServerError("api/projects:GET", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to list projects.") },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = await ensureDbReady();
    const json = await req.json();
    const parsed = createProjectSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid project payload.", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const existingClients = await db.select().from(clients);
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
      return NextResponse.json(
        { error: validation.errors[0].message, validation },
        { status: 422 }
      );
    }

    const now = new Date().toISOString();
    const projectId = crypto.randomUUID();
    await db.transaction(async (tx) => {
      let clientId = parsed.data.existingClientId || "";
      if (clientId) {
        const [found] = await tx.select().from(clients).where(eq(clients.id, clientId));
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

    return NextResponse.json({ id: projectId, ok: true }, { status: 201 });
  } catch (error) {
    logServerError("api/projects", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to create project.") },
      { status: 500 }
    );
  }
}
