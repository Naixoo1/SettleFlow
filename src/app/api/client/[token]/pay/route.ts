import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import {
  agentRuns,
  agentSteps,
  approvalGates,
  bankTransactions,
  clients,
  invoices,
} from "@/db/schema";
import { formatIDR, todayISODate } from "@/lib/brand";
import {
  checkRateLimit,
  classifyDbError,
  getClientIp,
  logServerError,
} from "@/lib/http";
import {
  computeInvoiceEffectiveStatus,
  reconcileTransactionsAgainstInvoices,
} from "@/lib/validation";
import { NO_STORE_HEADERS } from "@/lib/workspace";

const paySchema = z.object({
  amount: z.coerce.number().positive(),
  paymentMethod: z.string().max(80).optional(),
  senderName: z.string().max(160).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const rl = checkRateLimit(`client-pay:${getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many payment submissions. Please wait and retry." },
      {
        status: 429,
        headers: {
          "Retry-After": String(rl.retryAfterSec),
          ...NO_STORE_HEADERS,
        },
      }
    );
  }

  if (process.env.ALLOW_PAYMENT_SIMULATOR === "false") {
    return NextResponse.json(
      { error: "Payment simulator is disabled in this environment." },
      { status: 403, headers: NO_STORE_HEADERS }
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

    const parsed = paySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid payment submission payload.", issues: parsed.error.issues },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const amount = Math.round(parsed.data.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "Payment amount must be greater than 0." },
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
        { error: "Cannot submit payment for a cancelled invoice." },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const workspaceId = inv.workspaceId;
    const [client] = await db
      .select()
      .from(clients)
      .where(and(eq(clients.id, inv.clientId), eq(clients.workspaceId, workspaceId)));

    const now = new Date().toISOString();
    const today = todayISODate();
    const txId = crypto.randomUUID();
    const senderName =
      parsed.data.senderName?.trim() || client?.companyName || "Client Portal Payer";
    const methodLabel = parsed.data.paymentMethod?.trim() || "Bank Transfer";
    const externalRef = `PORTAL-${crypto.randomUUID().slice(0, 12)}`;
    const description = `${methodLabel} payment for ${inv.invoiceNumber}`;

    const matches = reconcileTransactionsAgainstInvoices(
      [
        {
          id: txId,
          externalRef,
          transactionDate: today,
          senderName,
          description,
          amount,
        },
      ],
      [
        {
          ...inv,
          status: computeInvoiceEffectiveStatus(inv, today),
          clientName: client?.companyName || "",
          picName: client?.picName || "",
        },
      ]
    );
    const match = matches[0];

    await db.insert(bankTransactions).values({
      id: txId,
      workspaceId,
      externalRef,
      transactionDate: today,
      senderName,
      description,
      amount,
      source: "CLIENT_PORTAL_PAYMENT",
      matchedInvoiceId: match?.matchedInvoiceId || inv.id,
      reconciliationStatus: match?.reconciliationStatus || "UNMATCHED",
      discrepancyAmount: match?.discrepancyAmount || 0,
      notes: match?.notes || "",
      createdAt: now,
    });

    if (inv.clientConfirmationStatus === "UNCONFIRMED") {
      await db
        .update(invoices)
        .set({
          clientConfirmationStatus: "ACCEPTED",
          clientConfirmedAt: now,
        })
        .where(and(eq(invoices.id, inv.id), eq(invoices.workspaceId, workspaceId)));
    }

    const runId = crypto.randomUUID();
    await db.insert(agentRuns).values({
      id: runId,
      workspaceId,
      prompt: `Client portal payment submitted (${formatIDR(amount)}) for ${inv.invoiceNumber}`,
      sourceFileName: null,
      mode: "CLIENT_PORTAL_PAYMENT",
      status: "WAITING_APPROVAL",
      planJson: {
        steps: [
          { id: "portal_pay", title: "Receive client portal payment", status: "done" },
          { id: "match", title: "Verify payment amount against invoice", status: "done" },
          {
            id: "gate_reconcile",
            title: "Await human approval to update invoice ledger",
            status: "waiting_approval",
          },
        ],
      },
      summary: `Client portal payment queued for ${inv.invoiceNumber}. Approve in the Approval Queue to update ledger.`,
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(agentSteps).values({
      id: crypto.randomUUID(),
      workspaceId,
      runId,
      stepIndex: 1,
      stepType: "TOOL_RESULT",
      toolName: "reconcile_bank_transactions",
      title: `Matched CLIENT_PORTAL_PAYMENT (${formatIDR(amount)}) to ${inv.invoiceNumber}`,
      outputJson: match as unknown as Record<string, unknown>,
      status:
        match?.reconciliationStatus === "EXACT_MATCH" ? "SUCCESS" : "WARNING",
      durationMs: 0,
      createdAt: now,
    });

    await db.insert(approvalGates).values({
      id: crypto.randomUUID(),
      workspaceId,
      runId,
      gateType: "APPLY_RECONCILIATION",
      title: `Approve Client Payment: ${inv.invoiceNumber} (${formatIDR(amount)})`,
      description:
        match?.notes ||
        `Confirm incoming ${methodLabel} payment before updating invoice ${inv.invoiceNumber}.`,
      severity:
        match?.reconciliationStatus === "EXACT_MATCH" ? "INFO" : "WARNING",
      payloadJson: {
        matches: [match],
        openInvoices: [
          {
            id: inv.id,
            invoiceNumber: inv.invoiceNumber,
            clientName: client?.companyName || "",
            remaining: Math.max(0, inv.totalAmount - inv.paidAmount),
          },
        ],
      },
      validationIssuesJson: [],
      status: "PENDING",
      createdAt: now,
    });

    return NextResponse.json(
      {
        ok: true,
        transactionId: txId,
        reconciliationStatus: match?.reconciliationStatus || "UNMATCHED",
        discrepancyAmount: match?.discrepancyAmount || 0,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logServerError("api/client/[token]/pay", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to submit client payment.") },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
