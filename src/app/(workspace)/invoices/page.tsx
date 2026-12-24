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
  clientAccessToken?: string;
  clientConfirmationStatus?: string;
  clientConfirmedAt?: string | null;
  clientNote?: string;
  clientPortalPath?: string | null;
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

interface ClientOption {
  id: string;
  companyName: string;
  picName: string;
  billingEmail: string;
}

interface ProfileTaxConfig {
  taxEnabled: boolean;
  taxRatePercent: number;
}

interface ManualItemDraft {
  id: string;
  name: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

const STATUS_TABS = ["ALL", "OVERDUE", "SENT", "PARTIAL", "PAID", "CANCELLED"];

function defaultDueDateISO(daysAhead = 14): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

function isExternalPaymentUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      !parsed.pathname.startsWith("/pay/")
    );
  } catch {
    return false;
  }
}

function createEmptyItem(index: number): ManualItemDraft {
  return {
    id: `item-${Date.now()}-${index}`,
    name: "",
    quantity: "1",
    unit: "unit",
    unitPrice: "",
  };
}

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
  const [createdBanner, setCreatedBanner] = useState<{
    invoiceNumber: string;
    clientPortalPath: string | null;
  } | null>(null);
  const [copiedBanner, setCopiedBanner] = useState(false);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualLoading, setManualLoading] = useState(false);
  const [manualLoadError, setManualLoadError] = useState<string | null>(null);
  const [manualSubmitError, setManualSubmitError] = useState<string | null>(null);
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [clientOptions, setClientOptions] = useState<ClientOption[]>([]);
  const [manualClientId, setManualClientId] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualDueDate, setManualDueDate] = useState(() => defaultDueDateISO(14));
  const [manualItems, setManualItems] = useState<ManualItemDraft[]>(() => [
    createEmptyItem(1),
  ]);
  const [manualDiscount, setManualDiscount] = useState("0");
  const [manualTaxRate, setManualTaxRate] = useState("0");
  const [manualNotes, setManualNotes] = useState("");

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
        setManualOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function openManualModal() {
    setManualOpen(true);
    setManualLoading(true);
    setManualLoadError(null);
    setManualSubmitError(null);
    setManualTitle("");
    setManualDueDate(defaultDueDateISO(14));
    setManualItems([createEmptyItem(1)]);
    setManualDiscount("0");
    setManualTaxRate("0");
    setManualNotes("");

    try {
      const [clientsRes, profileRes] = await Promise.all([
        fetch("/api/clients", { cache: "no-store" }),
        fetch("/api/profile", { cache: "no-store" }),
      ]);
      if (!clientsRes.ok) throw new Error("Failed to load clients.");
      const clientsData = (await clientsRes.json()) as {
        clients?: ClientOption[];
      };
      const loadedClients = clientsData.clients || [];
      setClientOptions(loadedClients);
      setManualClientId(loadedClients[0]?.id || "");

      if (profileRes.ok) {
        const profileData = (await profileRes.json()) as {
          profile?: ProfileTaxConfig | null;
        };
        const profile = profileData.profile;
        setManualTaxRate(
          profile && profile.taxEnabled ? String(profile.taxRatePercent) : "0"
        );
      }
    } catch (err) {
      setManualLoadError(
        err instanceof Error ? err.message : "Failed to load invoice form data."
      );
    } finally {
      setManualLoading(false);
    }
  }

  function updateManualItem(
    id: string,
    field: keyof Omit<ManualItemDraft, "id">,
    value: string
  ) {
    setManualItems((curr) =>
      curr.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  }

  function addManualItemRow() {
    setManualItems((curr) => [...curr, createEmptyItem(curr.length + 1)]);
  }

  function removeManualItemRow(id: string) {
    setManualItems((curr) =>
      curr.length <= 1 ? curr : curr.filter((row) => row.id !== id)
    );
  }

  const manualSubtotal = manualItems.reduce((sum, row) => {
    const qty = Math.max(0, Number(row.quantity) || 0);
    const price = Math.max(0, Number(row.unitPrice) || 0);
    return sum + Math.round(qty * price);
  }, 0);
  const manualDiscountNum = Math.max(0, Math.round(Number(manualDiscount) || 0));
  const manualTaxRateNum = Math.max(0, Number(manualTaxRate) || 0);
  const manualTaxableBase = Math.max(0, manualSubtotal - manualDiscountNum);
  const manualTaxNum = Math.round(manualTaxableBase * (manualTaxRateNum / 100));
  const manualTotal = manualTaxableBase + manualTaxNum;

  async function handleManualSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setManualSubmitError(null);
    if (!manualClientId) {
      setManualSubmitError("Please select a client.");
      return;
    }
    if (!manualTitle.trim()) {
      setManualSubmitError("Please enter an invoice title.");
      return;
    }
    if (!manualDueDate) {
      setManualSubmitError("Please choose a due date.");
      return;
    }
    const items = manualItems
      .map((row) => ({
        name: row.name.trim(),
        quantity: Math.max(1, Math.round(Number(row.quantity) || 0)),
        unit: row.unit.trim() || "unit",
        unitPrice: Math.max(0, Math.round(Number(row.unitPrice) || 0)),
      }))
      .filter((row) => row.name.length > 0 && row.unitPrice > 0);
    if (items.length === 0) {
      setManualSubmitError(
        "Add at least one line item with a name and unit price greater than zero."
      );
      return;
    }

    setManualSubmitting(true);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: manualClientId,
          title: manualTitle.trim(),
          dueDate: manualDueDate,
          items,
          discountAmount: manualDiscountNum,
          taxRatePercent: manualTaxRateNum,
          notes: manualNotes.trim(),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        invoice?: {
          invoiceNumber?: string;
          clientPortalPath?: string | null;
          clientAccessToken?: string;
        };
        invoiceNumber?: string;
        clientPortalPath?: string | null;
        clientAccessToken?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to create invoice.");
      }
      const createdInvoice = data.invoice;
      const invoiceNumber =
        createdInvoice?.invoiceNumber || data.invoiceNumber || "New invoice";
      const token =
        createdInvoice?.clientAccessToken || data.clientAccessToken || "";
      const portalPath =
        createdInvoice?.clientPortalPath ||
        data.clientPortalPath ||
        (token ? `/client/${token}` : null);

      setManualOpen(false);
      setCopiedBanner(false);
      setCreatedBanner({
        invoiceNumber,
        clientPortalPath: portalPath,
      });
      triggerRefresh();
    } catch (err) {
      setManualSubmitError(
        err instanceof Error ? err.message : "Failed to create invoice."
      );
    } finally {
      setManualSubmitting(false);
    }
  }

  async function handleCopyClientLink(inv: InvoiceRow) {
    if (!inv.clientPortalPath) return;
    try {
      const fullUrl = `${window.location.origin}${inv.clientPortalPath}`;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId((curr) => (curr === inv.id ? null : curr)), 2000);
    } catch {
      setActionError("Could not copy client portal link to clipboard.");
    }
  }

  async function handleCopyBannerLink() {
    if (!createdBanner?.clientPortalPath) return;
    try {
      const fullUrl = `${window.location.origin}${createdBanner.clientPortalPath}`;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedBanner(true);
      setTimeout(() => setCopiedBanner(false), 2000);
    } catch {
      setActionError("Could not copy client portal link to clipboard.");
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
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void openManualModal()}
            className="min-h-[44px] rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-4 text-sm font-semibold text-[var(--sf-ink)] transition-colors hover:bg-[var(--sf-surface-subtle)]"
          >
            New Invoice (Manual)
          </button>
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

      {createdBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--sf-radius)] border border-[var(--sf-success)] bg-[var(--sf-success-soft)] px-4 py-3 text-sm text-[var(--sf-success)]"
        >
          <p className="font-medium">
            Invoice <span className="font-mono-code font-semibold">{createdBanner.invoiceNumber}</span> created.
          </p>
          <div className="flex items-center gap-2">
            {createdBanner.clientPortalPath && (
              <button
                type="button"
                onClick={() => void handleCopyBannerLink()}
                className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-success)] px-3 text-xs font-semibold text-[var(--sf-surface)]"
              >
                {copiedBanner ? "Copied" : "Copy Client Link"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCreatedBanner(null)}
              aria-label="Dismiss invoice created notice"
              className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--sf-radius)] text-[var(--sf-success)] hover:bg-[var(--sf-surface)]"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-[var(--sf-radius)] border border-[var(--sf-danger-border)] bg-[var(--sf-danger-soft)] px-4 py-3 text-xs text-[var(--sf-danger)]"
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
          className="rounded-[var(--sf-radius)] border border-[var(--sf-danger-border)] bg-[var(--sf-danger-soft)] p-5 text-sm text-[var(--sf-danger)]"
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
                <th className="px-4 py-3 font-medium">Client Status</th>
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
                    {inv.clientConfirmationStatus === "ACCEPTED" ? (
                      <span className="inline-block rounded bg-[var(--sf-success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--sf-success)]">
                        Confirmed
                      </span>
                    ) : inv.clientConfirmationStatus === "DISPUTED" ? (
                      <div className="max-w-[180px] space-y-1">
                        <span className="inline-block rounded bg-[var(--sf-danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--sf-danger)]">
                          Revision Requested
                        </span>
                        {inv.clientNote && (
                          <p className="line-clamp-2 text-[11px] text-[var(--sf-ink-secondary)]">
                            {inv.clientNote}
                          </p>
                        )}
                      </div>
                    ) : (
                      <span className="inline-block rounded bg-[var(--sf-surface-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--sf-ink-secondary)]">
                        Unconfirmed
                      </span>
                    )}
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
                      {inv.clientPortalPath &&
                        inv.effectiveStatus !== "CANCELLED" && (
                          <>
                            <a
                              href={inv.clientPortalPath}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] items-center rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-accent)] hover:bg-[var(--sf-accent-soft)]"
                            >
                              Client Portal
                            </a>
                            <button
                              type="button"
                              onClick={() => void handleCopyClientLink(inv)}
                              className="min-h-[44px] rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
                            >
                              {copiedId === inv.id
                                ? "Copied"
                                : "Copy Client Link"}
                            </button>
                          </>
                        )}
                      {isExternalPaymentUrl(inv.paymentLinkUrl) &&
                        inv.effectiveStatus !== "PAID" &&
                        inv.effectiveStatus !== "CANCELLED" && (
                          <a
                            href={inv.paymentLinkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-accent)] hover:bg-[var(--sf-accent-soft)]"
                          >
                            Pay Link
                          </a>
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
                            className="min-h-[44px] rounded border border-[var(--sf-danger-border)] px-3 text-xs font-medium text-[var(--sf-danger)] hover:bg-[var(--sf-danger-soft)]"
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

      {manualOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sf-scrim)] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-invoice-title"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--sf-border)] px-5 py-4">
              <h2
                id="manual-invoice-title"
                className="font-display text-lg font-semibold text-[var(--sf-navy)]"
              >
                New Invoice (Manual)
              </h2>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                aria-label="Close new invoice modal"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--sf-radius)] text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)]"
              >
                <CloseIcon />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5">
              {manualLoading ? (
                <div role="status" className="space-y-3 py-6">
                  <div className="h-10 animate-pulse rounded bg-[var(--sf-surface-subtle)]" />
                  <div className="h-10 animate-pulse rounded bg-[var(--sf-surface-subtle)]" />
                  <div className="h-24 animate-pulse rounded bg-[var(--sf-surface-subtle)]" />
                  <span className="sr-only">Loading clients and tax settings...</span>
                </div>
              ) : manualLoadError ? (
                <div
                  role="alert"
                  className="rounded-[var(--sf-radius)] border border-[var(--sf-danger)] bg-[var(--sf-danger-soft)] p-4 text-sm text-[var(--sf-danger)]"
                >
                  <p>{manualLoadError}</p>
                  <button
                    type="button"
                    onClick={() => void openManualModal()}
                    className="mt-3 min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-danger)] px-4 text-xs font-semibold text-[var(--sf-surface)]"
                  >
                    Retry
                  </button>
                </div>
              ) : clientOptions.length === 0 ? (
                <div className="rounded-[var(--sf-radius)] bg-[var(--sf-surface-subtle)] p-6 text-center">
                  <p className="text-sm font-medium text-[var(--sf-ink)]">
                    No clients available yet
                  </p>
                  <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
                    Add a client record before creating a manual invoice.
                  </p>
                  <Link
                    href="/settings"
                    onClick={() => setManualOpen(false)}
                    className="mt-4 inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-accent)] px-4 text-sm font-semibold text-[var(--sf-surface)] hover:bg-[var(--sf-accent-hover)]"
                  >
                    Go to Settings
                  </Link>
                </div>
              ) : (
                <form
                  id="manual-invoice-form"
                  onSubmit={handleManualSubmit}
                  className="space-y-5"
                >
                  <div>
                    <label
                      htmlFor="manual-client"
                      className="block text-sm font-medium text-[var(--sf-ink)]"
                    >
                      Client
                    </label>
                    <select
                      id="manual-client"
                      value={manualClientId}
                      onChange={(e) => setManualClientId(e.target.value)}
                      className="mt-1.5 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                    >
                      {clientOptions.map((client) => (
                        <option key={client.id} value={client.id}>
                          {client.companyName} ({client.billingEmail})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="manual-title"
                        className="block text-sm font-medium text-[var(--sf-ink)]"
                      >
                        Invoice Title
                      </label>
                      <input
                        id="manual-title"
                        type="text"
                        required
                        value={manualTitle}
                        onChange={(e) => setManualTitle(e.target.value)}
                        placeholder="e.g. Website redesign phase 1"
                        className="mt-1.5 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="manual-due-date"
                        className="block text-sm font-medium text-[var(--sf-ink)]"
                      >
                        Due Date
                      </label>
                      <input
                        id="manual-due-date"
                        type="date"
                        required
                        value={manualDueDate}
                        onChange={(e) => setManualDueDate(e.target.value)}
                        className="mt-1.5 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 border-t border-[var(--sf-border)] pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[var(--sf-navy)]">
                        Line items
                      </p>
                      <button
                        type="button"
                        onClick={addManualItemRow}
                        className="min-h-[44px] rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-3 text-xs font-semibold text-[var(--sf-accent)] hover:bg-[var(--sf-accent-soft)]"
                      >
                        Add Row
                      </button>
                    </div>

                    {manualItems.map((row, index) => (
                      <div
                        key={row.id}
                        className="grid gap-2 border-b border-[var(--sf-border)] pb-3 sm:grid-cols-12 sm:items-end"
                      >
                        <div className="sm:col-span-5">
                          <label
                            htmlFor={`item-name-${row.id}`}
                            className="block text-xs font-medium text-[var(--sf-ink-secondary)]"
                          >
                            Item name #{index + 1}
                          </label>
                          <input
                            id={`item-name-${row.id}`}
                            type="text"
                            value={row.name}
                            onChange={(e) =>
                              updateManualItem(row.id, "name", e.target.value)
                            }
                            placeholder="e.g. Design sprint"
                            className="mt-1 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`item-qty-${row.id}`}
                            className="block text-xs font-medium text-[var(--sf-ink-secondary)]"
                          >
                            Qty
                          </label>
                          <input
                            id={`item-qty-${row.id}`}
                            type="number"
                            min={1}
                            inputMode="numeric"
                            value={row.quantity}
                            onChange={(e) =>
                              updateManualItem(row.id, "quantity", e.target.value)
                            }
                            className="tabular-nums mt-1 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`item-unit-${row.id}`}
                            className="block text-xs font-medium text-[var(--sf-ink-secondary)]"
                          >
                            Unit
                          </label>
                          <input
                            id={`item-unit-${row.id}`}
                            type="text"
                            value={row.unit}
                            onChange={(e) =>
                              updateManualItem(row.id, "unit", e.target.value)
                            }
                            placeholder="unit"
                            className="mt-1 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                          />
                        </div>
                        <div className="sm:col-span-3 flex gap-2 items-end">
                          <div className="flex-1 min-w-0">
                            <label
                              htmlFor={`item-price-${row.id}`}
                              className="block text-xs font-medium text-[var(--sf-ink-secondary)]"
                            >
                              Unit Price (IDR)
                            </label>
                            <input
                              id={`item-price-${row.id}`}
                              type="number"
                              min={0}
                              inputMode="numeric"
                              value={row.unitPrice}
                              onChange={(e) =>
                                updateManualItem(
                                  row.id,
                                  "unitPrice",
                                  e.target.value
                                )
                              }
                              placeholder="0"
                              className="tabular-nums mt-1 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                            />
                          </div>
                          {manualItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeManualItemRow(row.id)}
                              aria-label={`Remove line item ${index + 1}`}
                              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--sf-radius)] border border-[var(--sf-danger)] text-[var(--sf-danger)] hover:bg-[var(--sf-danger-soft)]"
                            >
                              <CloseIcon className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="manual-discount"
                        className="block text-sm font-medium text-[var(--sf-ink)]"
                      >
                        Discount (IDR)
                      </label>
                      <input
                        id="manual-discount"
                        type="number"
                        min={0}
                        inputMode="numeric"
                        value={manualDiscount}
                        onChange={(e) => setManualDiscount(e.target.value)}
                        className="tabular-nums mt-1.5 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="manual-tax-rate"
                        className="block text-sm font-medium text-[var(--sf-ink)]"
                      >
                        Tax / PPN (%)
                      </label>
                      <input
                        id="manual-tax-rate"
                        type="number"
                        min={0}
                        max={100}
                        step="0.1"
                        inputMode="decimal"
                        value={manualTaxRate}
                        onChange={(e) => setManualTaxRate(e.target.value)}
                        className="tabular-nums mt-1.5 min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-sm text-[var(--sf-ink)]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="manual-notes"
                      className="block text-sm font-medium text-[var(--sf-ink)]"
                    >
                      Notes (optional)
                    </label>
                    <textarea
                      id="manual-notes"
                      rows={2}
                      value={manualNotes}
                      onChange={(e) => setManualNotes(e.target.value)}
                      placeholder="Payment terms or delivery notes"
                      className="mt-1.5 w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 py-2 text-sm text-[var(--sf-ink)]"
                    />
                  </div>

                  <dl className="space-y-1.5 rounded-[var(--sf-radius)] bg-[var(--sf-surface-subtle)] p-4 text-sm">
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-[var(--sf-ink-secondary)]">Subtotal</dt>
                      <dd className="tabular-nums text-[var(--sf-ink)]">
                        {formatIDR(manualSubtotal)}
                      </dd>
                    </div>
                    {manualDiscountNum > 0 && (
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[var(--sf-ink-secondary)]">Discount</dt>
                        <dd className="tabular-nums text-[var(--sf-success)]">
                          -{formatIDR(manualDiscountNum)}
                        </dd>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-[var(--sf-ink-secondary)]">
                        Tax ({manualTaxRateNum}%)
                      </dt>
                      <dd className="tabular-nums text-[var(--sf-ink)]">
                        {formatIDR(manualTaxNum)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 border-t border-[var(--sf-border)] pt-2 font-semibold">
                      <dt className="text-[var(--sf-navy)]">Total</dt>
                      <dd className="tabular-nums text-[var(--sf-navy)]">
                        {formatIDR(manualTotal)}
                      </dd>
                    </div>
                  </dl>

                  {manualSubmitError && (
                    <p
                      role="alert"
                      className="rounded-[var(--sf-radius)] bg-[var(--sf-danger-soft)] px-4 py-3 text-sm text-[var(--sf-danger)]"
                    >
                      {manualSubmitError}
                    </p>
                  )}
                </form>
              )}
            </div>

            {!manualLoading && !manualLoadError && clientOptions.length > 0 && (
              <div className="flex justify-end gap-2 border-t border-[var(--sf-border)] px-5 py-4">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="min-h-[44px] rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-4 text-sm font-medium text-[var(--sf-ink)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="manual-invoice-form"
                  disabled={manualSubmitting}
                  className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-5 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] disabled:opacity-60"
                >
                  {manualSubmitting ? "Creating..." : "Create Invoice"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {pdfPreviewInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sf-scrim)] p-4"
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
              className="w-full flex-1 bg-[var(--sf-surface-subtle)]"
            />
          </div>
        </div>
      )}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sf-scrim)] p-4"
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
