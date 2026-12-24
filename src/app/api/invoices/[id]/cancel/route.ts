import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { invoices, milestones } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = await ensureDbReady();

    const result = await db.transaction(async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, id));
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
        .where(eq(invoices.id, inv.id));

      if (inv.milestoneId) {
        await tx
          .update(milestones)
          .set({ status: "PENDING" })
          .where(eq(milestones.id, inv.milestoneId));
      }

      return { ok: true as const, invoiceNumber: inv.invoiceNumber, milestoneId: inv.milestoneId };
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(result);
  } catch (error) {
    logServerError("api/invoices/[id]/cancel", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to cancel invoice.") },
      { status: 500 }
    );
  }
}
