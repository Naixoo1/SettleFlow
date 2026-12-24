import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolveApprovalGate } from "@/lib/agent/orchestrator";
import { classifyDbError, getRequestBaseUrl, logServerError } from "@/lib/http";

const resolveSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  editedPayload: z.record(z.unknown()).optional(),
  decisionNotes: z.string().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const json = await req.json();
    const parsed = resolveSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid approval resolution payload.", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const res = await resolveApprovalGate({
      gateId: id,
      action: parsed.data.action,
      editedPayload: parsed.data.editedPayload,
      decisionNotes: parsed.data.decisionNotes,
      baseUrl: getRequestBaseUrl(req),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: res.error, validation: res.validation },
        { status: res.statusCode }
      );
    }

    return NextResponse.json({
      ok: true,
      gate: res.gate,
      run: res.run,
    });
  } catch (error) {
    logServerError("api/approvals/[id]/resolve", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to resolve approval gate.") },
      { status: 500 }
    );
  }
}
