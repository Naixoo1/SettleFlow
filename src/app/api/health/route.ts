import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { ensureDbReady, getDbDriverInfo, inspectDatabaseUrlConfig } from "@/db";
import { classifyDbErrorDetail, logServerError } from "@/lib/http";
import { NO_STORE_HEADERS } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = await ensureDbReady();
    await db.execute(sql`SELECT 1`);
    const { driver, ephemeral, urlSource, urlReason } = getDbDriverInfo();
    return NextResponse.json(
      {
        ok: true,
        dbDriver: driver,
        ephemeral,
        dbUrlSource: urlSource,
        dbUrlReason: urlReason,
        ts: new Date().toISOString(),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logServerError("api/health", error);
    const detail = classifyDbErrorDetail(error);
    const dbUrlSource = inspectDatabaseUrlConfig().source;
    return NextResponse.json(
      {
        ok: false,
        error: detail.message,
        errorCode: detail.code,
        causeCode: detail.causeCode,
        dbUrlSource,
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
}
