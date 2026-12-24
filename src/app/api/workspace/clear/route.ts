import { NextRequest, NextResponse } from "next/server";
import { clearAllWorkspaceData } from "@/db";
import { classifyDbError, logServerError, verifyAdminAccess } from "@/lib/http";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export async function POST(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  if (!verifyAdminAccess(req)) {
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: "Unauthorized. Valid admin access token required to clear workspace data." },
        { status: 401 }
      ),
      ws
    );
  }
  try {
    await clearAllWorkspaceData(ws.workspaceId);
    return finalizeWorkspaceResponse(NextResponse.json({ ok: true }), ws);
  } catch (error) {
    logServerError("api/workspace/clear", error);
    return finalizeWorkspaceResponse(
      NextResponse.json({ error: classifyDbError(error) }, { status: 500 }),
      ws
    );
  }
}
