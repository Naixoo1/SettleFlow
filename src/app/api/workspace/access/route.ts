import { NextResponse } from "next/server";
import { ensureDbReady } from "@/db";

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
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Workspace entry failed." },
      { status: 500 }
    );
  }
}
