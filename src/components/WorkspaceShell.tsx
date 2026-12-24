"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP_NAME } from "@/lib/brand";
import { CopilotSidebar } from "./CopilotSidebar";
import {
  CloseIcon,
  FolderDocIcon,
  MailIcon,
  MenuIcon,
  OverviewIcon,
  ReceiptIcon,
  ScaleIcon,
  SlidersIcon,
} from "./Icons";
import { useWorkspace } from "./WorkspaceContext";

interface ShellSummary {
  businessName: string | null;
  aiLabel: string;
  pendingApprovalsCount: number;
  overdueCount: number;
  unmatchedTransactionsCount: number;
  inboxCount: number;
}

const PAGE_LABELS: Record<string, string> = {
  "/dashboard": "Overview",
  "/projects": "Intake & Projects",
  "/invoices": "Invoices",
  "/reconciliation": "Reconciliation",
  "/inbox": "Client Inbox",
  "/settings": "Clients & Settings",
};

function getInitials(name: string | null): string {
  if (!name?.trim()) return "WS";
  const parts = name.trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    refreshKey,
    triggerRefresh,
    copilotOpenMobile,
    setCopilotOpenMobile,
    openApprovalsQueue,
  } = useWorkspace();

  const reqSeqRef = useRef(0);
  const [navOpenMobile, setNavOpenMobile] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ShellSummary>({
    businessName: null,
    aiLabel: "Local Fallback Parser",
    pendingApprovalsCount: 0,
    overdueCount: 0,
    unmatchedTransactionsCount: 0,
    inboxCount: 0,
  });

  const loadSummary = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (!res.ok || seq !== reqSeqRef.current) return;
      const data = (await res.json()) as {
        profile?: { businessName: string } | null;
        integrations?: { aiLabel: string };
        kpis?: {
          pendingApprovalsCount: number;
          overdueCount: number;
          unmatchedTransactionsCount: number;
          inboxCount: number;
        };
      };
      if (seq !== reqSeqRef.current) return;
      setSummary({
        businessName: data.profile?.businessName || null,
        aiLabel: data.integrations?.aiLabel || "Local Fallback Parser",
        pendingApprovalsCount: data.kpis?.pendingApprovalsCount || 0,
        overdueCount: data.kpis?.overdueCount || 0,
        unmatchedTransactionsCount: data.kpis?.unmatchedTransactionsCount || 0,
        inboxCount: data.kpis?.inboxCount || 0,
      });
    } catch {
      // Non-blocking header summary
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [refreshKey, pathname, loadSummary]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setNavOpenMobile(false);
        setCopilotOpenMobile(false);
        setClearModalOpen(false);
        setClearError(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setCopilotOpenMobile]);

  async function handleClearAllData() {
    setClearing(true);
    setClearError(null);
    try {
      const res = await fetch("/api/workspace/clear", { method: "POST" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setClearError(data.error || "Failed to clear workspace data.");
        return;
      }
      setClearModalOpen(false);
      triggerRefresh();
    } catch (err) {
      setClearError(
        err instanceof Error ? err.message : "Failed to clear workspace data."
      );
    } finally {
      setClearing(false);
    }
  }

  const navItems = [
    { href: "/dashboard", label: "Overview", icon: OverviewIcon, badge: 0 },
    { href: "/projects", label: "Intake & Projects", icon: FolderDocIcon, badge: 0 },
    {
      href: "/invoices",
      label: "Invoices",
      icon: ReceiptIcon,
      badge: summary.overdueCount,
      badgeTone: "danger",
    },
    {
      href: "/reconciliation",
      label: "Reconciliation",
      icon: ScaleIcon,
      badge: summary.unmatchedTransactionsCount,
      badgeTone: "warning",
    },
    {
      href: "/inbox",
      label: "Client Inbox",
      icon: MailIcon,
      badge: summary.inboxCount,
      badgeTone: "neutral",
    },
    { href: "/settings", label: "Clients & Settings", icon: SlidersIcon, badge: 0 },
  ];

  const currentSection =
    PAGE_LABELS[
      Object.keys(PAGE_LABELS).find(
        (key) => pathname === key || pathname.startsWith(`${key}/`)
      ) || ""
    ] || "Overview";

  const NavContent = (
    <div className="flex h-full flex-col bg-[var(--sf-surface)] text-[var(--sf-ink)]">
      <div className="flex items-center justify-between border-b border-[var(--sf-border)] px-4 py-4">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-md border-b-2 border-[var(--sf-orange)] bg-[var(--sf-navy)] text-xs font-bold text-[var(--sf-bg)]">
            SF
          </span>
          <span className="font-display text-xl font-semibold tracking-tight text-[var(--sf-navy)]">
            {APP_NAME}
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setNavOpenMobile(false)}
          aria-label="Close navigation"
          className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--sf-radius)] text-[var(--sf-ink-secondary)] transition-colors hover:bg-[var(--sf-surface-subtle)] hover:text-[var(--sf-navy)] lg:hidden"
        >
          <CloseIcon />
        </button>
      </div>

      <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
        {navItems.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setNavOpenMobile(false)}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[44px] items-center justify-between rounded-[var(--sf-radius)] border-l-2 px-3 text-sm font-medium transition-colors ${
                active
                  ? "border-[var(--sf-orange-ink)] bg-[var(--sf-orange-soft)] text-[var(--sf-navy)]"
                  : "border-transparent text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)] hover:text-[var(--sf-navy)]"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-[var(--sf-orange-ink)]" : "text-[var(--sf-ink-muted)]"
                  }`}
                />
                <span>{item.label}</span>
              </span>
              {item.badge > 0 && (
                <span
                  className={`tabular-nums rounded px-2 py-0.5 text-[11px] font-semibold ${
                    item.badgeTone === "danger"
                      ? "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                      : item.badgeTone === "warning"
                        ? active
                          ? "bg-[var(--sf-surface)] text-[var(--sf-orange-ink)]"
                          : "bg-[var(--sf-orange-soft)] text-[var(--sf-orange-ink)]"
                        : active
                          ? "bg-[var(--sf-surface)] text-[var(--sf-ink-secondary)]"
                          : "bg-[var(--sf-surface-subtle)] text-[var(--sf-ink-secondary)]"
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-[var(--sf-border)] p-3">
        <Link
          href="/settings"
          className="flex items-center gap-2.5 rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] p-3 text-xs transition-colors hover:bg-[var(--sf-surface-subtle)]"
        >
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--sf-blue)] text-[11px] font-semibold text-white">
            {getInitials(summary.businessName)}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold text-[var(--sf-ink)]">
              {summary.businessName || "Setup Workspace Profile"}
            </span>
            <span className="mt-0.5 block truncate text-[11px] text-[var(--sf-ink-muted)]">
              {summary.aiLabel}
            </span>
          </span>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--sf-bg)] text-[var(--sf-ink)]">
      <aside className="hidden w-[240px] shrink-0 border-r border-[var(--sf-border)] bg-[var(--sf-surface)] lg:block">
        <div className="sticky top-0 h-screen">{NavContent}</div>
      </aside>

      {navOpenMobile && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[var(--sf-scrim)]"
            onClick={() => setNavOpenMobile(false)}
          />
          <div className="relative z-10 w-64 max-w-[85vw] border-r border-[var(--sf-border)] bg-[var(--sf-surface)]">
            {NavContent}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sf-border)] bg-[var(--sf-surface)] px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setNavOpenMobile(true)}
              aria-label="Open navigation menu"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] transition-colors hover:bg-[var(--sf-surface-subtle)] lg:hidden"
            >
              <MenuIcon className="h-4 w-4" />
              <span>Menu</span>
            </button>
            <p className="truncate text-xs text-[var(--sf-ink-muted)]">
              <span>Workspace</span>
              <span className="mx-1.5" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-[var(--sf-ink)]">{currentSection}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openApprovalsQueue}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--sf-radius)] border px-3 text-xs font-semibold transition-colors ${
                summary.pendingApprovalsCount > 0
                  ? "border-[var(--sf-orange-ink)] bg-[var(--sf-orange-soft)] text-[var(--sf-orange-ink)]"
                  : "border-[var(--sf-border-strong)] bg-[var(--sf-surface)] text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)]"
              }`}
            >
              <span>Approvals</span>
              <span className="tabular-nums rounded bg-[var(--sf-surface)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--sf-ink)]">
                {summary.pendingApprovalsCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setClearError(null);
                setClearModalOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-xs font-medium text-[var(--sf-ink-secondary)] transition-colors hover:bg-[var(--sf-surface-subtle)] hover:text-[var(--sf-ink)]"
            >
              Clear All Data
            </button>

            <button
              type="button"
              onClick={() => setCopilotOpenMobile(true)}
              className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-3.5 text-xs font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] xl:hidden"
            >
              Open Copilot
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">{children}</main>
      </div>

      <aside className="hidden w-[400px] shrink-0 border-l border-[var(--sf-border)] bg-[var(--sf-surface)] xl:block">
        <div className="sticky top-0 h-screen">
          <CopilotSidebar />
        </div>
      </aside>

      {copilotOpenMobile && (
        <div className="fixed inset-0 z-40 flex justify-end xl:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[var(--sf-scrim)]"
            onClick={() => setCopilotOpenMobile(false)}
          />
          <div className="relative z-10 h-full w-full max-w-md border-l border-[var(--sf-border)] bg-[var(--sf-surface)]">
            <CopilotSidebar onCloseMobile={() => setCopilotOpenMobile(false)} />
          </div>
        </div>
      )}

      {clearModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sf-scrim)] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-modal-title"
        >
          <div className="w-full max-w-md rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6 shadow-lg">
            <h2
              id="clear-modal-title"
              className="font-display text-lg font-semibold text-[var(--sf-ink)]"
            >
              Clear all workspace records?
            </h2>
            <p className="mt-2 text-sm text-[var(--sf-ink-secondary)]">
              This permanently removes all business profiles, clients, projects,
              invoices, bank transactions, inbox messages, and agent logs from the
              database.
            </p>
            {clearError && (
              <p
                role="alert"
                className="mt-3 rounded-[var(--sf-radius)] bg-[var(--sf-danger-soft)] px-3 py-2 text-xs text-[var(--sf-danger)]"
              >
                {clearError}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setClearError(null);
                  setClearModalOpen(false);
                }}
                className="min-h-[44px] rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-4 text-sm font-medium text-[var(--sf-ink)] transition-colors hover:bg-[var(--sf-surface-subtle)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={handleClearAllData}
                className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-danger)] px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {clearing ? "Clearing..." : "Confirm Clear All"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
