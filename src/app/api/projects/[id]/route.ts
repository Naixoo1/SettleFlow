import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { clients, invoices, milestones, projectItems, projects } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const { id } = await context.params;
    const db = await ensureDbReady();

    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.workspaceId, ws.workspaceId)));
    if (!project) {
      return finalizeWorkspaceResponse(
        NextResponse.json({ error: "Project not found." }, { status: 404 }),
        ws
      );
    }

    const [clientRows, items, projMilestones, projInvoices] = await Promise.all([
      db
        .select()
        .from(clients)
        .where(
          and(
            eq(clients.id, project.clientId),
            eq(clients.workspaceId, ws.workspaceId)
          )
        ),
      db
        .select()
        .from(projectItems)
        .where(
          and(
            eq(projectItems.projectId, project.id),
            eq(projectItems.workspaceId, ws.workspaceId)
          )
        ),
      db
        .select()
        .from(milestones)
        .where(
          and(
            eq(milestones.projectId, project.id),
            eq(milestones.workspaceId, ws.workspaceId)
          )
        )
        .orderBy(asc(milestones.sortOrder)),
      db
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.projectId, project.id),
            eq(invoices.workspaceId, ws.workspaceId)
          )
        ),
    ]);

    return finalizeWorkspaceResponse(
      NextResponse.json({
        project: {
          ...project,
          client: clientRows[0] || null,
          items,
          milestones: projMilestones,
          invoices: projInvoices,
        },
      }),
      ws
    );
  } catch (error) {
    logServerError("api/projects/[id]", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to load project.") },
        { status: 500 }
      ),
      ws
    );
  }
}
