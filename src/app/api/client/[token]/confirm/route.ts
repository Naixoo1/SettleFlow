import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import { agentRuns, agentSteps, invoices } from "@/db/schema";
import {
  checkRateLimit,
  classifyDbError,
  getClientIp,
  logServerError,
} from "@/lib/http";
import { NO_STORE_HEADERS } from "@/lib/workspace";

const confirmSchema = z.object({
  action: z.enum(["ACCEPT", "DISPUTE"]),
  note: z.string().max(1000).optional().default(""),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const rl = checkRateLimit(`client-confirm:${getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait and retry." },
      {
        status: 429,
        headers: {
          "Retry-After": String(rl.retryAfterSec),
          ...NO_STORE_HEADERS,
        },
      }
    );
  }

  try {
    const { token } = await context.params;
    const trimmedToken = token?.trim() || "";
    if (!trimmedToken) {
      return NextResponse.json(
        { error: "Invoice portal link not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsed = confirmSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid confirmation payload.", issues: parsed.error.issues },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = await ensureDbReady();
    // Public portal route: resolve workspace strictly from the invoice token, never cookie.
    const [inv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.clientAccessToken, trimmedToken));

    if (!inv) {
      return NextResponse.json(
        { error: "Invoice portal link not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    if (inv.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Cannot confirm or dispute a cancelled invoice." },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const trimmedNote = parsed.data.note.trim();
    if (parsed.data.action === "DISPUTE" && !trimmedNote) {
      return NextResponse.json(
        { error: "Please provide a reason or revision note when disputing an invoice." },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const now = new Date().toISOString();
    const clientConfirmationStatus =
      parsed.data.action === "ACCEPT" ? "ACCEPTED" : "DISPUTED";

    await db
      .update(invoices)
      .set({
        clientConfirmationStatus,
        clientConfirmedAt: now,
        clientNote: trimmedNote,
      })
      .where(
        and(eq(invoices.id, inv.id), eq(invoices.workspaceId, inv.workspaceId))
      );

    if (parsed.data.action === "DISPUTE") {
      const runId = crypto.randomUUID();
      await db.insert(agentRuns).values({
        id: runId,
        workspaceId: inv.workspaceId,
        prompt: `Client requested revision on ${inv.invoiceNumber}`,
        sourceFileName: null,
        mode: "CLIENT_EVENT",
        status: "COMPLETED",
        planJson: {
          steps: [
            {
              id: "client_dispute",
              title: "Receive client revision request",
              status: "done",
            },
          ],
        },
        summary: `Client disputed ${inv.invoiceNumber}: ${trimmedNote}`,
        createdAt: now,
        updatedAt: now,
      });

      await db.insert(agentSteps).values({
        id: crypto.randomUUID(),
        workspaceId: inv.workspaceId,
        runId,
        stepIndex: 1,
        stepType: "TOOL_RESULT",
        toolName: "client_invoice_dispute",
        title: `Revision requested on ${inv.invoiceNumber}`,
        outputJson: {
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          clientConfirmationStatus,
          clientNote: trimmedNote,
        },
        status: "WARNING",
        durationMs: 0,
        createdAt: now,
      });
    }

    return NextResponse.json(
      {
        ok: true,
        clientConfirmationStatus,
        clientConfirmedAt: now,
        clientNote: trimmedNote,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logServerError("api/client/[token]/confirm", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to update invoice confirmation.") },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
