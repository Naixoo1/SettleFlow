"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatDate, formatIDR } from "@/lib/brand";
import { CloseIcon } from "@/components/Icons";
import { useWorkspace } from "@/components/WorkspaceContext";

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  dueDate: string;
  effectiveStatus: string;
  paymentLinkUrl: string;
  paymentProvider: string;
  followupTier: string | null;
  client: {
    companyName: string;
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

const STATUS_TABS = ["ALL", "OVERDUE", "SENT", "PARTIAL", "PAID", "CANCELLED"];

export default function InvoicesPage() {
  const { refreshKey, triggerRefresh, openCopilotWithPrompt } = useWorkspace();
  const reqSeqRef = useRef(0);
  const loadedOnceRef = useRef(false);
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [pdfPreviewInvoice, setPdfPreviewInvoice] = useState<InvoiceRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<InvoiceRow | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadInvoices = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    if (!loadedOnceRef.current) setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/invoices", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load invoices.");
      const data = (await res.json()) as { invoices: InvoiceRow[] };
      if (seq !== reqSeqRef.current) return;
      setRows(data.invoices || []);
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : "Failed to load invoices.");
      }
    } finally {
      if (seq === reqSeqRef.current) {
        loadedOnceRef.current = true;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadInvoices();
  }, [refreshKey, loadInvoices]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setPdfPreviewInvoice(null);
        setCancelTarget(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function handleCopyLink(inv: InvoiceRow) {
    if (!inv.paymentLinkUrl) return;
    try {
      await navigator.clipboard.writeText(inv.paymentLinkUrl);
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId((curr) => (curr === inv.id ? null : curr)), 2000);
    } catch {
      setActionError("Could not copy payment link to clipboard.");
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/invoices/${cancelTarget.id}/cancel`, {
        method: "POST",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to cancel invoice.");
      setCancelTarget(null);
      triggerRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to cancel invoice.");
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  }

  const filtered = rows.filter((inv) => {
    if (statusFilter !== "ALL" && inv.effectiveStatus !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hit =
        inv.invoiceNumber.toLowerCase().includes(q) ||
        (inv.client?.companyName || "").toLowerCase().includes(q) ||
        (inv.project?.title || "").toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--sf-navy)] sm:text-3xl">
            Invoices &amp; Payment Links
          </h1>
          <p className="mt-1 text-sm text-[var(--sf-ink-secondary)]">
            Download generated PDF invoices, open payment links, or draft tiered
            reminders
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            openCopilotWithPrompt(
              "Find pending milestones and prepare invoice drafts for approval."
            )
          }
          className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-4 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)]"
        >
          Prepare Pending Invoices
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`min-h-[44px] rounded-[var(--sf-radius)] px-3 text-xs font-semibold transition-colors ${
                statusFilter === tab
                  ? "bg-[var(--sf-navy)] text-white"
                  : "border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search invoice, client, or project..."
          aria-label="Search invoices"
          className="min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-xs text-[var(--sf-ink)] sm:w-64"
        />
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-[var(--sf-radius)] border border-rose-300 bg-[var(--sf-danger-soft)] px-4 py-3 text-xs text-[var(--sf-danger)]"
        >
          {actionError}
        </div>
      )}

      {loading ? (
        <div
          role="status"
          className="h-44 animate-pulse rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]"
        >
          <span className="sr-only">Loading invoices...</span>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-[var(--sf-radius)] border border-rose-200 bg-[var(--sf-danger-soft)] p-5 text-sm text-[var(--sf-danger)]"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={loadInvoices}
            className="mt-3 min-h-[44px] cursor-pointer rounded bg-[var(--sf-danger)] px-4 text-xs font-semibold text-white"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[var(--sf-radius)] border border-dashed border-[var(--sf-border-strong)] bg-[var(--sf-surface)] p-8 text-center">
          <p className="text-sm font-medium text-[var(--sf-ink)]">
            {rows.length === 0 ? "No invoices created yet" : "No matching invoices"}
          </p>
          <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
            {rows.length === 0
              ? "Approve a milestone invoice draft in the Agent Copilot to issue your first PDF invoice and payment link."
              : "Adjust your status tab or search term."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--sf-border)] bg-[var(--sf-bg)] text-[var(--sf-ink-secondary)]">
              <tr>
                <th className="px-4 py-3 font-medium">Invoice</th>
                <th className="px-4 py-3 font-medium">Client &amp; Project</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 text-right font-medium">Paid</th>
                <th className="px-4 py-3 text-right font-medium">Balance</th>
                <th className="px-4 py-3 font-medium">Due Date</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--sf-border)]">
              {filtered.map((inv) => (
                <tr key={inv.id}>
                  <td className="font-mono-code px-4 py-3 font-semibold text-[var(--sf-ink)]">
                    {inv.invoiceNumber}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-[var(--sf-ink)]">
                      {inv.client?.companyName || "-"}
                    </p>
                    <p className="text-[11px] text-[var(--sf-ink-secondary)]">
                      {inv.project?.title || "-"}
                      {inv.milestone ? ` (${inv.milestone.name})` : ""}
                    </p>
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right text-[var(--sf-ink)]">
                    {formatIDR(inv.totalAmount)}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right text-[var(--sf-success)]">
                    <p>{formatIDR(inv.paidAmount)}</p>
                    {inv.paidAmount > inv.totalAmount && (
                      <p className="text-[10px] font-semibold text-[var(--sf-warning)]">
                        Overpaid by {formatIDR(inv.paidAmount - inv.totalAmount)}
                      </p>
                    )}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right font-semibold text-[var(--sf-ink)]">
                    {formatIDR(inv.balanceDue)}
                  </td>
                  <td className="px-4 py-3 text-[var(--sf-ink-secondary)]">
                    {formatDate(inv.dueDate)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${
                        inv.effectiveStatus === "PAID"
                          ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                          : inv.effectiveStatus === "OVERDUE"
                            ? "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                            : inv.effectiveStatus === "PARTIAL"
                              ? "bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
                              : "bg-[var(--sf-surface-subtle)] text-[var(--sf-ink-secondary)]"
                      }`}
                    >
                      {inv.effectiveStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPdfPreviewInvoice(inv)}
                        className="min-h-[44px] rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
                      >
                        PDF
                      </button>
                      {inv.paymentLinkUrl &&
                        inv.effectiveStatus !== "PAID" &&
                        inv.effectiveStatus !== "CANCELLED" && (
                          <>
                            <Link
                              href={inv.paymentLinkUrl}
                              className="inline-flex min-h-[44px] items-center rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-accent)] hover:bg-[var(--sf-accent-soft)]"
                            >
                              Pay Link
                            </Link>
                            <button
                              type="button"
                              onClick={() => handleCopyLink(inv)}
                              className="min-h-[44px] rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
                            >
                              {copiedId === inv.id ? "Copied" : "Copy Link"}
                            </button>
                          </>
                        )}
                      {inv.effectiveStatus !== "PAID" &&
                        inv.effectiveStatus !== "CANCELLED" && (
                          <button
                            type="button"
                            onClick={() =>
                              openCopilotWithPrompt(
                                `Draft a follow-up reminder for invoice ${inv.invoiceNumber}.`
                              )
                            }
                            className="min-h-[44px] rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
                          >
                            Follow Up
                          </button>
                        )}
                      {inv.effectiveStatus !== "PAID" &&
                        inv.effectiveStatus !== "CANCELLED" &&
                        inv.paidAmount === 0 && (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(inv)}
                            className="min-h-[44px] rounded border border-rose-300 px-3 text-xs font-medium text-[var(--sf-danger)] hover:bg-[var(--sf-danger-soft)]"
                          >
                            Cancel
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pdfPreviewInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-modal-title"
        >
          <div className="flex h-[85vh] w-full max-w-4xl flex-col rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--sf-border)] px-4 py-3">
              <div>
                <h2 id="pdf-modal-title" className="text-sm font-semibold text-[var(--sf-ink)]">
                  Invoice PDF: {pdfPreviewInvoice.invoiceNumber}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/api/invoices/${pdfPreviewInvoice.id}/pdf`}
                  download
                  className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-accent)] px-3 text-xs font-semibold text-white"
                >
                  Download PDF
                </a>
                <button
                  type="button"
                  onClick={() => setPdfPreviewInvoice(null)}
                  aria-label="Close PDF preview"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--sf-radius)] text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)]"
                >
                  <CloseIcon />
                </button>
              </div>
            </div>
            <iframe
              title={`PDF ${pdfPreviewInvoice.invoiceNumber}`}
              src={`/api/invoices/${pdfPreviewInvoice.id}/pdf`}
              className="w-full flex-1 bg-slate-100"
            />
          </div>
        </div>
      )}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-invoice-title"
        >
          <div className="w-full max-w-md rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6">
            <h2 id="cancel-invoice-title" className="text-base font-semibold text-[var(--sf-ink)]">
              Cancel invoice {cancelTarget.invoiceNumber}?
            </h2>
            <p className="mt-2 text-sm text-[var(--sf-ink-secondary)]">
              The invoice stays in audit history under CANCELLED, its payment link
              is disabled, and the linked milestone returns to PENDING so it can be
              re-billed.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-4 text-sm font-medium text-[var(--sf-ink)]"
              >
                Keep Invoice
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleConfirmCancel}
                className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] bg-[var(--sf-danger)] px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
              >
                {cancelling ? "Cancelling..." : "Confirm Cancel"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
