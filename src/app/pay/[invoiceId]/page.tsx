"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { APP_NAME, formatDate, formatIDR } from "@/lib/brand";

interface CheckoutInvoice {
  id: string;
  invoiceNumber: string;
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  dueDate: string;
  effectiveStatus: string;
  profile: {
    businessName: string;
    bankName: string;
    bankAccountNumber: string;
    bankAccountHolder: string;
  } | null;
  client: {
    companyName: string;
    picName: string;
    billingEmail: string;
  } | null;
  project: {
    title: string;
  } | null;
  milestone: {
    name: string;
    percentage: number;
  } | null;
}

const METHODS = ["BCA Virtual Account", "QRIS", "Bank Mandiri VA"];

export default function PaymentCheckoutPage() {
  const params = useParams<{ invoiceId: string }>();
  const invoiceId = params?.invoiceId || "";

  const [invoice, setInvoice] = useState<CheckoutInvoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState(METHODS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [webhookResult, setWebhookResult] = useState<{
    reconciliationStatus: string;
    discrepancyAmount: number;
  } | null>(null);

  const loadInvoice = useCallback(async () => {
    if (!invoiceId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Invoice not found.");
      const data = (await res.json()) as { invoice: CheckoutInvoice };
      setInvoice(data.invoice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load invoice.");
    } finally {
      setLoading(false);
    }
  }, [invoiceId]);

  useEffect(() => {
    void loadInvoice();
  }, [loadInvoice]);

  async function simulatePayment(amount: number) {
    if (!invoice) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/webhooks/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: invoice.id,
          amount,
          paymentMethod: method,
          senderName: invoice.client?.companyName || "Checkout Customer",
          provider: "SIMULATOR",
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        reconciliationStatus: string;
        discrepancyAmount: number;
      };
      if (!res.ok) throw new Error(data.error || "Payment webhook failed.");
      setWebhookResult({
        reconciliationStatus: data.reconciliationStatus,
        discrepancyAmount: data.discrepancyAmount,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment simulation failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--sf-bg)] px-4 py-10 sm:px-6">
      <div className="mx-auto max-w-xl">
        <div className="mb-6 flex items-center justify-between">
          <span className="text-base font-semibold text-[var(--sf-ink)]">
            {APP_NAME} Checkout Simulator
          </span>
          <Link
            href="/invoices"
            className="text-xs font-medium text-[var(--sf-accent)] hover:underline"
          >
            Back to Invoices
          </Link>
        </div>

        {loading ? (
          <div
            role="status"
            className="h-64 animate-pulse rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]"
          >
            <span className="sr-only">Loading invoice checkout details...</span>
          </div>
        ) : error && !invoice ? (
          <div className="rounded-[var(--sf-radius)] border border-rose-200 bg-[var(--sf-danger-soft)] p-6 text-sm text-[var(--sf-danger)]">
            {error}
          </div>
        ) : invoice ? (
          <div className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6">
            <div className="border-b border-[var(--sf-border)] pb-4">
              <p className="text-xs font-medium text-[var(--sf-ink-muted)]">
                {invoice.profile?.businessName || "Merchant Checkout"}
              </p>
              <h1 className="font-mono-code mt-1 text-xl font-semibold text-[var(--sf-ink)]">
                {invoice.invoiceNumber}
              </h1>
              <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
                Billed to {invoice.client?.companyName || "-"} | Due{" "}
                {formatDate(invoice.dueDate)}
              </p>
            </div>

            <div className="mt-4 flex items-baseline justify-between rounded-[var(--sf-radius)] bg-[var(--sf-bg)] p-4 border border-[var(--sf-border)]">
              <span className="text-sm font-medium text-[var(--sf-ink-secondary)]">
                Balance Due
              </span>
              <span className="tabular-nums text-2xl font-semibold text-[var(--sf-ink)]">
                {formatIDR(invoice.balanceDue)}
              </span>
            </div>

            <div className="mt-5">
              <p className="text-xs font-semibold text-[var(--sf-ink)]">
                Select Payment Channel
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {METHODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMethod(m)}
                    className={`min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] border px-2 text-xs font-medium ${
                      method === m
                        ? "border-[var(--sf-accent)] bg-[var(--sf-accent-soft)] text-[var(--sf-accent)]"
                        : "border-[var(--sf-border)] bg-[var(--sf-surface)] text-[var(--sf-ink-secondary)]"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {invoice.effectiveStatus === "CANCELLED" ? (
              <div className="mt-6 rounded-[var(--sf-radius)] border border-rose-200 bg-[var(--sf-danger-soft)] p-4 text-center text-sm font-medium text-[var(--sf-danger)]">
                This invoice has been cancelled and can no longer be paid.
              </div>
            ) : invoice.balanceDue > 0 ? (
              <div className="mt-6 space-y-2.5">
                <p className="text-xs font-semibold text-[var(--sf-ink)]">
                  Trigger Sandbox Payment Webhook
                </p>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => simulatePayment(invoice.balanceDue)}
                  className="min-h-[44px] w-full rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-4 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] disabled:opacity-60"
                >
                  {submitting
                    ? "Sending Webhook..."
                    : `Simulate Full Payment (${formatIDR(invoice.balanceDue)})`}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() =>
                      simulatePayment(Math.max(1000, Math.round(invoice.balanceDue * 0.5)))
                    }
                    className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
                  >
                    Partial 50%
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => simulatePayment(invoice.balanceDue + 500000)}
                    className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
                  >
                    Overpay +Rp 500.000
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-6 rounded-[var(--sf-radius)] bg-[var(--sf-success-soft)] p-4 text-center text-sm font-medium text-[var(--sf-success)]">
                This invoice has already been settled in full.
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="mt-4 rounded bg-[var(--sf-danger-soft)] px-3 py-2 text-xs text-[var(--sf-danger)]"
              >
                {error}
              </p>
            )}

            {webhookResult && (
              <div className="mt-5 rounded-[var(--sf-radius)] border border-emerald-200 bg-[var(--sf-success-soft)] p-4 text-xs text-[var(--sf-success)]">
                <p className="font-semibold">
                  Webhook delivered ({webhookResult.reconciliationStatus.replace("_", " ")})
                </p>
                <p className="mt-1">
                  A reconciliation gate has been created in the Agent Approval Queue
                  so you can verify and apply the ledger update.
                </p>
                <Link
                  href="/reconciliation"
                  className="mt-3 inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-success)] px-4 text-xs font-semibold text-white"
                >
                  Review in Reconciliation
                </Link>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </main>
  );
}
