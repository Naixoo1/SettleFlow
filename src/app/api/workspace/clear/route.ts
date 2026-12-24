import { NextRequest, NextResponse } from "next/server";
import { clearAllWorkspaceData } from "@/db";
import { classifyDbError, logServerError, verifyAdminAccess } from "@/lib/http";

export async function POST(req: NextRequest) {
  if (!verifyAdminAccess(req)) {
    return NextResponse.json(
      { error: "Unauthorized. Valid admin access token required to clear workspace data." },
      { status: 401 }
    );
  }
  try {
    await clearAllWorkspaceData();
    return NextResponse.json({ ok: true });
  } catch (error) {
    logServerError("api/workspace/clear", error);
    return NextResponse.json(
      { error: classifyDbError(error) },
      { status: 500 }
    );
  }
}
