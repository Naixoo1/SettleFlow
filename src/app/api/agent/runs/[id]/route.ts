import { NextRequest, NextResponse } from "next/server";
import { getAgentRunDetails } from "@/lib/agent/orchestrator";
import { classifyDbError, logServerError } from "@/lib/http";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const details = await getAgentRunDetails(id);
    if (!details) {
      return NextResponse.json({ error: "Agent run not found." }, { status: 404 });
    }
    return NextResponse.json(details);
  } catch (error) {
    logServerError("api/agent/runs/[id]", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to load agent run.") },
      { status: 500 }
    );
  }
}
