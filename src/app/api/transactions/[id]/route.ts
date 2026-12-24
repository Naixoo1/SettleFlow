import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import { bankTransactions } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";

const patchSchema = z.object({
  action: z.enum(["IGNORE", "RESTORE"]),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const json = await req.json();
    const parsed = patchSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid action. Expected IGNORE or RESTORE." },
        { status: 400 }
      );
    }

    const db = await ensureDbReady();
    const [tx] = await db
      .select()
      .from(bankTransactions)
      .where(eq(bankTransactions.id, id));
    if (!tx) {
      return NextResponse.json(
        { error: "Transaction not found." },
        { status: 404 }
      );
    }
    if (tx.reconciliationStatus === "APPROVED") {
      return NextResponse.json(
        { error: "Cannot ignore or restore an already approved transaction." },
        { status: 422 }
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
        .where(eq(bankTransactions.id, id));
    } else {
      await db
        .update(bankTransactions)
        .set({
          reconciliationStatus: "UNMATCHED",
          notes: "",
        })
        .where(eq(bankTransactions.id, id));
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logServerError("api/transactions/[id]", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to update transaction.") },
      { status: 500 }
    );
  }
}
