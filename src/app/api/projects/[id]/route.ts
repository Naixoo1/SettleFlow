import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { clients, invoices, milestones, projectItems, projects } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = await ensureDbReady();

    const [project] = await db.select().from(projects).where(eq(projects.id, id));
    if (!project) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    const [clientRows, items, projMilestones, projInvoices] = await Promise.all([
      db.select().from(clients).where(eq(clients.id, project.clientId)),
      db.select().from(projectItems).where(eq(projectItems.projectId, project.id)),
      db
        .select()
        .from(milestones)
        .where(eq(milestones.projectId, project.id))
        .orderBy(asc(milestones.sortOrder)),
      db.select().from(invoices).where(eq(invoices.projectId, project.id)),
    ]);

    return NextResponse.json({
      project: {
        ...project,
        client: clientRows[0] || null,
        items,
        milestones: projMilestones,
        invoices: projInvoices,
      },
    });
  } catch (error) {
    logServerError("api/projects/[id]", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to load project.") },
      { status: 500 }
    );
  }
}
