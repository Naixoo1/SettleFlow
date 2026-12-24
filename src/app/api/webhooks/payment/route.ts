import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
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
  verifyPaymentWebhook,
} from "@/lib/http";
import {
  computeInvoiceEffectiveStatus,
  reconcileTransactionsAgainstInvoices,
} from "@/lib/validation";

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`webhook:${getClientIp(req)}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many webhook requests." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }
  try {
    const body = (await req.json()) as {
      invoiceId?: string;
      transaction_id?: string;
      id?: string;
      order_id?: string;
      external_id?: string;
      status_code?: string;
      signature_key?: string;
      amount?: number;
      gross_amount?: number | string;
      paymentMethod?: string;
      senderName?: string;
      provider?: string;
    };

    const sigCheck = verifyPaymentWebhook(req, body as Record<string, unknown>);
    if (!sigCheck.ok) {
      return NextResponse.json({ error: sigCheck.error }, { status: 401 });
    }

    const db = await ensureDbReady();

    let targetInvoice;
    if (body.invoiceId) {
      const [found] = await db
        .select()
        .from(invoices)
        .where(eq(invoices.id, body.invoiceId));
      targetInvoice = found;
    } else if (body.order_id || body.external_id) {
      const key = body.order_id || body.external_id || "";
      const [found] = await db
        .select()
        .from(invoices)
        .where(eq(invoices.paymentExternalId, key));
      targetInvoice = found;
    }

    if (!targetInvoice) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }
    if (targetInvoice.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Cannot record payment against a cancelled invoice." },
        { status: 422 }
      );
    }

    const amount = Math.round(Number(body.amount ?? body.gross_amount ?? 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "Payment amount must be greater than 0." },
        { status: 400 }
      );
    }

    // Webhook callback: derive workspace strictly from the target invoice, never cookie.
    const workspaceId = targetInvoice.workspaceId;

    const [client] = await db
      .select()
      .from(clients)
      .where(
        and(
          eq(clients.id, targetInvoice.clientId),
          eq(clients.workspaceId, workspaceId)
        )
      );

    const now = new Date().toISOString();
    const today = todayISODate();
    const txId = crypto.randomUUID();
    const source =
      body.provider === "MIDTRANS"
        ? "MIDTRANS_WEBHOOK"
        : body.provider === "XENDIT"
          ? "XENDIT_WEBHOOK"
          : "WEBHOOK_SIMULATOR";

    const senderName =
      body.senderName?.trim() || client?.companyName || "Online Checkout Payer";
    const methodLabel = body.paymentMethod || "Virtual Account";
    const externalRef = String(
      body.transaction_id ||
        body.order_id ||
        body.external_id ||
        body.id ||
        `PAY-${crypto.randomUUID().slice(0, 12)}`
    ).trim();

    if (body.transaction_id || body.order_id || body.external_id || body.id) {
      const [existingTx] = await db
        .select()
        .from(bankTransactions)
        .where(
          and(
            eq(bankTransactions.externalRef, externalRef),
            eq(bankTransactions.workspaceId, workspaceId)
          )
        );
      if (existingTx) {
        return NextResponse.json(
          {
            ok: true,
            duplicate: true,
            transactionId: existingTx.id,
            reconciliationStatus: existingTx.reconciliationStatus,
            discrepancyAmount: existingTx.discrepancyAmount,
          },
          { status: 200 }
        );
      }
    }

    const matches = reconcileTransactionsAgainstInvoices(
      [
        {
          id: txId,
          externalRef,
          transactionDate: today,
          senderName,
          description: `${methodLabel} payment for ${targetInvoice.invoiceNumber}`,
          amount,
        },
      ],
      [
        {
          ...targetInvoice,
          status: computeInvoiceEffectiveStatus(targetInvoice, today),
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
      description: `${methodLabel} payment for ${targetInvoice.invoiceNumber}`,
      amount,
      source,
      matchedInvoiceId: match?.matchedInvoiceId || targetInvoice.id,
      reconciliationStatus: match?.reconciliationStatus || "EXACT_MATCH",
      discrepancyAmount: match?.discrepancyAmount || 0,
      notes: match?.notes || "",
      createdAt: now,
    });

    // Record an agent trace & Human-in-the-Loop reconciliation gate
    const runId = crypto.randomUUID();
    await db.insert(agentRuns).values({
      id: runId,
      workspaceId,
      prompt: `Webhook payment received (${formatIDR(amount)}) for ${targetInvoice.invoiceNumber}`,
      sourceFileName: null,
      mode: "WEBHOOK_EVENT",
      status: "WAITING_APPROVAL",
      planJson: {
        steps: [
          { id: "webhook", title: "Receive payment gateway webhook", status: "done" },
          { id: "match", title: "Verify settlement amount against invoice", status: "done" },
          {
            id: "gate_reconcile",
            title: "Await human approval to update invoice ledger",
            status: "waiting_approval",
          },
        ],
      },
      summary: `Payment webhook queued for ${targetInvoice.invoiceNumber}. Approve in the Approval Queue to update ledger.`,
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
      title: `Matched ${source} payment (${formatIDR(amount)}) to ${targetInvoice.invoiceNumber}`,
      outputJson: match as unknown as Record<string, unknown>,
      status:
        match?.reconciliationStatus === "EXACT_MATCH" ? "SUCCESS" : "WARNING",
      durationMs: 12,
      createdAt: now,
    });

    const gateId = crypto.randomUUID();
    await db.insert(approvalGates).values({
      id: gateId,
      workspaceId,
      runId,
      gateType: "APPLY_RECONCILIATION",
      title: `Approve Payment Settlement: ${targetInvoice.invoiceNumber} (${formatIDR(amount)})`,
      description:
        match?.notes ||
        `Confirm incoming ${methodLabel} payment before marking invoice ${targetInvoice.invoiceNumber}.`,
      severity:
        match?.reconciliationStatus === "EXACT_MATCH" ? "INFO" : "WARNING",
      payloadJson: {
        matches: [match],
        openInvoices: [
          {
            id: targetInvoice.id,
            invoiceNumber: targetInvoice.invoiceNumber,
            clientName: client?.companyName || "",
            remaining: Math.max(0, targetInvoice.totalAmount - targetInvoice.paidAmount),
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
        runId,
        gateId,
        reconciliationStatus: match?.reconciliationStatus,
        discrepancyAmount: match?.discrepancyAmount || 0,
      },
      { status: 201 }
    );
  } catch (error) {
    logServerError("api/webhooks/payment", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to process payment webhook.") },
      { status: 500 }
    );
  }
}
