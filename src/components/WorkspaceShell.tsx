"use client";

import React, { useCallback, useEffect, useState } from "react";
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

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    refreshKey,
    triggerRefresh,
    copilotOpenMobile,
    setCopilotOpenMobile,
    openApprovalsQueue,
  } = useWorkspace();

  const [navOpenMobile, setNavOpenMobile] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [summary, setSummary] = useState<ShellSummary>({
    businessName: null,
    aiLabel: "Local Fallback Parser",
    pendingApprovalsCount: 0,
    overdueCount: 0,
    unmatchedTransactionsCount: 0,
    inboxCount: 0,
  });

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard");
      if (!res.ok) return;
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
  }, [refreshKey, loadSummary]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setNavOpenMobile(false);
        setCopilotOpenMobile(false);
        setClearModalOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setCopilotOpenMobile]);

  async function handleClearAllData() {
    setClearing(true);
    try {
      const res = await fetch("/api/workspace/clear", { method: "POST" });
      if (res.ok) {
        setClearModalOpen(false);
        triggerRefresh();
      }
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

  const NavContent = (
    <div className="flex h-full flex-col bg-[var(--sf-surface)]">
      <div className="flex items-center justify-between border-b border-[var(--sf-border)] px-4 py-3.5">
        <Link href="/" className="text-lg font-semibold tracking-tight text-[var(--sf-ink)]">
          {APP_NAME}
        </Link>
        <button
          type="button"
          onClick={() => setNavOpenMobile(false)}
          aria-label="Close navigation"
          className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[var(--sf-radius)] text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)] lg:hidden"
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
              className={`flex min-h-[44px] items-center justify-between rounded-[var(--sf-radius)] px-3 text-sm font-medium transition-colors ${
                active
                  ? "bg-[var(--sf-accent-soft)] text-[var(--sf-accent)]"
                  : "text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)] hover:text-[var(--sf-ink)]"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {item.badge > 0 && (
                <span
                  className={`tabular-nums rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    item.badgeTone === "danger"
                      ? "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                      : item.badgeTone === "warning"
                        ? "bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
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
        <div className="rounded-[var(--sf-radius)] bg-[var(--sf-bg)] p-3 text-xs">
          <p className="font-medium text-[var(--sf-ink)]">
            {summary.businessName || "Profile Not Configured"}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[var(--sf-ink-secondary)]">
            {summary.aiLabel}
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--sf-bg)] text-[var(--sf-ink)]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-[236px] shrink-0 border-r border-[var(--sf-border)] lg:block">
        <div className="sticky top-0 h-screen">{NavContent}</div>
      </aside>

      {/* Mobile Nav Drawer */}
      {navOpenMobile && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setNavOpenMobile(false)}
          />
          <div className="relative z-10 w-64 max-w-[85vw] border-r border-[var(--sf-border)]">
            {NavContent}
          </div>
        </div>
      )}

      {/* Center Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sf-border)] bg-[var(--sf-surface)] px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setNavOpenMobile(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[var(--sf-radius)] border border-[var(--sf-border)] text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)] lg:hidden"
            >
              <MenuIcon />
            </button>
            {summary.businessName ? (
              <span className="text-sm font-medium text-[var(--sf-ink)]">
                {summary.businessName}
              </span>
            ) : (
              <Link
                href="/settings"
                className="inline-flex min-h-[40px] items-center rounded-[var(--sf-radius)] border border-amber-200 bg-[var(--sf-warning-soft)] px-3 text-xs font-medium text-[var(--sf-warning)] hover:opacity-90"
              >
                Setup Business Profile
              </Link>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openApprovalsQueue}
              className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[var(--sf-radius)] border px-3 text-xs font-semibold ${
                summary.pendingApprovalsCount > 0
                  ? "border-amber-300 bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
                  : "border-[var(--sf-border)] bg-[var(--sf-surface)] text-[var(--sf-ink-secondary)]"
              }`}
            >
              <span>Approvals</span>
              <span className="tabular-nums rounded-full bg-[var(--sf-surface)] px-2 py-0.5 text-[11px] border border-[var(--sf-border)]">
                {summary.pendingApprovalsCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setClearModalOpen(true)}
              className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-xs font-medium text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)] hover:text-[var(--sf-ink)]"
            >
              Clear All Data
            </button>

            <button
              type="button"
              onClick={() => setCopilotOpenMobile(true)}
              className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[var(--sf-radius)] bg-[var(--sf-accent)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--sf-accent-hover)] xl:hidden"
            >
              Open Copilot
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>

      {/* Desktop Right Copilot Sidebar */}
      <aside className="hidden w-[410px] shrink-0 border-l border-[var(--sf-border)] xl:block">
        <div className="sticky top-0 h-screen">
          <CopilotSidebar />
        </div>
      </aside>

      {/* Mobile/Tablet Copilot Drawer */}
      {copilotOpenMobile && (
        <div className="fixed inset-0 z-40 flex justify-end xl:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setCopilotOpenMobile(false)}
          />
          <div className="relative z-10 h-full w-full max-w-md border-l border-[var(--sf-border)] bg-[var(--sf-surface)]">
            <CopilotSidebar onCloseMobile={() => setCopilotOpenMobile(false)} />
          </div>
        </div>
      )}

      {/* Clear All Data Confirmation Modal */}
      {clearModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-modal-title"
        >
          <div className="w-full max-w-md rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6">
            <h2 id="clear-modal-title" className="text-base font-semibold text-[var(--sf-ink)]">
              Clear all workspace records?
            </h2>
            <p className="mt-2 text-sm text-[var(--sf-ink-secondary)]">
              This permanently removes all business profiles, clients, projects,
              invoices, bank transactions, inbox messages, and agent logs from the
              database.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearModalOpen(false)}
                className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-4 text-sm font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={handleClearAllData}
                className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] bg-[var(--sf-danger)] px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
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
