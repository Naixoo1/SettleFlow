import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { ensureDbReady, getDbDriverInfo } from "@/db";
import { classifyDbError, logServerError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = await ensureDbReady();
    await db.execute(sql`SELECT 1`);
    const { driver } = getDbDriverInfo();
    return NextResponse.json(
      { ok: true, dbDriver: driver, ts: new Date().toISOString() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logServerError("api/health", error);
    return NextResponse.json(
      { ok: false, error: classifyDbError(error) },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
