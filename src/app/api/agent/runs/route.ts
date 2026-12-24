import { NextResponse } from "next/server";
import { listRecentAgentRuns } from "@/lib/agent/orchestrator";

export async function GET() {
  try {
    const runs = await listRecentAgentRuns();
    return NextResponse.json({ runs });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to list agent runs." },
      { status: 500 }
    );
  }
}
