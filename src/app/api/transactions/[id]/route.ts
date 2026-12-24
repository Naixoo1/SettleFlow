import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import { bankTransactions } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

const patchSchema = z.object({
  action: z.enum(["IGNORE", "RESTORE"]),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const { id } = await context.params;
    const json = await req.json();
    const parsed = patchSchema.safeParse(json);
    if (!parsed.success) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Invalid action. Expected IGNORE or RESTORE." },
          { status: 400 }
        ),
        ws
      );
    }

    const db = await ensureDbReady();
    const [tx] = await db
      .select()
      .from(bankTransactions)
      .where(
        and(
          eq(bankTransactions.id, id),
          eq(bankTransactions.workspaceId, ws.workspaceId)
        )
      );
    if (!tx) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Transaction not found." },
          { status: 404 }
        ),
        ws
      );
    }
    if (tx.reconciliationStatus === "APPROVED") {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Cannot ignore or restore an already approved transaction." },
          { status: 422 }
        ),
        ws
      );
    }

    if (parsed.data.action === "IGNORE") {
      await db
        .update(bankTransactions)
        .set({
          matchedInvoiceId: null,
          reconciliationStatus: "IGNORED",
          discrepancyAmount: 0,
          notes: "Ignored by user (non-invoice transaction).",
        })
        .where(
          and(
            eq(bankTransactions.id, id),
            eq(bankTransactions.workspaceId, ws.workspaceId)
          )
        );
    } else {
      await db
        .update(bankTransactions)
        .set({
          reconciliationStatus: "UNMATCHED",
          notes: "",
        })
        .where(
          and(
            eq(bankTransactions.id, id),
            eq(bankTransactions.workspaceId, ws.workspaceId)
          )
        );
    }

    return finalizeWorkspaceResponse(NextResponse.json({ ok: true }), ws);
  } catch (error) {
    logServerError("api/transactions/[id]", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to update transaction.") },
        { status: 500 }
      ),
      ws
    );
  }
}
