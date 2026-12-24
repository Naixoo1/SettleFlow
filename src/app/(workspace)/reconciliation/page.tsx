"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { formatDate, formatIDR } from "@/lib/brand";
import { useWorkspace } from "@/components/WorkspaceContext";

interface TransactionRow {
  id: string;
  externalRef: string;
  transactionDate: string;
  senderName: string;
  description: string;
  amount: number;
  source: string;
  matchedInvoiceNumber: string | null;
  reconciliationStatus: string;
  discrepancyAmount: number;
  notes: string;
}

const FILTER_TABS = [
  "ALL",
  "UNMATCHED",
  "MATCHED",
  "DISCREPANCY",
  "APPROVED",
  "IGNORED",
];

export default function ReconciliationPage() {
  const {
    refreshKey,
    triggerRefresh,
    setActiveRunId,
    setCopilotTab,
    setCopilotOpenMobile,
    openCopilotWithPrompt,
  } = useWorkspace();

  const reqSeqRef = useRef(0);
  const loadedOnceRef = useRef(false);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvText, setCsvText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadTransactions = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    if (!loadedOnceRef.current) setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/transactions", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load bank transactions.");
      const data = (await res.json()) as { transactions: TransactionRow[] };
      if (seq !== reqSeqRef.current) return;
      setTransactions(data.transactions || []);
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(
          err instanceof Error ? err.message : "Failed to load transactions."
        );
      }
    } finally {
      if (seq === reqSeqRef.current) {
        loadedOnceRef.current = true;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadTransactions();
  }, [refreshKey, loadTransactions]);

  async function handleCsvUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!csvFile && !csvText.trim()) {
      setUploadError("Select a CSV file or paste CSV rows first.");
      return;
    }

    setUploading(true);
    setUploadError(null);
    setUploadNotice(null);
    try {
      const formData = new FormData();
      if (csvFile) formData.append("file", csvFile);
      if (csvText.trim()) formData.append("csvText", csvText.trim());
      formData.append("reconcile", "true");

      const res = await fetch("/api/transactions/upload-csv", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as {
        error?: string;
        runResult?: {
          run?: { id: string; summary?: string };
          steps?: Array<{
            toolName?: string | null;
            stepType?: string;
            outputJson?: {
              skippedDuplicates?: number;
              warnings?: string[];
              message?: string;
            } | null;
          }>;
        };
      };
      if (!res.ok) {
        throw new Error(data.error || "CSV reconciliation failed.");
      }

      const recStep = data.runResult?.steps?.find(
        (s) => s.toolName === "reconcile_bank_transactions" && s.stepType === "TOOL_RESULT"
      );
      const out = recStep?.outputJson;
      const notes: string[] = [];
      if (out?.message) notes.push(out.message);
      if (typeof out?.skippedDuplicates === "number" && out.skippedDuplicates > 0) {
        notes.push(`Skipped ${out.skippedDuplicates} duplicate row(s).`);
      }
      if (Array.isArray(out?.warnings) && out.warnings.length > 0) {
        notes.push(`${out.warnings.length} row(s) skipped (debit/non-positive).`);
      }
      if (notes.length > 0) {
        setUploadNotice(notes.join(" "));
      }

      if (data.runResult?.run?.id) {
        setActiveRunId(data.runResult.run.id);
      }
      setCsvFile(null);
      setCsvText("");
      setStatusFilter("ALL");
      setSearch("");
      setCopilotTab("approvals");
      setCopilotOpenMobile(true);
      triggerRefresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleRowAction(id: string, action: "IGNORE" | "RESTORE") {
    setUpdatingId(id);
    setUploadError(null);
    try {
      const res = await fetch(`/api/transactions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not update transaction.");
      triggerRefresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setUpdatingId(null);
    }
  }

  const filtered = transactions.filter((tx) => {
    if (statusFilter === "UNMATCHED" && tx.reconciliationStatus !== "UNMATCHED") return false;
    if (statusFilter === "MATCHED" && tx.reconciliationStatus !== "EXACT_MATCH") return false;
    if (
      statusFilter === "DISCREPANCY" &&
      tx.reconciliationStatus !== "PARTIAL_MATCH" &&
      tx.reconciliationStatus !== "OVERPAYMENT"
    ) {
      return false;
    }
    if (statusFilter === "APPROVED" && tx.reconciliationStatus !== "APPROVED") return false;
    if (statusFilter === "IGNORED" && tx.reconciliationStatus !== "IGNORED") return false;

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hit =
        tx.senderName.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        tx.externalRef.toLowerCase().includes(q) ||
        (tx.matchedInvoiceNumber || "").toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--sf-navy)] sm:text-3xl">
            Payment Reconciliation
          </h1>
          <p className="mt-1 text-sm text-[var(--sf-ink-secondary)]">
            Upload bank mutation CSVs (comma or semicolon) or review payment
            gateway webhooks for exact, partial, or overpayment matching
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/templates/bank-csv"
            download
            className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-4 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
          >
            Download Blank CSV Template
          </a>
          <button
            type="button"
            onClick={() =>
              openCopilotWithPrompt(
                "Reconcile unmatched bank transactions against open invoices."
              )
            }
            className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-4 text-xs font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)]"
          >
            Run Agent Reconciliation
          </button>
        </div>
      </div>

      <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5">
        <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
          Import Bank Mutation CSV
        </h2>
        <form onSubmit={handleCsvUpload} className="mt-3 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="csv-file"
                className="block text-xs font-medium text-[var(--sf-ink-secondary)]"
              >
                CSV File (date, sender_name, description, amount, reference, optional type)
              </label>
              <input
                id="csv-file"
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                className="mt-1.5 block w-full cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-bg)] p-2.5 text-xs text-[var(--sf-ink)]"
              />
            </div>

            <div>
              <label
                htmlFor="csv-text"
                className="block text-xs font-medium text-[var(--sf-ink-secondary)]"
              >
                Or Paste CSV Text (debit/DB rows auto-skipped)
              </label>
              <textarea
                id="csv-text"
                rows={3}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="date,sender_name,description,amount,reference"
                className="font-mono-code mt-1.5 w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] p-2.5 text-xs text-[var(--sf-ink)]"
              />
            </div>
          </div>

          {uploadNotice && (
            <p className="rounded border border-[var(--sf-warning-border)] bg-[var(--sf-warning-soft)] px-3 py-2 text-xs text-[var(--sf-warning)]">
              {uploadNotice}
            </p>
          )}

          {uploadError && (
            <p
              role="alert"
              className="rounded bg-[var(--sf-danger-soft)] px-3 py-2 text-xs text-[var(--sf-danger)]"
            >
              {uploadError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={uploading}
              className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] bg-[var(--sf-accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--sf-accent-hover)] disabled:opacity-60"
            >
              {uploading ? "Matching Transactions..." : "Upload & Reconcile"}
            </button>
          </div>
        </form>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTER_TABS.map((tab) => (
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
          placeholder="Search sender, ref, description, or invoice..."
          aria-label="Search bank transactions"
          className="min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-xs text-[var(--sf-ink)] sm:w-72"
        />
      </div>

      {loading ? (
        <div
          role="status"
          className="h-44 animate-pulse rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]"
        >
          <span className="sr-only">Loading bank transactions...</span>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-[var(--sf-radius)] border border-[var(--sf-danger-border)] bg-[var(--sf-danger-soft)] p-5 text-sm text-[var(--sf-danger)]"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={loadTransactions}
            className="mt-3 min-h-[44px] cursor-pointer rounded bg-[var(--sf-danger)] px-4 text-xs font-semibold text-white"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[var(--sf-radius)] border border-dashed border-[var(--sf-border-strong)] bg-[var(--sf-surface)] p-8 text-center">
          <p className="text-sm font-medium text-[var(--sf-ink)]">
            {transactions.length === 0
              ? "No bank mutations recorded yet"
              : "No matching transactions"}
          </p>
          <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
            {transactions.length === 0
              ? "Upload a bank statement CSV above or simulate an online payment from an invoice checkout link."
              : "Adjust your filter tab or search query."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--sf-border)] bg-[var(--sf-bg)] text-[var(--sf-ink-secondary)]">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Sender &amp; Description</th>
                <th className="px-4 py-3 font-medium">Source</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Matched Invoice</th>
                <th className="px-4 py-3 text-right font-medium">Discrepancy</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--sf-border)]">
              {filtered.map((tx) => (
                <tr key={tx.id}>
                  <td className="px-4 py-3 text-[var(--sf-ink-secondary)]">
                    {formatDate(tx.transactionDate)}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-[var(--sf-ink)]">
                      {tx.senderName}
                    </p>
                    <p className="text-[11px] text-[var(--sf-ink-secondary)]">
                      {tx.description}
                    </p>
                    {tx.notes && (
                      <p className="mt-0.5 text-[11px] text-[var(--sf-ink-muted)]">
                        {tx.notes}
                      </p>
                    )}
                  </td>
                  <td className="font-mono-code px-4 py-3 text-[11px] text-[var(--sf-ink-secondary)]">
                    {tx.source}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right font-semibold text-[var(--sf-ink)]">
                    {formatIDR(tx.amount)}
                  </td>
                  <td className="font-mono-code px-4 py-3 text-[var(--sf-ink)]">
                    {tx.matchedInvoiceNumber || "-"}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right text-[var(--sf-ink-secondary)]">
                    {tx.discrepancyAmount === 0
                      ? "-"
                      : tx.discrepancyAmount > 0
                        ? `+${formatIDR(tx.discrepancyAmount)}`
                        : formatIDR(tx.discrepancyAmount)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${
                        tx.reconciliationStatus === "APPROVED" ||
                        tx.reconciliationStatus === "EXACT_MATCH"
                          ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                          : tx.reconciliationStatus === "PARTIAL_MATCH" ||
                              tx.reconciliationStatus === "OVERPAYMENT"
                            ? "bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
                            : "bg-[var(--sf-surface-subtle)] text-[var(--sf-ink-secondary)]"
                      }`}
                    >
                      {tx.reconciliationStatus.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {tx.reconciliationStatus === "IGNORED" ? (
                      <button
                        type="button"
                        disabled={updatingId === tx.id}
                        onClick={() => handleRowAction(tx.id, "RESTORE")}
                        className="min-h-[44px] rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
                      >
                        Restore
                      </button>
                    ) : tx.reconciliationStatus !== "APPROVED" ? (
                      <button
                        type="button"
                        disabled={updatingId === tx.id}
                        onClick={() => handleRowAction(tx.id, "IGNORE")}
                        className="min-h-[44px] rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink-secondary)] hover:text-[var(--sf-danger)]"
                      >
                        Ignore
                      </button>
                    ) : (
                      <span className="text-[11px] text-[var(--sf-ink-muted)]">Locked</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
