import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { clients, invoices, milestones, projects } from "@/db/schema";
import { todayISODate } from "@/lib/brand";
import { classifyDbError, logServerError } from "@/lib/http";
import { classifyFollowupTier, computeInvoiceEffectiveStatus } from "@/lib/validation";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const dynamic = "force-dynamic";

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
