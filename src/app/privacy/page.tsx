import type { Metadata } from "next";
import Link from "next/link";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = { title: "Privacy Policy | SettleFlow" };

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[var(--sf-bg)] px-4 py-12 sm:px-8">
      <article className="mx-auto max-w-2xl space-y-5 rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6 text-sm leading-relaxed text-[var(--sf-ink-secondary)] sm:p-10">
        <div>
          <p className="text-xs font-semibold text-[var(--sf-accent)]">
            {APP_NAME}
          </p>
          <h1 className="font-display mt-1 text-2xl font-semibold text-[var(--sf-navy)]">
            Privacy Policy
          </h1>
          <p className="mt-1 text-xs text-[var(--sf-ink-muted)]">
            Last updated: December 24, 2026
          </p>
        </div>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-[var(--sf-ink)]">
            Data You Provide
          </h2>
          <p>
            {APP_NAME} stores the business profile, client contacts, projects,
            invoices, bank CSV rows, and approval audit logs you submit inside
            your configured database (PostgreSQL or local embedded PGlite). Do
            not upload real personal or confidential documents into a public
            demo instance without consent.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-[var(--sf-ink)]">
            Third-Party Processors
          </h2>
          <p>
            When configured, uploaded documents and billing prompts are sent to
            the Google Gemini API for structured extraction and follow-up
            drafting, payment links use Midtrans or Xendit Sandbox APIs, and
            outbound reminders use Resend. When those API keys are unset,
            processing falls back to local deterministic handlers and the
            in-app inbox.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-[var(--sf-ink)]">
            Cookies &amp; Tracking
          </h2>
          <p>
            {APP_NAME} sets only a single functional session cookie
            (`settleflow_session`) when entering the workspace. It does not use
            advertising cookies or third-party tracking scripts.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-[var(--sf-ink)]">
            Deleting Your Data
          </h2>
          <p>
            You can wipe all workspace records at any time using the Clear All
            Data action in the top header (or by removing your database
            deployment).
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
