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
import { extractPaymentReceiptFromFile } from "@/lib/agent/parser";
import { formatIDR, todayISODate } from "@/lib/brand";
import {
  checkRateLimit,
  classifyDbError,
  getClientIp,
  logServerError,
} from "@/lib/http";
import {
  computeInvoiceEffectiveStatus,
  inferMimeType,
  reconcileTransactionsAgainstInvoices,
} from "@/lib/validation";
import { NO_STORE_HEADERS } from "@/lib/workspace";

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const ALLOWED_RECEIPT_MIMES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]);
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const rl = checkRateLimit(`client-receipt:${getClientIp(req)}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many receipt uploads. Please wait and retry." },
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

    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { error: "Receipt upload must use multipart/form-data." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "A payment receipt file is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (file.size === 0) {
      return NextResponse.json(
        { error: "Uploaded receipt file is empty." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (file.size > MAX_RECEIPT_BYTES) {
      return NextResponse.json(
        { error: "Receipt file exceeds the 10 MB limit." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const mimeType = inferMimeType(file.name, file.type);
    if (!ALLOWED_RECEIPT_MIMES.has(mimeType)) {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Upload a PDF, PNG, JPEG, or WebP payment receipt.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const claimedAmountRaw = String(form.get("claimedAmount") ?? form.get("amount") ?? "").trim();
    const senderNameInput = String(form.get("senderName") || "").trim().slice(0, 160);
    const noteInput = String(form.get("note") || "").trim().slice(0, 500);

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

    const today = todayISODate();
    const effectiveStatus = computeInvoiceEffectiveStatus(inv, today);
    if (inv.status === "CANCELLED" || effectiveStatus === "PAID") {
      return NextResponse.json(
        {
          error:
            inv.status === "CANCELLED"
              ? "Cannot upload receipt for a cancelled invoice."
              : "This invoice is already fully paid.",
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const workspaceId = inv.workspaceId;
    const [client] = await db
      .select()
      .from(clients)
      .where(and(eq(clients.id, inv.clientId), eq(clients.workspaceId, workspaceId)));

    const buffer = Buffer.from(await file.arrayBuffer());
    const receiptResult = await extractPaymentReceiptFromFile({
      fileName: file.name,
      mimeType,
      buffer,
      fallbackSenderName: senderNameInput || client?.companyName,
      fallbackInvoiceNumber: inv.invoiceNumber,
    });

    const { extracted, extractionMode, extractionWarning } = receiptResult;
    const manualAmount = Number(claimedAmountRaw || 0);
    const safeManualAmount =
      Number.isFinite(manualAmount) && manualAmount > 0
        ? Math.round(manualAmount)
        : 0;
    const detectedAmount =
      Number.isFinite(extracted.amount) && extracted.amount > 0
        ? Math.round(extracted.amount)
        : 0;
    const amount = detectedAmount > 0 ? detectedAmount : safeManualAmount;

    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        {
          error:
            "Could not detect a transfer amount from this receipt. Enter the transfer amount manually and retry.",
          extracted,
          extractionMode,
          extractionWarning,
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const now = new Date().toISOString();
    const txId = crypto.randomUUID();
    const senderName =
      extracted.senderName?.trim() ||
      senderNameInput ||
      client?.companyName ||
      "Client Receipt Sender";
    const transactionDate =
      extracted.transactionDate && ISO_DATE_REGEX.test(extracted.transactionDate)
        ? extracted.transactionDate
        : today;
    const externalRef =
      extracted.externalRef?.trim() || `RCP-${crypto.randomUUID().slice(0, 12)}`;
    const bankLabel = extracted.bankName?.trim()
      ? ` via ${extracted.bankName.trim()}`
      : "";
    const descriptionParts = [
      `Transfer receipt${bankLabel} for ${inv.invoiceNumber}`,
      extracted.notes?.trim() || "",
      noteInput,
    ].filter(Boolean);
    const description = descriptionParts.join(" - ").slice(0, 500);

    const matches = reconcileTransactionsAgainstInvoices(
      [
        {
          id: txId,
          externalRef,
          transactionDate,
          senderName,
          description,
          amount,
        },
      ],
      [
        {
          ...inv,
          status: effectiveStatus,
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
      transactionDate,
      senderName,
      description,
      amount,
      source: "CLIENT_RECEIPT_OCR",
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

    const finalExtracted = { ...extracted, amount };
    const runMode =
      extractionMode === "GEMINI_LIVE" ? "GEMINI_LIVE" : "LOCAL_FALLBACK";
    const runId = crypto.randomUUID();
    await db.insert(agentRuns).values({
      id: runId,
      workspaceId,
      prompt: `Client uploaded payment receipt (${formatIDR(amount)}) for ${inv.invoiceNumber}`,
      sourceFileName: file.name,
      mode: runMode,
      status: "WAITING_APPROVAL",
      planJson: {
        steps: [
          {
            id: "extract_receipt",
            title: "Extract transfer details from payment receipt",
            status: "done",
          },
          {
            id: "match_receipt",
            title: "Match receipt amount against open invoice",
            status: "done",
          },
          {
            id: "gate_reconcile",
            title: "Await human approval to update invoice ledger",
            status: "waiting_approval",
          },
        ],
      },
      summary: `Payment receipt for ${inv.invoiceNumber} (${formatIDR(amount)}) queued for approval.`,
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(agentSteps).values({
      id: crypto.randomUUID(),
      workspaceId,
      runId,
      stepIndex: 1,
      stepType: "TOOL_RESULT",
      toolName: "extract_payment_receipt",
      title: `Extracted receipt (${formatIDR(amount)}) and matched ${inv.invoiceNumber}`,
      outputJson: {
        extracted: finalExtracted,
        extractionMode,
        ...(extractionWarning ? { extractionWarning } : {}),
        match,
      },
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
      title: `Approve Receipt Settlement: ${inv.invoiceNumber} (${formatIDR(amount)})`,
      description:
        match?.notes ||
        `Confirm uploaded transfer receipt (${file.name}) before updating invoice ${inv.invoiceNumber}.`,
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
        extracted: finalExtracted,
        extractionMode,
        extractionWarning,
        reconciliationStatus: match?.reconciliationStatus || "UNMATCHED",
        discrepancyAmount: match?.discrepancyAmount || 0,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logServerError("api/client/[token]/receipt", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to process payment receipt.") },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
