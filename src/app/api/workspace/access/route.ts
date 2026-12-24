import { NextRequest, NextResponse } from "next/server";
import { ensureDbReady } from "@/db";
import { classifyDbError, logServerError } from "@/lib/http";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export async function POST(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    await ensureDbReady();
    const res = NextResponse.json({ ok: true });
    res.cookies.set("settleflow_session", "active", {
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
      sameSite: "lax",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
    });
    return finalizeWorkspaceResponse(res, ws);
  } catch (error) {
    logServerError("api/workspace/access", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        {
          error: classifyDbError(
            error,
            "Unable to open workspace right now. Please try again."
          ),
        },
        { status: 500 }
      ),
      ws
    );
  }
}
