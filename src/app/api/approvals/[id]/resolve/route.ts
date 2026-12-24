import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolveApprovalGate } from "@/lib/agent/orchestrator";
import { classifyDbError, getRequestBaseUrl, logServerError } from "@/lib/http";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

const resolveSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  editedPayload: z.record(z.unknown()).optional(),
  decisionNotes: z.string().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const { id } = await context.params;
    const json = await req.json();
    const parsed = resolveSchema.safeParse(json);
    if (!parsed.success) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Invalid approval resolution payload.", issues: parsed.error.issues },
          { status: 400 }
        ),
        ws
      );
    }

    const res = await resolveApprovalGate({
      workspaceId: ws.workspaceId,
      gateId: id,
      action: parsed.data.action,
      editedPayload: parsed.data.editedPayload,
      decisionNotes: parsed.data.decisionNotes,
      baseUrl: getRequestBaseUrl(req),
    });

    if (!res.ok) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: res.error, validation: res.validation },
          { status: res.statusCode }
        ),
        ws
      );
    }

    return finalizeWorkspaceResponse(
      NextResponse.json({
        ok: true,
        gate: res.gate,
        run: res.run,
      }),
      ws
    );
  } catch (error) {
    logServerError("api/approvals/[id]/resolve", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to resolve approval gate.") },
        { status: 500 }
      ),
      ws
    );
  }
}
