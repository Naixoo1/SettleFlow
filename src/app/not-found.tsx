import Link from "next/link";
import { APP_NAME } from "@/lib/brand";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--sf-bg)] px-4 py-12">
      <div className="w-full max-w-md rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-8 text-center">
        <p className="font-mono-code text-xs font-semibold text-[var(--sf-accent)]">
          404 | {APP_NAME}
        </p>
        <h1 className="font-display mt-2 text-2xl font-semibold text-[var(--sf-navy)]">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-[var(--sf-ink-secondary)]">
          The page or record you requested does not exist or may have been cleared.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-4 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)]"
          >
            Go to Dashboard
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-4 text-sm font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
          >
            Back Home
          </Link>
        </div>
      </div>
    </main>
  );
}
