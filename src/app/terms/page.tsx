import type { Metadata } from "next";
import Link from "next/link";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = { title: "Terms of Use | SettleFlow" };

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[var(--sf-bg)] px-4 py-12 sm:px-8">
      <article className="mx-auto max-w-2xl space-y-5 rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6 text-sm leading-relaxed text-[var(--sf-ink-secondary)] sm:p-10">
        <div>
          <p className="text-xs font-semibold text-[var(--sf-accent)]">
            {APP_NAME}
          </p>
          <h1 className="font-display mt-1 text-2xl font-semibold text-[var(--sf-navy)]">
            Terms of Use
          </h1>
          <p className="mt-1 text-xs text-[var(--sf-ink-muted)]">
            Last updated: December 24, 2026
          </p>
        </div>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-[var(--sf-ink)]">
            Software Purpose &amp; Review Responsibility
          </h2>
          <p>
            {APP_NAME} assists with contract extraction, invoice drafting,
            payment reconciliation, and billing reminders. AI-extracted drafts
            must always be verified at the Approval Gate before saving projects,
            issuing invoices, marking payments paid, or sending external
            messages.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-[var(--sf-ink)]">
            Demo &amp; Competition Scope
          </h2>
          <p>
            This build is provided as-is for evaluation and prototyping under
            the MIT License. Do not rely on a shared no-login demo deployment
            for live accounting, tax filing, or production customer billing
            without enabling authentication, backups, and verified payment
            gateway credentials.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-[var(--sf-ink)]">
            Acceptable Use
          </h2>
          <p>
            You agree not to submit unlawful content, attempt to bypass payment
            webhook checks, or overload AI and API endpoints.
          </p>
        </section>

        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-4 text-xs font-semibold text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
          >
            Back Home
          </Link>
        </div>
      </article>
    </main>
  );
}
