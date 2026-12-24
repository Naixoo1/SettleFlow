import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { approvalGates } from "@/db/schema";

export async function GET(req: NextRequest) {
  try {
    const db = await ensureDbReady();
    const statusFilter = req.nextUrl.searchParams.get("status");

    const gates = statusFilter
      ? await db
          .select()
          .from(approvalGates)
          .where(eq(approvalGates.status, statusFilter))
          .orderBy(desc(approvalGates.createdAt))
      : await db
          .select()
          .from(approvalGates)
          .orderBy(desc(approvalGates.createdAt));

    return NextResponse.json({ gates });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to list approvals." },
      { status: 500 }
    );
  }
}
