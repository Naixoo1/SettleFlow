"use client";

import React from "react";
import Link from "next/link";
import { APP_NAME } from "@/lib/brand";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--sf-bg)] px-4 py-12">
      <div
        role="alert"
        className="w-full max-w-md rounded-[var(--sf-radius)] border border-[var(--sf-danger-border)] bg-[var(--sf-surface)] p-8 text-center"
      >
        <p className="font-mono-code text-xs font-semibold text-[var(--sf-danger)]">
          500 | {APP_NAME}
        </p>
        <h1 className="font-display mt-2 text-2xl font-semibold text-[var(--sf-navy)]">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm text-[var(--sf-ink-secondary)]">
          {error.message || "An unexpected error occurred while loading this page."}
        </p>
        {error.digest && (
          <p className="font-mono-code mt-2 text-[11px] text-[var(--sf-ink-muted)]">
            Ref: {error.digest}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-4 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)]"
          >
            Try Again
          </button>
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-4 text-sm font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
          >
            Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
