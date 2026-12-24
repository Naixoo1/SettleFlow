"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { APP_NAME, formatDate, formatIDR } from "@/lib/brand";
import { AlertIcon, CheckCircleIcon } from "@/components/Icons";

interface PortalLineItem {
  id?: string;
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
}

interface PortalSubmission {
  id: string;
  externalRef?: string;
  transactionDate: string;
  senderName: string;
  description?: string;
  amount: number;
  source?: string;
  reconciliationStatus: string;
  discrepancyAmount?: number;
  notes?: string;
  createdAt?: string;
}

interface PortalInvoice {
  id: string;
  invoiceNumber: string;
  title?: string;
  subtotalAmount: number;
  discountAmount?: number;
  taxRatePercent?: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  dueDate: string;
  effectiveStatus: string;
  clientConfirmationStatus?: string;
  clientConfirmedAt?: string | null;
  clientNote?: string;
  externalPaymentUrl?: string | null;
  allowSimulator?: boolean;
  profile: {
    businessName: string;
    email?: string;
    address?: string;
    bankName?: string;
    bankAccountNumber?: string;
    bankAccountHolder?: string;
  } | null;
  client: {
    companyName: string;
    picName?: string;
    billingEmail?: string;
    phone?: string;
    address?: string;
  } | null;
  project: {
    title: string;
    description?: string;
    discountAmount?: number;
    taxRatePercent?: number;
  } | null;
  milestone: {
    name: string;
    percentage: number;
  } | null;
  items?: PortalLineItem[];
  recentSubmissions?: PortalSubmission[];
}

interface PortalResponse {
  invoice: PortalInvoice;
  recentSubmissions?: PortalSubmission[];
  allowSimulator?: boolean;
  externalPaymentUrl?: string | null;
  error?: string;
}

interface OcrSummary {
  amount?: number | null;
  senderName?: string | null;
  transactionDate?: string | null;
  externalRef?: string | null;
  reconciliationStatus?: string | null;
  extractionWarning?: string | null;
}

const PAYMENT_CHANNELS = ["BCA Virtual Account", "QRIS", "Bank Mandiri VA"];

function statusTone(status: string): string {
  switch (status) {
    case "PAID":
    case "ACCEPTED":
    case "EXACT_MATCH":
    case "APPROVED":
      return "bg-[var(--sf-success-soft)] text-[var(--sf-success)]";
    case "PARTIAL":
    case "PARTIAL_MATCH":
    case "OVERPAYMENT":
    case "DISPUTED":
      return "bg-[var(--sf-warning-soft)] text-[var(--sf-orange-ink)]";
    case "OVERDUE":
    case "CANCELLED":
    case "REJECTED":
      return "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]";
    case "SENT":
      return "bg-[var(--sf-accent-soft)] text-[var(--sf-accent)]";
    default:
      return "bg-[var(--sf-surface-subtle)] text-[var(--sf-ink-secondary)]";
  }
}

function formatStatusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

function parseOcrSummary(data: Record<string, unknown>): OcrSummary {
  const extracted =
    data.extracted && typeof data.extracted === "object"
      ? (data.extracted as Record<string, unknown>)
      : {};
  const transaction =
    data.transaction && typeof data.transaction === "object"
      ? (data.transaction as Record<string, unknown>)
      : {};
  const pick = <T,>(...vals: unknown[]): T | null => {
    for (const v of vals) {
      if (v !== undefined && v !== null && v !== "") return v as T;
    }
    return null;
  };
  return {
    amount: pick<number>(data.amount, extracted.amount, transaction.amount),
    senderName: pick<string>(
      data.senderName,
      extracted.senderName,
      transaction.senderName
    ),
    transactionDate: pick<string>(
      data.transactionDate,
      extracted.transactionDate,
      transaction.transactionDate
    ),
    externalRef: pick<string>(
      data.externalRef,
      extracted.externalRef,
      transaction.externalRef
    ),
    reconciliationStatus: pick<string>(
      data.reconciliationStatus,
      transaction.reconciliationStatus
    ),
    extractionWarning: pick<string>(
      data.extractionWarning,
      extracted.extractionWarning,
      data.warning
    ),
  };
}

export default function ClientPortalPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === "string" ? params.token : "";
  const encodedToken = encodeURIComponent(token);

  const [portal, setPortal] = useState<{
    invoice: PortalInvoice;
    recentSubmissions: PortalSubmission[];
    allowSimulator: boolean;
    externalPaymentUrl: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isNotFound, setIsNotFound] = useState(false);

  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [showDisputeForm, setShowDisputeForm] = useState(false);
  const [disputeNote, setDisputeNote] = useState("");

  const [paymentTab, setPaymentTab] = useState<"receipt" | "online">("receipt");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptAmount, setReceiptAmount] = useState("");
  const [receiptSender, setReceiptSender] = useState("");
  const [receiptNote, setReceiptNote] = useState("");
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [ocrSummary, setOcrSummary] = useState<OcrSummary | null>(null);

  const [channel, setChannel] = useState(PAYMENT_CHANNELS[0]);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payMessage, setPayMessage] = useState<string | null>(null);

  const loadPortal = useCallback(
    async (silent = false) => {
      if (!token) return;
      if (!silent) setLoading(true);
      setError(null);
      setIsNotFound(false);
      try {
        const res = await fetch(`/api/client/${encodedToken}`, {
          cache: "no-store",
        });
        if (res.status === 404) {
          setIsNotFound(true);
          setPortal(null);
          setError("This invoice link is invalid or no longer available.");
          return;
        }
        const data = (await res.json()) as PortalResponse;
        if (!res.ok || !data.invoice) {
          throw new Error(data.error || "Unable to load invoice details.");
        }
        setPortal({
          invoice: data.invoice,
          recentSubmissions:
            data.recentSubmissions || data.invoice.recentSubmissions || [],
          allowSimulator: Boolean(
            data.allowSimulator ?? data.invoice.allowSimulator ?? false
          ),
          externalPaymentUrl:
            data.externalPaymentUrl ?? data.invoice.externalPaymentUrl ?? null,
        });
      } catch (err) {
        if (!silent) setPortal(null);
        setError(
          err instanceof Error ? err.message : "Unable to load invoice details."
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token, encodedToken]
  );

  useEffect(() => {
    void loadPortal(false);
  }, [loadPortal]);

  async function submitConfirmation(action: "ACCEPT" | "DISPUTE") {
    if (action === "DISPUTE" && !disputeNote.trim()) {
      setConfirmError("Please enter a note explaining the requested revision.");
      return;
    }
    setConfirmBusy(true);
    setConfirmError(null);
    setConfirmMessage(null);
    try {
      const res = await fetch(`/api/client/${encodedToken}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "DISPUTE"
            ? { action, note: disputeNote.trim() }
            : { action }
        ),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not update invoice confirmation.");
      }
      setConfirmMessage(
        action === "ACCEPT"
          ? "Invoice confirmed. Thank you for reviewing the details."
          : "Revision request sent to the business owner."
      );
      setShowDisputeForm(false);
      setDisputeNote("");
      await loadPortal(true);
    } catch (err) {
      setConfirmError(
        err instanceof Error
          ? err.message
          : "Could not update invoice confirmation."
      );
    } finally {
      setConfirmBusy(false);
    }
  }

  async function handleReceiptSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!receiptFile) {
      setReceiptError("Please select a PNG, JPG, WEBP, or PDF transfer receipt.");
      return;
    }
    setReceiptBusy(true);
    setReceiptError(null);
    setOcrSummary(null);
    try {
      const formData = new FormData();
      formData.append("file", receiptFile);
      if (receiptAmount.trim()) formData.append("claimedAmount", receiptAmount.trim());
      if (receiptSender.trim()) {
        formData.append("senderName", receiptSender.trim());
      }
      if (receiptNote.trim()) formData.append("note", receiptNote.trim());

      const res = await fetch(`/api/client/${encodedToken}/receipt`, {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Failed to upload payment receipt."
        );
      }
      setOcrSummary(parseOcrSummary(data));
      setReceiptFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setReceiptAmount("");
      setReceiptSender("");
      setReceiptNote("");
      await loadPortal(true);
    } catch (err) {
      setReceiptError(
        err instanceof Error
          ? err.message
          : "Failed to upload payment receipt."
      );
    } finally {
      setReceiptBusy(false);
    }
  }

  async function handleSimulatorPay(amount: number) {
    if (!portal) return;
    setPayBusy(true);
    setPayError(null);
    setPayMessage(null);
    try {
      const res = await fetch(`/api/client/${encodedToken}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          paymentMethod: channel,
          senderName: portal.invoice.client?.companyName || "Client Portal",
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        reconciliationStatus?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Sandbox payment request failed.");
      }
      const statusText = data.reconciliationStatus
        ? ` (${formatStatusLabel(data.reconciliationStatus)})`
        : "";
      setPayMessage(
        `Payment notification recorded${statusText}. The business owner will review and confirm the ledger update.`
      );
      await loadPortal(true);
    } catch (err) {
      setPayError(
        err instanceof Error ? err.message : "Sandbox payment request failed."
      );
    } finally {
      setPayBusy(false);
    }
  }

  const invoice = portal?.invoice || null;
  const lineItems = invoice?.items || [];
  const discountAmount =
    invoice?.discountAmount ?? invoice?.project?.discountAmount ?? 0;
  const taxRatePercent =
    invoice?.taxRatePercent ?? invoice?.project?.taxRatePercent;
  const confirmationStatus = invoice?.clientConfirmationStatus || "UNCONFIRMED";
  const hasBankDetails = Boolean(
    invoice?.profile?.bankName || invoice?.profile?.bankAccountNumber
  );
  const hasOnlineCheckout = Boolean(
    portal?.externalPaymentUrl || portal?.allowSimulator
  );

  return (
    <main className="min-h-screen bg-[var(--sf-bg)] px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="inline-flex h-10 w-10 items-center justify-center rounded-[var(--sf-radius)] bg-[var(--sf-navy)] text-xs font-semibold text-[var(--sf-surface)]"
              aria-hidden="true"
            >
              SF
            </span>
            <div>
              <p className="text-sm font-semibold text-[var(--sf-navy)]">
                {invoice?.profile?.businessName || APP_NAME}
              </p>
              <p className="text-xs text-[var(--sf-ink-muted)]">
                {APP_NAME} client invoice portal
              </p>
            </div>
          </div>
        </header>

        {loading ? (
          <div
            role="status"
            className="space-y-4 rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6 sm:p-8"
          >
            <div className="h-6 w-48 animate-pulse rounded bg-[var(--sf-surface-subtle)]" />
            <div className="h-10 w-72 animate-pulse rounded bg-[var(--sf-surface-subtle)]" />
            <div className="h-24 w-full animate-pulse rounded bg-[var(--sf-surface-subtle)]" />
            <span className="sr-only">Loading invoice details...</span>
          </div>
        ) : error && !invoice ? (
          <section
            role="alert"
            className="rounded-[var(--sf-radius)] border border-[var(--sf-danger)] bg-[var(--sf-danger-soft)] p-6 text-sm text-[var(--sf-danger)]"
          >
            <h1 className="font-display text-xl font-semibold">
              {isNotFound ? "Invoice link not found" : "Unable to load invoice"}
            </h1>
            <p className="mt-2">{error}</p>
            {!isNotFound && (
              <button
                type="button"
                onClick={() => void loadPortal(false)}
                className="mt-4 min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-danger)] px-4 text-sm font-semibold text-[var(--sf-surface)]"
              >
                Retry
              </button>
            )}
          </section>
        ) : invoice ? (
          <>
            <section className="overflow-hidden rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]">
              <div className="border-b border-[var(--sf-border)] p-6 sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-[var(--sf-ink-muted)]">
                      Invoice
                    </p>
                    <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight text-[var(--sf-navy)] sm:text-3xl">
                      <span className="font-mono-code">
                        {invoice.invoiceNumber}
                      </span>
                    </h1>
                    {invoice.title && (
                      <p className="mt-1 text-sm text-[var(--sf-ink-secondary)]">
                        {invoice.title}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span
                      className={`inline-flex items-center rounded px-2.5 py-1 text-xs font-semibold ${statusTone(
                        invoice.effectiveStatus
                      )}`}
                    >
                      {formatStatusLabel(invoice.effectiveStatus)}
                    </span>
                    {invoice.effectiveStatus !== "CANCELLED" && (
                      <span
                        className={`inline-flex items-center rounded px-2.5 py-1 text-xs font-semibold ${statusTone(
                          confirmationStatus
                        )}`}
                      >
                        {formatStatusLabel(confirmationStatus)}
                      </span>
                    )}
                  </div>
                </div>

                <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs font-medium text-[var(--sf-ink-muted)]">
                      Billed to
                    </dt>
                    <dd className="mt-1 font-medium text-[var(--sf-ink)]">
                      {invoice.client?.companyName || "-"}
                    </dd>
                    {invoice.client?.picName && (
                      <dd className="text-xs text-[var(--sf-ink-secondary)]">
                        Attn: {invoice.client.picName}
                      </dd>
                    )}
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-[var(--sf-ink-muted)]">
                      Project
                    </dt>
                    <dd className="mt-1 font-medium text-[var(--sf-ink)]">
                      {invoice.project?.title || invoice.title || "-"}
                    </dd>
                    {invoice.milestone && (
                      <dd className="text-xs text-[var(--sf-ink-secondary)]">
                        {invoice.milestone.name} ({invoice.milestone.percentage}%)
                      </dd>
                    )}
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-[var(--sf-ink-muted)]">
                      Due date
                    </dt>
                    <dd className="mt-1 font-medium text-[var(--sf-ink)]">
                      {formatDate(invoice.dueDate)}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--sf-border)] bg-[var(--sf-surface-subtle)] px-6 py-5 sm:px-8">
                <div>
                  <p className="text-xs font-medium text-[var(--sf-ink-muted)]">
                    Balance due
                  </p>
                  <p className="tabular-nums mt-0.5 text-3xl font-semibold text-[var(--sf-navy)]">
                    {formatIDR(invoice.balanceDue)}
                  </p>
                </div>
                <a
                  href={`/api/client/${encodedToken}/pdf`}
                  download
                  className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-4 text-sm font-semibold text-[var(--sf-ink)] transition-colors hover:bg-[var(--sf-bg)]"
                >
                  Download Invoice PDF
                </a>
              </div>

              <div className="border-b border-[var(--sf-border)] p-6 sm:p-8">
                <h2 className="text-sm font-semibold text-[var(--sf-navy)]">
                  Line items
                </h2>
                {lineItems.length === 0 ? (
                  <p className="mt-3 text-sm text-[var(--sf-ink-secondary)]">
                    No itemized lines attached to this invoice.
                  </p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[var(--sf-border)] text-xs text-[var(--sf-ink-muted)]">
                        <tr>
                          <th className="py-2 pr-4 font-medium">Description</th>
                          <th className="py-2 pr-4 text-right font-medium">
                            Qty
                          </th>
                          <th className="py-2 pr-4 text-right font-medium">
                            Unit price
                          </th>
                          <th className="py-2 text-right font-medium">
                            Amount
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--sf-border)]">
                        {lineItems.map((item, idx) => (
                          <tr key={item.id || `${item.name}-${idx}`}>
                            <td className="py-3 pr-4 text-[var(--sf-ink)]">
                              {item.name}
                            </td>
                            <td className="tabular-nums py-3 pr-4 text-right text-[var(--sf-ink-secondary)]">
                              {item.quantity} {item.unit}
                            </td>
                            <td className="tabular-nums py-3 pr-4 text-right text-[var(--sf-ink-secondary)]">
                              {formatIDR(item.unitPrice)}
                            </td>
                            <td className="tabular-nums py-3 text-right font-medium text-[var(--sf-ink)]">
                              {formatIDR(item.lineTotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="grid gap-6 p-6 sm:grid-cols-2 sm:p-8">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--sf-navy)]">
                    Bank transfer details
                  </h2>
                  {hasBankDetails ? (
                    <dl className="mt-3 space-y-2 text-sm">
                      {invoice.profile?.bankName && (
                        <div>
                          <dt className="text-xs text-[var(--sf-ink-muted)]">
                            Bank
                          </dt>
                          <dd className="font-medium text-[var(--sf-ink)]">
                            {invoice.profile.bankName}
                          </dd>
                        </div>
                      )}
                      {invoice.profile?.bankAccountNumber && (
                        <div>
                          <dt className="text-xs text-[var(--sf-ink-muted)]">
                            Account number
                          </dt>
                          <dd className="font-mono-code tabular-nums font-semibold text-[var(--sf-ink)]">
                            {invoice.profile.bankAccountNumber}
                          </dd>
                        </div>
                      )}
                      {invoice.profile?.bankAccountHolder && (
                        <div>
                          <dt className="text-xs text-[var(--sf-ink-muted)]">
                            Account holder
                          </dt>
                          <dd className="font-medium text-[var(--sf-ink)]">
                            {invoice.profile.bankAccountHolder}
                          </dd>
                        </div>
                      )}
                    </dl>
                  ) : (
                    <p className="mt-3 text-sm text-[var(--sf-ink-secondary)]">
                      Bank account details have not been configured for this
                      invoice.
                    </p>
                  )}
                </div>

                <div>
                  <h2 className="text-sm font-semibold text-[var(--sf-navy)]">
                    Invoice summary
                  </h2>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-[var(--sf-ink-secondary)]">
                        Subtotal
                      </dt>
                      <dd className="tabular-nums text-[var(--sf-ink)]">
                        {formatIDR(invoice.subtotalAmount)}
                      </dd>
                    </div>
                    {discountAmount > 0 && (
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[var(--sf-ink-secondary)]">
                          Discount
                        </dt>
                        <dd className="tabular-nums text-[var(--sf-success)]">
                          -{formatIDR(discountAmount)}
                        </dd>
                      </div>
                    )}
                    {invoice.taxAmount > 0 && (
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[var(--sf-ink-secondary)]">
                          Tax / PPN
                          {typeof taxRatePercent === "number" &&
                          taxRatePercent > 0
                            ? ` (${taxRatePercent}%)`
                            : ""}
                        </dt>
                        <dd className="tabular-nums text-[var(--sf-ink)]">
                          {formatIDR(invoice.taxAmount)}
                        </dd>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-4 border-t border-[var(--sf-border)] pt-2 font-semibold">
                      <dt className="text-[var(--sf-ink)]">Total billed</dt>
                      <dd className="tabular-nums text-[var(--sf-ink)]">
                        {formatIDR(invoice.totalAmount)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-[var(--sf-ink-secondary)]">
                        Paid to date
                      </dt>
                      <dd className="tabular-nums text-[var(--sf-success)]">
                        {formatIDR(invoice.paidAmount)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            </section>

            {invoice.effectiveStatus === "CANCELLED" && (
              <section
                role="status"
                className="rounded-[var(--sf-radius)] border border-[var(--sf-danger)] bg-[var(--sf-danger-soft)] p-6 text-sm font-medium text-[var(--sf-danger)]"
              >
                This invoice has been cancelled and no longer requires action or
                payment.
              </section>
            )}

            {invoice.effectiveStatus !== "CANCELLED" && (
              <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6 sm:p-8">
                <h2 className="font-display text-xl font-semibold text-[var(--sf-navy)]">
                  Invoice confirmation
                </h2>
                <p className="mt-1 text-sm text-[var(--sf-ink-secondary)]">
                  Confirm the line items and total before making payment, or
                  send a revision note to the business owner.
                </p>

                {confirmationStatus === "ACCEPTED" ? (
                  <div className="mt-4 flex items-start gap-2.5 rounded-[var(--sf-radius)] bg-[var(--sf-success-soft)] p-4 text-sm text-[var(--sf-success)]">
                    <CheckCircleIcon className="mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                      <p className="font-semibold">Invoice confirmed</p>
                      {invoice.clientConfirmedAt && (
                        <p className="mt-0.5 text-xs">
                          Accepted on{" "}
                          {formatDateTime(invoice.clientConfirmedAt)}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 space-y-4">
                    {confirmationStatus === "DISPUTED" && (
                      <div className="flex items-start gap-2.5 rounded-[var(--sf-radius)] bg-[var(--sf-warning-soft)] p-4 text-sm text-[var(--sf-orange-ink)]">
                        <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
                        <div>
                          <p className="font-semibold">Revision requested</p>
                          {invoice.clientNote && (
                            <p className="mt-1 text-sm text-[var(--sf-ink)]">
                              {invoice.clientNote}
                            </p>
                          )}
                          <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
                            Once the business owner updates the invoice, you can
                            confirm it below.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        disabled={confirmBusy}
                        onClick={() => void submitConfirmation("ACCEPT")}
                        className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-navy)] px-5 text-sm font-semibold text-[var(--sf-surface)] transition-colors hover:bg-[var(--sf-accent-hover)] disabled:opacity-60"
                      >
                        {confirmBusy
                          ? "Saving..."
                          : "Accept & Confirm Invoice"}
                      </button>
                      <button
                        type="button"
                        disabled={confirmBusy}
                        onClick={() => {
                          setShowDisputeForm((prev) => !prev);
                          setConfirmError(null);
                        }}
                        className="min-h-[44px] rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-5 text-sm font-medium text-[var(--sf-ink)] transition-colors hover:bg-[var(--sf-surface-subtle)] disabled:opacity-60"
                      >
                        Request Revision
                      </button>
                    </div>

                    {showDisputeForm && (
                      <div className="space-y-3 border-t border-[var(--sf-border)] pt-4">
                        <div>
                          <label
                            htmlFor="revision-note"
                            className="block text-sm font-medium text-[var(--sf-ink)]"
                          >
                            Revision request note
                          </label>
                          <textarea
                            id="revision-note"
                            rows={3}
                            value={disputeNote}
                            onChange={(e) => setDisputeNote(e.target.value)}
                            placeholder="Describe which line item, amount, or date needs adjustment..."
                            className="mt-1.5 w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 py-2.5 text-sm text-[var(--sf-ink)]"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={confirmBusy}
                            onClick={() => void submitConfirmation("DISPUTE")}
                            className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-4 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] disabled:opacity-60"
                          >
                            {confirmBusy
                              ? "Submitting..."
                              : "Submit Revision Request"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowDisputeForm(false);
                              setConfirmError(null);
                            }}
                            className="min-h-[44px] rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-4 text-sm font-medium text-[var(--sf-ink-secondary)]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {confirmError && (
                  <p
                    role="alert"
                    className="mt-4 rounded-[var(--sf-radius)] bg-[var(--sf-danger-soft)] px-4 py-3 text-sm text-[var(--sf-danger)]"
                  >
                    {confirmError}
                  </p>
                )}
                {confirmMessage && (
                  <p
                    role="status"
                    className="mt-4 rounded-[var(--sf-radius)] bg-[var(--sf-success-soft)] px-4 py-3 text-sm text-[var(--sf-success)]"
                  >
                    {confirmMessage}
                  </p>
                )}
              </section>
            )}

            {invoice.effectiveStatus !== "CANCELLED" && (
              <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6 sm:p-8">
                <h2 className="font-display text-xl font-semibold text-[var(--sf-navy)]">
                  Payment and transfer proof
                </h2>

                {invoice.balanceDue <= 0 ? (
                  <div className="mt-4 flex items-center gap-2.5 rounded-[var(--sf-radius)] bg-[var(--sf-success-soft)] p-4 text-sm font-medium text-[var(--sf-success)]">
                    <CheckCircleIcon className="h-5 w-5 shrink-0" />
                    <span>This invoice has been settled in full.</span>
                  </div>
                ) : (
                  <div className="mt-4 space-y-5">
                    {hasOnlineCheckout && (
                      <div
                        role="tablist"
                        aria-label="Payment options"
                        className="flex flex-wrap gap-2 border-b border-[var(--sf-border)] pb-3"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={paymentTab === "receipt"}
                          onClick={() => setPaymentTab("receipt")}
                          className={`min-h-[44px] rounded-[var(--sf-radius)] px-4 text-sm font-semibold transition-colors ${
                            paymentTab === "receipt"
                              ? "bg-[var(--sf-accent-soft)] text-[var(--sf-accent)]"
                              : "text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)]"
                          }`}
                        >
                          Upload Transfer Receipt
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={paymentTab === "online"}
                          onClick={() => setPaymentTab("online")}
                          className={`min-h-[44px] rounded-[var(--sf-radius)] px-4 text-sm font-semibold transition-colors ${
                            paymentTab === "online"
                              ? "bg-[var(--sf-accent-soft)] text-[var(--sf-accent)]"
                              : "text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)]"
                          }`}
                        >
                          Online Checkout
                        </button>
                      </div>
                    )}

                    {(!hasOnlineCheckout || paymentTab === "receipt") && (
                      <form
                        onSubmit={handleReceiptSubmit}
                        className="space-y-4"
                      >
                        <div>
                          <label
                            htmlFor="receipt-file"
                            className="block text-sm font-medium text-[var(--sf-ink)]"
                          >
                            Upload Bank Transfer Receipt (PNG, JPG, WEBP, PDF)
                          </label>
                          <input
                            ref={fileInputRef}
                            id="receipt-file"
                            type="file"
                            accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              setReceiptFile(file);
                              setReceiptError(null);
                            }}
                            className="mt-1.5 block min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 py-2 text-sm text-[var(--sf-ink)] file:mr-3 file:rounded file:border-0 file:bg-[var(--sf-surface-subtle)] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--sf-ink)]"
                          />
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor="receipt-amount"
                              className="block text-sm font-medium text-[var(--sf-ink)]"
                            >
                              Transfer Amount (IDR, optional)
                            </label>
                            <input
                              id="receipt-amount"
                              type="number"
                              inputMode="numeric"
                              min={0}
                              value={receiptAmount}
                              onChange={(e) => setReceiptAmount(e.target.value)}
                              placeholder="Used if receipt text is unclear"
                              className="tabular-nums mt-1.5 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="receipt-sender"
                              className="block text-sm font-medium text-[var(--sf-ink)]"
                            >
                              Sender Name (optional)
                            </label>
                            <input
                              id="receipt-sender"
                              type="text"
                              value={receiptSender}
                              onChange={(e) => setReceiptSender(e.target.value)}
                              placeholder="Account holder name"
                              className="mt-1.5 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="receipt-note"
                            className="block text-sm font-medium text-[var(--sf-ink)]"
                          >
                            Note (optional)
                          </label>
                          <input
                            id="receipt-note"
                            type="text"
                            value={receiptNote}
                            onChange={(e) => setReceiptNote(e.target.value)}
                            placeholder="Additional transfer reference or memo"
                            className="mt-1.5 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={receiptBusy}
                          className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-5 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] disabled:opacity-60"
                        >
                          {receiptBusy
                            ? "Uploading and Reading Receipt..."
                            : "Submit Payment Proof"}
                        </button>

                        {receiptError && (
                          <p
                            role="alert"
                            className="rounded-[var(--sf-radius)] bg-[var(--sf-danger-soft)] px-4 py-3 text-sm text-[var(--sf-danger)]"
                          >
                            {receiptError}
                          </p>
                        )}

                        {ocrSummary && (
                          <div
                            role="status"
                            className={`space-y-2 rounded-[var(--sf-radius)] p-4 text-sm ${
                              ocrSummary.extractionWarning
                                ? "bg-[var(--sf-warning-soft)] text-[var(--sf-orange-ink)]"
                                : "bg-[var(--sf-accent-soft)] text-[var(--sf-ink)]"
                            }`}
                          >
                            <p className="font-semibold text-[var(--sf-navy)]">
                              Receipt submitted for verification
                            </p>
                            {ocrSummary.extractionWarning && (
                              <p className="text-xs text-[var(--sf-orange-ink)]">
                                {ocrSummary.extractionWarning}
                              </p>
                            )}
                            <dl className="grid gap-2 pt-1 text-xs sm:grid-cols-2">
                              {typeof ocrSummary.amount === "number" && (
                                <div>
                                  <dt className="text-[var(--sf-ink-muted)]">
                                    Extracted amount
                                  </dt>
                                  <dd className="tabular-nums font-semibold text-[var(--sf-ink)]">
                                    {formatIDR(ocrSummary.amount)}
                                  </dd>
                                </div>
                              )}
                              {ocrSummary.senderName && (
                                <div>
                                  <dt className="text-[var(--sf-ink-muted)]">
                                    Sender
                                  </dt>
                                  <dd className="font-medium text-[var(--sf-ink)]">
                                    {ocrSummary.senderName}
                                  </dd>
                                </div>
                              )}
                              {ocrSummary.transactionDate && (
                                <div>
                                  <dt className="text-[var(--sf-ink-muted)]">
                                    Transaction date
                                  </dt>
                                  <dd className="font-medium text-[var(--sf-ink)]">
                                    {formatDate(ocrSummary.transactionDate)}
                                  </dd>
                                </div>
                              )}
                              {ocrSummary.externalRef && (
                                <div>
                                  <dt className="text-[var(--sf-ink-muted)]">
                                    Reference
                                  </dt>
                                  <dd className="font-mono-code font-medium text-[var(--sf-ink)]">
                                    {ocrSummary.externalRef}
                                  </dd>
                                </div>
                              )}
                              {ocrSummary.reconciliationStatus && (
                                <div>
                                  <dt className="text-[var(--sf-ink-muted)]">
                                    Match status
                                  </dt>
                                  <dd className="mt-0.5">
                                    <span
                                      className={`inline-flex rounded px-2 py-0.5 text-[11px] font-semibold ${statusTone(
                                        ocrSummary.reconciliationStatus
                                      )}`}
                                    >
                                      {formatStatusLabel(
                                        ocrSummary.reconciliationStatus
                                      )}
                                    </span>
                                  </dd>
                                </div>
                              )}
                            </dl>
                          </div>
                        )}
                      </form>
                    )}

                    {hasOnlineCheckout && paymentTab === "online" && (
                      <div className="space-y-5">
                        {portal?.externalPaymentUrl && (
                          <div className="space-y-2">
                            <p className="text-sm text-[var(--sf-ink-secondary)]">
                              Complete payment securely through the configured
                              online payment page.
                            </p>
                            <a
                              href={portal.externalPaymentUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-5 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)]"
                            >
                              Pay Online
                            </a>
                          </div>
                        )}

                        {portal?.allowSimulator && (
                          <div
                            className={
                              portal.externalPaymentUrl
                                ? "space-y-4 border-t border-[var(--sf-border)] pt-5"
                                : "space-y-4"
                            }
                          >
                            <div>
                              <p className="text-sm font-semibold text-[var(--sf-navy)]">
                                Sandbox payment channel
                              </p>
                              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                                {PAYMENT_CHANNELS.map((option) => (
                                  <button
                                    key={option}
                                    type="button"
                                    onClick={() => setChannel(option)}
                                    className={`min-h-[44px] rounded-[var(--sf-radius)] border px-3 text-xs font-semibold transition-colors ${
                                      channel === option
                                        ? "border-[var(--sf-accent)] bg-[var(--sf-accent-soft)] text-[var(--sf-accent)]"
                                        : "border-[var(--sf-border-strong)] bg-[var(--sf-surface)] text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
                                    }`}
                                  >
                                    {option}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-3">
                              <button
                                type="button"
                                disabled={payBusy}
                                onClick={() =>
                                  void handleSimulatorPay(invoice.balanceDue)
                                }
                                className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-5 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] disabled:opacity-60"
                              >
                                {payBusy
                                  ? "Submitting..."
                                  : `Pay Full Balance (Sandbox)`}
                              </button>
                              <button
                                type="button"
                                disabled={payBusy}
                                onClick={() =>
                                  void handleSimulatorPay(
                                    Math.max(
                                      1000,
                                      Math.round(invoice.balanceDue * 0.5)
                                    )
                                  )
                                }
                                className="min-h-[44px] rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-5 text-sm font-medium text-[var(--sf-ink)] transition-colors hover:bg-[var(--sf-surface-subtle)] disabled:opacity-60"
                              >
                                Partial 50%
                              </button>
                            </div>
                          </div>
                        )}

                        {payError && (
                          <p
                            role="alert"
                            className="rounded-[var(--sf-radius)] bg-[var(--sf-danger-soft)] px-4 py-3 text-sm text-[var(--sf-danger)]"
                          >
                            {payError}
                          </p>
                        )}
                        {payMessage && (
                          <p
                            role="status"
                            className="rounded-[var(--sf-radius)] bg-[var(--sf-success-soft)] px-4 py-3 text-sm text-[var(--sf-success)]"
                          >
                            {payMessage}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {portal && portal.recentSubmissions.length > 0 && (
              <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6 sm:p-8">
                <h2 className="font-display text-lg font-semibold text-[var(--sf-navy)]">
                  Recent payment submissions
                </h2>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--sf-border)] text-[var(--sf-ink-muted)]">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Date</th>
                        <th className="py-2 pr-3 font-medium">Sender</th>
                        <th className="py-2 pr-3 font-medium">Reference</th>
                        <th className="py-2 pr-3 text-right font-medium">
                          Amount
                        </th>
                        <th className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--sf-border)]">
                      {portal.recentSubmissions.map((sub) => (
                        <tr key={sub.id}>
                          <td className="py-3 pr-3 text-[var(--sf-ink-secondary)]">
                            {formatDate(sub.transactionDate)}
                          </td>
                          <td className="py-3 pr-3 text-[var(--sf-ink)]">
                            {sub.senderName}
                          </td>
                          <td className="font-mono-code py-3 pr-3 text-[var(--sf-ink-secondary)]">
                            {sub.externalRef || "-"}
                          </td>
                          <td className="tabular-nums py-3 pr-3 text-right font-medium text-[var(--sf-ink)]">
                            {formatIDR(sub.amount)}
                          </td>
                          <td className="py-3">
                            <span
                              className={`inline-flex rounded px-2 py-0.5 text-[11px] font-semibold ${statusTone(
                                sub.reconciliationStatus
                              )}`}
                            >
                              {formatStatusLabel(sub.reconciliationStatus)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <footer className="pb-4 text-center text-xs text-[var(--sf-ink-muted)]">
              Issued by {invoice.profile?.businessName || APP_NAME} via{" "}
              {APP_NAME}
            </footer>
          </>
        ) : null}
      </div>
    </main>
  );
}
