"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { APP_NAME } from "@/lib/brand";
import { CheckCircleIcon } from "@/components/Icons";

interface RuntimeStatus {
  dbDriver: string;
  aiLabel: string;
  paymentLabel: string;
  emailLabel: string;
}

export default function EntryPage() {
  const router = useRouter();
  const [entering, setEntering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<RuntimeStatus | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1") {
      router.replace("/dashboard");
      return;
    }

    fetch("/api/dashboard", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.integrations) {
          setStatus(data.integrations);
        }
      })
      .catch(() => {
        // Entry page still functions cleanly if status probe fails
      });
  }, [router]);

  async function handleEnterWorkspace() {
    setEntering(true);
    setError(null);
    try {
      const res = await fetch("/api/workspace/access", { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Unable to initialize workspace session.");
      }
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to enter workspace.");
      setEntering(false);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--sf-bg)] px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <header className="mb-10 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--sf-border)] pb-5">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-[var(--sf-navy)] text-xs font-bold text-[var(--sf-bg)] border-b-2 border-[var(--sf-orange)]">
              SF
            </span>
            <div>
              <p className="font-display text-xl font-semibold tracking-tight text-[var(--sf-navy)]">
                {APP_NAME}
              </p>
              <p className="text-xs text-[var(--sf-ink-muted)]">
                Tech League 2026 | Software Development
              </p>
            </div>
          </div>
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-4 text-sm font-medium text-[var(--sf-ink)] transition-colors hover:bg-[var(--sf-surface-subtle)]"
          >
            Open Dashboard
          </Link>
        </header>

        <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6 sm:p-10">
          <h1 className="font-display max-w-2xl text-3xl font-semibold leading-tight tracking-tight text-[var(--sf-navy)] sm:text-4xl">
            Quote-to-cash billing copilot for service SMEs
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-[var(--sf-ink-secondary)]">
            Extract contracts and RAB budgets, catch math or installment errors
            before saving, issue PDF invoices with payment links, reconcile bank
            mutations, and approve follow-ups under human control.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-6 rounded-[var(--sf-radius)] border border-[var(--sf-danger-border)] bg-[var(--sf-danger-soft)] px-4 py-3 text-sm text-[var(--sf-danger)]"
            >
              {error}
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleEnterWorkspace}
              disabled={entering}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-6 py-2.5 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] disabled:opacity-60"
            >
              {entering ? "Opening Workspace..." : "1-Click Enter Workspace"}
            </button>
            <Link
              href="/settings"
              className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-5 py-2.5 text-sm font-medium text-[var(--sf-ink)] transition-colors hover:bg-[var(--sf-surface-subtle)]"
            >
              Configure Business Profile
            </Link>
          </div>

          <div className="mt-10 grid gap-8 border-t border-[var(--sf-border)] pt-8 sm:grid-cols-2">
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-[var(--sf-navy)]">
                Implemented workflow
              </h2>
              <ul className="space-y-2.5 text-sm text-[var(--sf-ink)]">
                <li className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sf-success)]" />
                  <span>
                    Multimodal contract, proposal, and RAB extraction with deterministic math and 100% installment validation
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sf-success)]" />
                  <span>
                    Automated A4 PDF invoice generation and sandbox payment link creation
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sf-success)]" />
                  <span>
                    CSV and webhook payment reconciliation flagging exact, partial, and overpayment discrepancies
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sf-success)]" />
                  <span>
                    Transparent Agent Trace Panel and mandatory Human-in-the-Loop Approval Gates
                  </span>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-[var(--sf-navy)]">
                Active runtime configuration
              </h2>
              <dl className="divide-y divide-[var(--sf-border)] rounded-[var(--sf-radius)] bg-[var(--sf-surface-subtle)] text-sm">
                <div className="flex items-center justify-between px-4 py-2.5">
                  <dt className="text-[var(--sf-ink-secondary)]">Database</dt>
                  <dd className="font-mono-code text-xs font-medium text-[var(--sf-ink)]">
                    {status ? (status.dbDriver === "postgres" ? "PostgreSQL" : "Local PGlite") : "Checking..."}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <dt className="text-[var(--sf-ink-secondary)]">Agent Engine</dt>
                  <dd className="font-mono-code text-xs font-medium text-[var(--sf-ink)]">
                    {status ? status.aiLabel : "Checking..."}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <dt className="text-[var(--sf-ink-secondary)]">Payment Gateway</dt>
                  <dd className="font-mono-code text-xs font-medium text-[var(--sf-ink)]">
                    {status ? status.paymentLabel : "Checking..."}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <dt className="text-[var(--sf-ink-secondary)]">Email Delivery</dt>
                  <dd className="font-mono-code text-xs font-medium text-[var(--sf-ink)]">
                    {status ? status.emailLabel : "Checking..."}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[var(--sf-ink-secondary)]">
          <span>{APP_NAME} | MIT License</span>
          <div className="flex gap-4">
            <Link href="/privacy" className="hover:text-[var(--sf-ink)] hover:underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-[var(--sf-ink)] hover:underline">
              Terms of Use
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
