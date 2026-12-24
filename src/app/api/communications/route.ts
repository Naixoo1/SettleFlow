import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { clients, communications, invoices } from "@/db/schema";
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
    const [comms, allClients, allInvoices] = await Promise.all([
      db
        .select()
        .from(communications)
        .where(eq(communications.workspaceId, ws.workspaceId))
        .orderBy(desc(communications.sentAt)),
      db.select().from(clients).where(eq(clients.workspaceId, ws.workspaceId)),
      db.select().from(invoices).where(eq(invoices.workspaceId, ws.workspaceId)),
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

    return finalizeWorkspaceResponse(
      NextResponse.json({ communications: enriched }),
      ws
    );
  } catch (error) {
    logServerError("api/communications", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to load inbox.") },
        { status: 500 }
      ),
      ws
    );
  }
}
