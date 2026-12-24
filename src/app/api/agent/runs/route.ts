import { NextResponse } from "next/server";
import { listRecentAgentRuns } from "@/lib/agent/orchestrator";
import { classifyDbError, logServerError } from "@/lib/http";

export async function GET() {
  try {
    const runs = await listRecentAgentRuns();
    return NextResponse.json({ runs });
  } catch (error) {
    logServerError("api/agent/runs", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to list agent runs.") },
      { status: 500 }
    );
  }
}
