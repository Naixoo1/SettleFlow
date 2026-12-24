"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatDate } from "@/lib/brand";
import { useWorkspace } from "@/components/WorkspaceContext";

interface CommunicationRow {
  id: string;
  invoiceId: string | null;
  invoiceNumber: string;
  clientName: string;
  toEmail: string;
  subject: string;
  body: string;
  tier: string;
  deliveryChannel: string;
  status: string;
  paymentLinkUrl: string;
  sentAt: string;
}

const TIER_FILTERS = ["ALL", "INVOICE_SEND", "T_MINUS_3", "T_PLUS_3", "T_PLUS_7"];

export default function InboxPage() {
  const { refreshKey, openCopilotWithPrompt } = useWorkspace();
  const reqSeqRef = useRef(0);
  const loadedOnceRef = useRef(false);
  const [messages, setMessages] = useState<CommunicationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tierFilter, setTierFilter] = useState("ALL");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  async function copyMessage(msg: CommunicationRow) {
    try {
      await navigator.clipboard.writeText(`${msg.subject}\n\n${msg.body}`);
      setCopiedId(msg.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === msg.id ? null : cur));
      }, 1800);
    } catch {
      setError("Could not copy message to clipboard.");
    }
  }

  async function copyPaymentLink(msg: CommunicationRow) {
    if (!msg.paymentLinkUrl) return;
    try {
      await navigator.clipboard.writeText(msg.paymentLinkUrl);
      setCopiedLinkId(msg.id);
      window.setTimeout(() => {
        setCopiedLinkId((cur) => (cur === msg.id ? null : cur));
      }, 1800);
    } catch {
      setError("Could not copy payment link to clipboard.");
    }
  }

  const loadInbox = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    if (!loadedOnceRef.current) setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/communications", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load client inbox.");
      const data = (await res.json()) as { communications: CommunicationRow[] };
      if (seq !== reqSeqRef.current) return;
      setMessages(data.communications || []);
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : "Failed to load inbox.");
      }
    } finally {
      if (seq === reqSeqRef.current) {
        loadedOnceRef.current = true;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadInbox();
  }, [refreshKey, loadInbox]);

  const filtered = messages.filter(
    (m) => tierFilter === "ALL" || m.tier === tierFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--sf-navy)] sm:text-3xl">
            Client Inbox
          </h1>
          <p className="mt-1 text-sm text-[var(--sf-ink-secondary)]">
            Verified log of issued invoices and approved tiered follow-up
            reminders
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            openCopilotWithPrompt(
              "Scan open and overdue invoices and draft tiered follow-up reminders."
            )
          }
          className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-4 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)]"
        >
          Scan Overdue Follow-Ups
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TIER_FILTERS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTierFilter(t)}
            className={`min-h-[44px] rounded-[var(--sf-radius)] px-3 text-xs font-semibold transition-colors ${
              tierFilter === t
                ? "bg-[var(--sf-navy)] text-white"
                : "border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
            }`}
          >
            {t.replace(/_/g, " ")}
          </button>
        ))}
      </div>

      {loading ? (
        <div
          role="status"
          className="h-44 animate-pulse rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]"
        >
          <span className="sr-only">Loading client inbox messages...</span>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-[var(--sf-radius)] border border-[var(--sf-danger-border)] bg-[var(--sf-danger-soft)] p-5 text-sm text-[var(--sf-danger)]"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={loadInbox}
            className="mt-3 min-h-[44px] cursor-pointer rounded bg-[var(--sf-danger)] px-4 text-xs font-semibold text-white"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[var(--sf-radius)] border border-dashed border-[var(--sf-border-strong)] bg-[var(--sf-surface)] p-8 text-center">
          <p className="text-sm font-medium text-[var(--sf-ink)]">
            {messages.length === 0 ? "No client messages sent yet" : "No messages in this tier"}
          </p>
          <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
            Approved invoice dispatches and T-3 / T+3 / T+7 reminders appear here
            with direct payment links.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((msg) => (
            <article
              key={msg.id}
              className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--sf-border)] pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        msg.tier === "T_PLUS_7"
                          ? "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                          : msg.tier === "T_PLUS_3"
                            ? "bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
                            : "bg-[var(--sf-accent-soft)] text-[var(--sf-accent)]"
                      }`}
                    >
                      {msg.tier.replace(/_/g, " ")}
                    </span>
                    <span className="font-mono-code text-[11px] text-[var(--sf-ink-secondary)]">
                      {msg.deliveryChannel}
                    </span>
                    {msg.invoiceNumber && (
                      <span className="font-mono-code text-[11px] font-medium text-[var(--sf-ink)]">
                        {msg.invoiceNumber}
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1.5 text-sm font-semibold text-[var(--sf-ink)]">
                    {msg.subject}
                  </h2>
                  <p className="text-xs text-[var(--sf-ink-secondary)]">
                    To: {msg.clientName ? `${msg.clientName} ` : ""}
                    &lt;{msg.toEmail}&gt; | Sent {formatDate(msg.sentAt)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyMessage(msg)}
                    className="inline-flex min-h-[44px] cursor-pointer items-center rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
                  >
                    {copiedId === msg.id ? "Copied" : "Copy Message"}
                  </button>
                  {msg.invoiceId && (
                    <a
                      href={`/api/invoices/${msg.invoiceId}/pdf`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[44px] items-center rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
                    >
                      View PDF
                    </a>
                  )}
                  {msg.paymentLinkUrl && (
                    <>
                      <button
                        type="button"
                        onClick={() => void copyPaymentLink(msg)}
                        className="inline-flex min-h-[44px] cursor-pointer items-center rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
                      >
                        {copiedLinkId === msg.id ? "Link Copied" : "Copy Link"}
                      </button>
                      <Link
                        href={msg.paymentLinkUrl}
                        className="inline-flex min-h-[44px] items-center rounded bg-[var(--sf-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--sf-accent-hover)]"
                      >
                        Open Payment Link
                      </Link>
                    </>
                  )}
                </div>
              </div>

              <pre className="mt-3 whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--sf-ink)]">
                {msg.body}
              </pre>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
