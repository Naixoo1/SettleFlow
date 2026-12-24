import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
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
import { NO_STORE_HEADERS } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = await ensureDbReady();
    // Public invoice view: scope related reads to the invoice's own workspace, never cookie.
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, id));
    if (!inv) {
      return NextResponse.json(
        { error: "Invoice not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const [profileRows, clientRows, projectRows, milestoneRows, items] =
      await Promise.all([
        db
          .select()
          .from(businessProfiles)
          .where(eq(businessProfiles.workspaceId, inv.workspaceId)),
        db
          .select()
          .from(clients)
          .where(
            and(
              eq(clients.id, inv.clientId),
              eq(clients.workspaceId, inv.workspaceId)
            )
          ),
        db
          .select()
          .from(projects)
          .where(
            and(
              eq(projects.id, inv.projectId),
              eq(projects.workspaceId, inv.workspaceId)
            )
          ),
        inv.milestoneId
          ? db
              .select()
              .from(milestones)
              .where(
                and(
                  eq(milestones.id, inv.milestoneId),
                  eq(milestones.workspaceId, inv.workspaceId)
                )
              )
          : Promise.resolve([]),
        db
          .select()
          .from(projectItems)
          .where(
            and(
              eq(projectItems.projectId, inv.projectId),
              eq(projectItems.workspaceId, inv.workspaceId)
            )
          ),
      ]);

    const effectiveStatus = computeInvoiceEffectiveStatus(inv, todayISODate());

    return NextResponse.json(
      {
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
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logServerError("api/invoices/[id]", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to load invoice.") },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
