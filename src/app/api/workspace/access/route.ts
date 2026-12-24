import { NextResponse } from "next/server";
import { ensureDbReady } from "@/db";
import { classifyDbError, logServerError } from "@/lib/http";

export async function POST() {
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
    return res;
  } catch (error) {
    logServerError("api/workspace/access", error);
    return NextResponse.json(
      {
        error: classifyDbError(
          error,
          "Unable to open workspace right now. Please try again."
        ),
      },
      { status: 500 }
    );
  }
}
