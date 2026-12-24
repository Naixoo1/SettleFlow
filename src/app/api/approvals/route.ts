import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { approvalGates } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const db = await ensureDbReady();
    const statusFilter = req.nextUrl.searchParams.get("status");

    const gates = statusFilter
      ? await db
          .select()
          .from(approvalGates)
          .where(
            and(
              eq(approvalGates.workspaceId, ws.workspaceId),
              eq(approvalGates.status, statusFilter)
            )
          )
          .orderBy(desc(approvalGates.createdAt))
      : await db
          .select()
          .from(approvalGates)
          .where(eq(approvalGates.workspaceId, ws.workspaceId))
          .orderBy(desc(approvalGates.createdAt));

    return finalizeWorkspaceResponse(NextResponse.json({ gates }), ws);
  } catch (error) {
    logServerError("api/approvals", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to list approvals.") },
        { status: 500 }
      ),
      ws
    );
  }
}
