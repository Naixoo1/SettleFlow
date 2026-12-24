import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { bankTransactions, invoices } from "@/db/schema";

export async function GET() {
  try {
    const db = await ensureDbReady();
    const [txs, allInvoices] = await Promise.all([
      db.select().from(bankTransactions).orderBy(desc(bankTransactions.createdAt)),
      db.select().from(invoices),
    ]);

    const invoiceMap = new Map(allInvoices.map((i) => [i.id, i]));
    const enriched = txs.map((t) => ({
      ...t,
      matchedInvoiceNumber: t.matchedInvoiceId
        ? invoiceMap.get(t.matchedInvoiceId)?.invoiceNumber || null
        : null,
    }));

    return NextResponse.json({ transactions: enriched });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to list transactions." },
      { status: 500 }
    );
  }
}
