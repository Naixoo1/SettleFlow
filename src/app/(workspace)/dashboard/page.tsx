"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatDate, formatIDR } from "@/lib/brand";
import { useWorkspace } from "@/components/WorkspaceContext";

interface DashboardData {
  kpis: {
    totalContractValue: number;
    collectedAmount: number;
    outstandingAmount: number;
    overdueAmount: number;
    overdueCount: number;
    pendingApprovalsCount: number;
    clientCount: number;
    projectCount: number;
    invoiceCount: number;
  };
  statusCounts: Record<string, number>;
  statusAmounts?: Record<string, number>;
  recentPayments?: Array<{
    id: string;
    transactionDate: string;
    senderName: string;
    amount: number;
    discrepancyAmount: number;
    matchedInvoiceNumber: string;
    notes: string;
  }>;
  pendingGates: Array<{
    id: string;
    gateType: string;
    title: string;
    description: string;
    severity: string;
    createdAt: string;
  }>;
  recentInvoices: Array<{
    id: string;
    invoiceNumber: string;
    clientName: string;
    projectTitle: string;
    totalAmount: number;
    paidAmount: number;
    balanceDue: number;
    dueDate: string;
    effectiveStatus: string;
  }>;
  integrations: {
    dbDriver: string;
    aiLabel: string;
    paymentLabel: string;
    emailLabel: string;
    profileConfigured: boolean;
  };
}

export default function DashboardPage() {
  const { refreshKey, openApprovalsQueue, openCopilotWithPrompt } = useWorkspace();
  const reqSeqRef = useRef(0);
  const loadedOnceRef = useRef(false);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    if (!loadedOnceRef.current) setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || "Failed to load overview metrics.");
      }
      const body = (await res.json()) as DashboardData;
      if (seq !== reqSeqRef.current) return;
      setData(body);
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : "Unable to load dashboard.");
      }
    } finally {
      if (seq === reqSeqRef.current) {
        loadedOnceRef.current = true;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [refreshKey, loadDashboard]);

  if (loading && !data) {
    return (
      <div role="status" className="space-y-4">
        <span className="sr-only">Loading workspace overview...</span>
        <div className="h-8 w-56 animate-pulse rounded bg-[var(--sf-surface-subtle)]" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div
        role="alert"
        className="rounded-[var(--sf-radius)] border border-[var(--sf-danger-border)] bg-[var(--sf-danger-soft)] p-6 text-sm text-[var(--sf-danger)]"
      >
        <p className="font-semibold">Unable to load workspace overview</p>
        <p className="mt-1">{error}</p>
        <button
          type="button"
          onClick={loadDashboard}
          className="mt-4 min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] bg-[var(--sf-danger)] px-4 text-xs font-semibold text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const totalBilledOrCollected =
    data.kpis.collectedAmount + data.kpis.outstandingAmount;
  const collectedPct =
    totalBilledOrCollected > 0
      ? Math.round((data.kpis.collectedAmount / totalBilledOrCollected) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--sf-navy)] sm:text-3xl">
            Workspace Overview
          </h1>
          <p className="mt-1 text-sm text-[var(--sf-ink-secondary)]">
            Contract value, collected cash, overdue balance, and pending agent approvals
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/projects"
            className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-4 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)]"
          >
            Upload Contract or RAB
          </Link>
          <Link
            href="/reconciliation"
            className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-4 text-sm font-medium text-[var(--sf-ink)] transition-colors hover:bg-[var(--sf-surface-subtle)]"
          >
            Import Bank CSV
          </Link>
        </div>
      </div>

      {!data.integrations.profileConfigured && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--sf-radius)] border border-[var(--sf-warning-border)] bg-[var(--sf-warning-soft)] p-4">
          <div className="text-sm text-[var(--sf-warning)]">
            <p className="font-semibold">Business profile is not configured yet</p>
            <p className="mt-0.5 text-xs">
              Add your business name, bank account, and invoice numbering format
              in Settings so generated PDF invoices carry your settlement details.
            </p>
          </div>
          <Link
            href="/settings"
            className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-surface)] px-4 text-xs font-semibold text-[var(--sf-ink)] border border-[var(--sf-border-strong)] hover:bg-[var(--sf-surface-subtle)]"
          >
            Configure Profile
          </Link>
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] border-l-4 border-l-[var(--sf-blue)] bg-[var(--sf-surface)] p-4">
          <p className="text-xs font-medium text-[var(--sf-ink-secondary)]">
            Total Contract Value
          </p>
          <p className="tabular-nums mt-2 text-2xl font-semibold text-[var(--sf-ink)]">
            {formatIDR(data.kpis.totalContractValue)}
          </p>
          <p className="mt-1 text-xs text-[var(--sf-ink-muted)]">
            {data.kpis.projectCount} project(s) across {data.kpis.clientCount} client(s)
          </p>
        </div>

        <div className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] border-l-4 border-l-[var(--sf-success-mark)] bg-[var(--sf-surface)] p-4">
          <p className="text-xs font-medium text-[var(--sf-ink-secondary)]">
            Collected Cash
          </p>
          <p className="tabular-nums mt-2 text-2xl font-semibold text-[var(--sf-success)]">
            {formatIDR(data.kpis.collectedAmount)}
          </p>
          <p className="mt-1 text-xs text-[var(--sf-ink-muted)]">
            {collectedPct}% of issued invoice volume
          </p>
        </div>

        <div className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] border-l-4 border-l-[var(--sf-navy)] bg-[var(--sf-surface)] p-4">
          <p className="text-xs font-medium text-[var(--sf-ink-secondary)]">
            Outstanding Receivables
          </p>
          <p className="tabular-nums mt-2 text-2xl font-semibold text-[var(--sf-ink)]">
            {formatIDR(data.kpis.outstandingAmount)}
          </p>
          <p className="mt-1 text-xs text-[var(--sf-ink-muted)]">
            {data.kpis.invoiceCount} total invoice(s)
          </p>
        </div>

        <div className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] border-l-4 border-l-[var(--sf-danger-mark)] bg-[var(--sf-surface)] p-4">
          <p className="text-xs font-medium text-[var(--sf-ink-secondary)]">
            Overdue Balance
          </p>
          <p
            className={`tabular-nums mt-2 text-2xl font-semibold ${
              data.kpis.overdueAmount > 0
                ? "text-[var(--sf-danger)]"
                : "text-[var(--sf-ink)]"
            }`}
          >
            {formatIDR(data.kpis.overdueAmount)}
          </p>
          <p className="mt-1 text-xs text-[var(--sf-ink-muted)]">
            {data.kpis.overdueCount} overdue invoice(s)
          </p>
        </div>
      </section>

      <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
            Active invoice cash flow breakdown
          </h2>
          <span className="tabular-nums text-xs text-[var(--sf-ink-secondary)]">
            Collected {collectedPct}% of active invoice volume
          </span>
        </div>
        {totalBilledOrCollected === 0 ? (
          <p className="mt-3 text-xs text-[var(--sf-ink-secondary)]">
            No active invoice cash flow yet. Issue an invoice or reconcile a bank
            mutation to populate this breakdown.
          </p>
        ) : (
          <>
            <div className="mt-3 flex h-3 w-full overflow-hidden rounded bg-[var(--sf-surface-subtle)]">
              {[
                {
                  key: "PAID",
                  amt: data.kpis.collectedAmount,
                  cls: "bg-[var(--sf-success-mark)]",
                },
                {
                  key: "PARTIAL",
                  amt: data.statusAmounts?.PARTIAL || 0,
                  cls: "bg-[var(--sf-orange)]",
                },
                {
                  key: "SENT",
                  amt: data.statusAmounts?.SENT || 0,
                  cls: "bg-[var(--sf-blue)]",
                },
                {
                  key: "OVERDUE",
                  amt: data.statusAmounts?.OVERDUE || 0,
                  cls: "bg-[var(--sf-danger-mark)]",
                },
              ].map((seg) => {
                const pct =
                  totalBilledOrCollected > 0
                    ? (seg.amt / totalBilledOrCollected) * 100
                    : 0;
                if (pct <= 0) return null;
                return (
                  <div
                    key={seg.key}
                    className={seg.cls}
                    style={{ width: `${Math.min(100, pct)}%` }}
                    title={`${seg.key}: ${formatIDR(seg.amt)}`}
                  />
                );
              })}
            </div>
            <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  label: "Collected (Paid)",
                  amt: data.kpis.collectedAmount,
                  count: data.statusCounts.PAID || 0,
                  swatch: "bg-[var(--sf-success-mark)]",
                },
                {
                  label: "Partial Remaining",
                  amt: data.statusAmounts?.PARTIAL || 0,
                  count: data.statusCounts.PARTIAL || 0,
                  swatch: "bg-[var(--sf-orange)]",
                },
                {
                  label: "Open / Sent",
                  amt: data.statusAmounts?.SENT || 0,
                  count: data.statusCounts.SENT || 0,
                  swatch: "bg-[var(--sf-blue)]",
                },
                {
                  label: "Overdue",
                  amt: data.statusAmounts?.OVERDUE || 0,
                  count: data.statusCounts.OVERDUE || 0,
                  swatch: "bg-[var(--sf-danger-mark)]",
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded bg-[var(--sf-bg)] px-3 py-2.5"
                >
                  <div className="flex items-center gap-2 text-xs text-[var(--sf-ink-secondary)]">
                    <span className={`h-2.5 w-2.5 rounded-sm ${item.swatch}`} aria-hidden="true" />
                    <span>{item.label}</span>
                  </div>
                  <p className="tabular-nums mt-1 font-semibold text-[var(--sf-ink)]">
                    {formatIDR(item.amt)}
                  </p>
                  <p className="text-[11px] text-[var(--sf-ink-muted)]">
                    {item.count} invoice(s)
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
              Needs your attention
            </h2>
            <button
              type="button"
              onClick={openApprovalsQueue}
              className="min-h-[44px] text-xs font-semibold text-[var(--sf-accent)] hover:underline"
            >
              Open Queue ({data.kpis.pendingApprovalsCount})
            </button>
          </div>

          {data.pendingGates.length === 0 ? (
            <div className="mt-4 rounded-[var(--sf-radius)] border border-dashed border-[var(--sf-border-strong)] p-5 text-center text-xs text-[var(--sf-ink-secondary)]">
              <p className="font-medium text-[var(--sf-ink)]">
                No pending human approvals
              </p>
              <p className="mt-1">
                Start an agent task in the Copilot panel or upload a contract to
                review extracted data before saving.
              </p>
              <button
                type="button"
                onClick={() =>
                  openCopilotWithPrompt(
                    "Scan open invoices and pending milestones for actions."
                  )
                }
                className="mt-3 min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
              >
                Run Copilot Sweep
              </button>
            </div>
          ) : (
            <ul className="mt-3 space-y-2.5">
              {data.pendingGates.map((gate) => (
                <li
                  key={gate.id}
                  className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[var(--sf-ink)]">
                        {gate.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--sf-ink-secondary)]">
                        {gate.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openApprovalsQueue}
                      className="min-h-[44px] shrink-0 rounded bg-[var(--sf-accent)] px-3 text-xs font-semibold text-white"
                    >
                      Review
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
              Recent Invoices
            </h2>
            <Link
              href="/invoices"
              className="text-xs font-semibold text-[var(--sf-accent)] hover:underline"
            >
              View All
            </Link>
          </div>

          {data.recentInvoices.length === 0 ? (
            <div className="mt-4 rounded-[var(--sf-radius)] border border-dashed border-[var(--sf-border-strong)] p-6 text-center text-xs text-[var(--sf-ink-secondary)]">
              <p className="font-medium text-[var(--sf-ink)]">
                No invoices issued yet
              </p>
              <p className="mt-1">
                Create or extract a project with payment milestones, then ask the
                Copilot to draft your first invoice.
              </p>
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--sf-border)] text-[var(--sf-ink-secondary)]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Invoice</th>
                    <th className="py-2 pr-3 font-medium">Client</th>
                    <th className="py-2 pr-3 font-medium">Due Date</th>
                    <th className="py-2 pr-3 text-right font-medium">Balance</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sf-border)]">
                  {data.recentInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="font-mono-code py-2.5 pr-3 font-medium text-[var(--sf-ink)]">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--sf-ink)]">
                        {inv.clientName}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--sf-ink-secondary)]">
                        {formatDate(inv.dueDate)}
                      </td>
                      <td className="tabular-nums py-2.5 pr-3 text-right font-medium text-[var(--sf-ink)]">
                        {formatIDR(inv.balanceDue)}
                      </td>
                      <td className="py-2.5">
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
            Recent Reconciled Payments
          </h2>
          <Link
            href="/reconciliation"
            className="text-xs font-semibold text-[var(--sf-accent)] hover:underline"
          >
            Open Reconciliation
          </Link>
        </div>
        {!data.recentPayments || data.recentPayments.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--sf-ink-secondary)]">
            No approved payments yet. Reconcile a bank CSV or simulated checkout
            webhook to track incoming settlements here.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--sf-border)] text-[var(--sf-ink-secondary)]">
                <tr>
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Sender</th>
                  <th className="py-2 pr-3 font-medium">Invoice</th>
                  <th className="py-2 pr-3 text-right font-medium">Received</th>
                  <th className="py-2 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sf-border)]">
                {data.recentPayments.map((pay) => (
                  <tr key={pay.id}>
                    <td className="py-2.5 pr-3 text-[var(--sf-ink-secondary)]">
                      {formatDate(pay.transactionDate)}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-[var(--sf-ink)]">
                      {pay.senderName}
                    </td>
                    <td className="font-mono-code py-2.5 pr-3 text-[var(--sf-ink)]">
                      {pay.matchedInvoiceNumber}
                    </td>
                    <td className="tabular-nums py-2.5 pr-3 text-right font-semibold text-[var(--sf-success)]">
                      {formatIDR(pay.amount)}
                    </td>
                    <td className="py-2.5 text-[var(--sf-ink-secondary)]">
                      {pay.discrepancyAmount > 0
                        ? `Overpaid by ${formatIDR(pay.discrepancyAmount)}`
                        : pay.notes || "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
