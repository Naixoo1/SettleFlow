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
      <body className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 text-slate-900">
        <div
          role="alert"
          className="w-full max-w-md rounded-xl border border-rose-200 bg-white p-8 text-center"
        >
          <p className="font-mono text-xs font-semibold uppercase text-rose-700">
            500 | SettleFlow
          </p>
          <h1 className="mt-2 text-xl font-semibold">Application error</h1>
          <p className="mt-2 text-sm text-slate-600">
            {error.message || "Please reload the page to recover."}
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-6 min-h-[44px] cursor-pointer rounded-lg bg-indigo-800 px-5 text-sm font-semibold text-white"
          >
            Reload App
          </button>
        </div>
      </body>
    </html>
  );
}
