import { NextRequest, NextResponse } from "next/server";
import { getAgentRunDetails } from "@/lib/agent/orchestrator";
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
    const details = await getAgentRunDetails(id, ws.workspaceId);
    if (!details) {
      return finalizeWorkspaceResponse(
        NextResponse.json({ error: "Agent run not found." }, { status: 404 }),
        ws
      );
    }
    return finalizeWorkspaceResponse(NextResponse.json(details), ws);
  } catch (error) {
    logServerError("api/agent/runs/[id]", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to load agent run.") },
        { status: 500 }
      ),
      ws
    );
  }
}
