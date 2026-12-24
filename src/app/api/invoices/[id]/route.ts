import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import {
  businessProfiles,
  clients,
  invoices,
  milestones,
  projectItems,
  projects,
} from "@/db/schema";
import { todayISODate } from "@/lib/brand";
import { classifyDbError, logServerError } from "@/lib/http";
import { computeInvoiceEffectiveStatus } from "@/lib/validation";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = await ensureDbReady();
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, id));
    if (!inv) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    const [profileRows, clientRows, projectRows, milestoneRows, items] =
      await Promise.all([
        db.select().from(businessProfiles),
        db.select().from(clients).where(eq(clients.id, inv.clientId)),
        db.select().from(projects).where(eq(projects.id, inv.projectId)),
        inv.milestoneId
          ? db.select().from(milestones).where(eq(milestones.id, inv.milestoneId))
          : Promise.resolve([]),
        db.select().from(projectItems).where(eq(projectItems.projectId, inv.projectId)),
      ]);

    const effectiveStatus = computeInvoiceEffectiveStatus(inv, todayISODate());

    return NextResponse.json({
      invoice: {
        ...inv,
        effectiveStatus,
        balanceDue: Math.max(0, inv.totalAmount - inv.paidAmount),
        profile: profileRows[0] || null,
        client: clientRows[0] || null,
        project: projectRows[0] || null,
        milestone: milestoneRows[0] || null,
        items,
      },
    });
  } catch (error) {
    logServerError("api/invoices/[id]", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to load invoice.") },
      { status: 500 }
    );
  }
}
