"use client";

import React from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-[var(--sf-bg)] px-4 py-12 text-[var(--sf-ink)]">
        <div
          role="alert"
          className="w-full max-w-md rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] p-8 text-center"
        >
          <p className="text-xs font-semibold text-[var(--sf-danger)]">
            Error 500 | SettleFlow
          </p>
          <h1 className="font-display mt-2 text-xl font-semibold text-[var(--sf-navy)]">
            Application error
          </h1>
          <p className="mt-2 text-sm text-[var(--sf-ink-secondary)]">
            {error.message || "Please reload the page to recover."}
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-6 min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-5 text-sm font-semibold text-[var(--sf-cta-ink)]"
          >
            Reload App
          </button>
        </div>
      </body>
    </html>
  );
}
