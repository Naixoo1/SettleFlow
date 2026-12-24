import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { clients, communications, invoices } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";

export async function GET() {
  try {
    const db = await ensureDbReady();
    const [comms, allClients, allInvoices] = await Promise.all([
      db.select().from(communications).orderBy(desc(communications.sentAt)),
      db.select().from(clients),
      db.select().from(invoices),
    ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c]));
    const invoiceMap = new Map(allInvoices.map((i) => [i.id, i]));

    const enriched = comms.map((c) => ({
      ...c,
      clientName: c.clientId ? clientMap.get(c.clientId)?.companyName || "" : "",
      invoiceNumber: c.invoiceId
        ? invoiceMap.get(c.invoiceId)?.invoiceNumber || ""
        : "",
    }));

    return NextResponse.json({ communications: enriched });
  } catch (error) {
    logServerError("api/communications", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to load inbox.") },
      { status: 500 }
    );
  }
}
