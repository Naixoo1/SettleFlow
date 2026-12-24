import { NextRequest, NextResponse } from "next/server";
import { listRecentAgentRuns } from "@/lib/agent/orchestrator";
import { classifyDbError, logServerError } from "@/lib/http";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const runs = await listRecentAgentRuns(ws.workspaceId);
    return finalizeWorkspaceResponse(NextResponse.json({ runs }), ws);
  } catch (error) {
    logServerError("api/agent/runs", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to list agent runs.") },
        { status: 500 }
      ),
      ws
    );
  }
}
