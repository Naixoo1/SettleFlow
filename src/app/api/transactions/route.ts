import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { bankTransactions, invoices } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const db = await ensureDbReady();
    const [txs, allInvoices] = await Promise.all([
      db
        .select()
        .from(bankTransactions)
        .where(eq(bankTransactions.workspaceId, ws.workspaceId))
        .orderBy(desc(bankTransactions.createdAt)),
      db.select().from(invoices).where(eq(invoices.workspaceId, ws.workspaceId)),
    ]);

    const invoiceMap = new Map(allInvoices.map((i) => [i.id, i]));
    const enriched = txs.map((t) => ({
      ...t,
      matchedInvoiceNumber: t.matchedInvoiceId
        ? invoiceMap.get(t.matchedInvoiceId)?.invoiceNumber || null
        : null,
    }));

    return finalizeWorkspaceResponse(
      NextResponse.json({ transactions: enriched }),
      ws
    );
  } catch (error) {
    logServerError("api/transactions", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to list transactions.") },
        { status: 500 }
      ),
      ws
    );
  }
}
