import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { invoices, milestones } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const { id } = await context.params;
    const db = await ensureDbReady();

    const result = await db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(
          and(eq(invoices.id, id), eq(invoices.workspaceId, ws.workspaceId))
        );
      if (!inv) {
        return { ok: false as const, status: 404, error: "Invoice not found." };
      }
      if (inv.status === "CANCELLED") {
        return { ok: false as const, status: 400, error: "Invoice is already cancelled." };
      }
      if (inv.status === "PAID" || inv.paidAmount > 0) {
        return {
          ok: false as const,
          status: 422,
          error: "Cannot cancel an invoice that already has recorded payments.",
        };
      }

      await tx
        .update(invoices)
        .set({ status: "CANCELLED" })
        .where(
          and(eq(invoices.id, inv.id), eq(invoices.workspaceId, ws.workspaceId))
        );

      if (inv.milestoneId) {
        await tx
          .update(milestones)
          .set({ status: "PENDING" })
          .where(
            and(
              eq(milestones.id, inv.milestoneId),
              eq(milestones.workspaceId, ws.workspaceId)
            )
          );
      }

      return { ok: true as const, invoiceNumber: inv.invoiceNumber, milestoneId: inv.milestoneId };
    });

    if (!result.ok) {
      return finalizeWorkspaceResponse(
        NextResponse.json({ error: result.error }, { status: result.status }),
        ws
      );
    }

    return finalizeWorkspaceResponse(NextResponse.json(result), ws);
  } catch (error) {
    logServerError("api/invoices/[id]/cancel", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to cancel invoice.") },
        { status: 500 }
      ),
      ws
    );
  }
}
