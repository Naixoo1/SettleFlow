"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { formatDate, formatIDR } from "@/lib/brand";
import { CloseIcon } from "@/components/Icons";
import { useWorkspace } from "@/components/WorkspaceContext";

interface ProjectRow {
  id: string;
  title: string;
  description: string;
  sourceDocName: string | null;
  subtotalAmount: number;
  discountAmount: number;
  taxRatePercent: number;
  taxAmount: number;
  totalAmount: number;
  status: string;
  client: {
    id: string;
    companyName: string;
    picName: string;
    billingEmail: string;
  } | null;
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    lineTotal: number;
  }>;
  milestones: Array<{
    id: string;
    name: string;
    percentage: number;
    amount: number;
    dueDate: string;
    status: string;
    linkedInvoice: {
      id: string;
      invoiceNumber: string;
      status: string;
    } | null;
  }>;
}

const DEFAULT_MANUAL_FORM = () => ({
  companyName: "",
  picName: "",
  billingEmail: "",
  phone: "",
  address: "",
  projectTitle: "",
  description: "",
  discountAmount: 0,
  taxRatePercent: 11,
  items: [{ name: "", quantity: 1, unit: "unit", unitPrice: 0 }],
  milestones: [{ name: "Down Payment", percentage: 100, dueDate: "" }],
});

export default function ProjectsPage() {
  const {
    refreshKey,
    triggerRefresh,
    setActiveRunId,
    setCopilotTab,
    setCopilotOpenMobile,
    openCopilotWithPrompt,
  } = useWorkspace();

  const reqSeqRef = useRef(0);
  const loadedOnceRef = useRef(false);
  const [projectsList, setProjectsList] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [rawText, setRawText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [intakePrompt, setIntakePrompt] = useState(
    "Extract this project document, check for duplicate clients, validate the RAB and milestone percentages, and prepare the first milestone invoice once approved."
  );
  const [submittingIntake, setSubmittingIntake] = useState(false);
  const [intakeError, setIntakeError] = useState<string | null>(null);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState(DEFAULT_MANUAL_FORM);
  const [savingManual, setSavingManual] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    if (!loadedOnceRef.current) setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load projects.");
      const data = (await res.json()) as { projects: ProjectRow[] };
      if (seq !== reqSeqRef.current) return;
      setProjectsList(data.projects || []);
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setError(err instanceof Error ? err.message : "Failed to load projects.");
      }
    } finally {
      if (seq === reqSeqRef.current) {
        loadedOnceRef.current = true;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [refreshKey, loadProjects]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setManualOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function handleIntakeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (files.length === 0 && !rawText.trim()) {
      setIntakeError("Attach at least one file (PDF, PNG, JPG, WEBP, TXT) or paste contract notes first.");
      return;
    }

    setSubmittingIntake(true);
    setIntakeError(null);
    try {
      const formData = new FormData();
      formData.append("prompt", intakePrompt.trim());
      if (rawText.trim()) formData.append("rawText", rawText.trim());
      for (const f of files) {
        formData.append("files", f);
      }

      const res = await fetch("/api/agent/run", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as {
        error?: string;
        run?: { id: string };
      };
      if (!res.ok) {
        throw new Error(data.error || "Document intake failed.");
      }
      if (data.run?.id) {
        setActiveRunId(data.run.id);
      }
      setFiles([]);
      setRawText("");
      setCopilotTab("approvals");
      setCopilotOpenMobile(true);
      triggerRefresh();
    } catch (err) {
      setIntakeError(err instanceof Error ? err.message : "Intake submission failed.");
    } finally {
      setSubmittingIntake(false);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSavingManual(true);
    setManualError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client: {
            companyName: manualForm.companyName,
            picName: manualForm.picName,
            billingEmail: manualForm.billingEmail,
            phone: manualForm.phone,
            address: manualForm.address,
          },
          projectTitle: manualForm.projectTitle,
          description: manualForm.description,
          items: manualForm.items,
          discountAmount: manualForm.discountAmount,
          taxRatePercent: manualForm.taxRatePercent,
          milestones: manualForm.milestones,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to save project.");
      setManualForm(DEFAULT_MANUAL_FORM());
      setManualOpen(false);
      triggerRefresh();
    } catch (err) {
      setManualError(err instanceof Error ? err.message : "Failed to save project.");
    } finally {
      setSavingManual(false);
    }
  }

  const manualPctSum = manualForm.milestones.reduce(
    (acc, m) => acc + Number(m.percentage || 0),
    0
  );
  const manualSub = manualForm.items.reduce(
    (acc, it) => acc + Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0)),
    0
  );
  const manualTotal =
    Math.max(0, manualSub - Number(manualForm.discountAmount || 0)) +
    Math.round(
      (Math.max(0, manualSub - Number(manualForm.discountAmount || 0)) *
        Number(manualForm.taxRatePercent || 0)) /
        100
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--sf-navy)] sm:text-3xl">
            Document Intake &amp; Projects
          </h1>
          <p className="mt-1 text-sm text-[var(--sf-ink-secondary)]">
            Upload one or more contracts, proposals, or RAB sheets for automated
            extraction, arithmetic checks, and milestone billing
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setManualError(null);
            setManualOpen(true);
          }}
          className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-4 text-sm font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
        >
          New Project (Manual)
        </button>
      </div>

      <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5">
        <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
          Extract &amp; Validate New Project Document
        </h2>
        <form onSubmit={handleIntakeSubmit} className="mt-4 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="intake-file"
                className="block text-xs font-medium text-[var(--sf-ink-secondary)]"
              >
                Upload Contract / Proposal / RAB (PDF, PNG, JPG, WEBP, TXT; max 5 files)
              </label>
              <input
                id="intake-file"
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,application/pdf,image/png,image/jpeg,image/webp,text/plain"
                onChange={(e) => {
                  const picked = Array.from(e.target.files || []);
                  if (picked.length > 0) {
                    setFiles((prev) => [...prev, ...picked].slice(0, 5));
                  }
                  e.target.value = "";
                }}
                className="mt-1.5 block w-full cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-bg)] p-2.5 text-xs text-[var(--sf-ink)]"
              />
              {files.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {files.map((f, idx) => (
                    <li
                      key={`${f.name}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded border border-[var(--sf-border)] bg-[var(--sf-bg)] px-2.5 py-1 text-[11px] text-[var(--sf-ink)]"
                    >
                      <span className="max-w-[180px] truncate">{f.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        onClick={() =>
                          setFiles((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="cursor-pointer font-semibold text-[var(--sf-ink-muted)] hover:text-[var(--sf-danger)]"
                      >
                        x
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <label
                htmlFor="intake-prompt"
                className="block text-xs font-medium text-[var(--sf-ink-secondary)]"
              >
                Agent Instruction
              </label>
              <input
                id="intake-prompt"
                type="text"
                value={intakePrompt}
                onChange={(e) => setIntakePrompt(e.target.value)}
                className="mt-1.5 w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 py-2.5 text-xs text-[var(--sf-ink)]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="intake-raw-text"
              className="block text-xs font-medium text-[var(--sf-ink-secondary)]"
            >
              Or Paste Proposal / Chat Notes / RAB Text
            </label>
            <textarea
              id="intake-raw-text"
              rows={4}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste client name, PIC, billing email, line items (qty x unit price), stated total, and installment schedule..."
              className="mt-1.5 w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] p-3 text-xs text-[var(--sf-ink)]"
            />
          </div>

          {intakeError && (
            <p
              role="alert"
              className="rounded bg-[var(--sf-danger-soft)] px-3 py-2 text-xs text-[var(--sf-danger)]"
            >
              {intakeError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="submit"
              disabled={submittingIntake}
              className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-5 text-sm font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] disabled:opacity-60"
            >
              {submittingIntake ? "Extracting & Validating..." : "Extract & Validate"}
            </button>
          </div>
        </form>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
          Validated Projects ({projectsList.length})
        </h2>

        {loading ? (
          <div
            role="status"
            className="h-36 animate-pulse rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]"
          >
            <span className="sr-only">Loading validated projects...</span>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-[var(--sf-radius)] border border-[var(--sf-danger-border)] bg-[var(--sf-danger-soft)] p-5 text-sm text-[var(--sf-danger)]"
          >
            <p>{error}</p>
            <button
              type="button"
              onClick={loadProjects}
              className="mt-3 min-h-[44px] cursor-pointer rounded bg-[var(--sf-danger)] px-4 text-xs font-semibold text-white"
            >
              Retry
            </button>
          </div>
        ) : projectsList.length === 0 ? (
          <div className="rounded-[var(--sf-radius)] border border-dashed border-[var(--sf-border-strong)] bg-[var(--sf-surface)] p-8 text-center">
            <p className="text-sm font-medium text-[var(--sf-ink)]">
              No projects saved yet
            </p>
            <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
              Upload a contract or paste project scope above, then approve the
              validated project in the Copilot Approval Queue.
            </p>
          </div>
        ) : (
          projectsList.map((proj) => (
            <article
              key={proj.id}
              className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--sf-border)] pb-4">
                <div>
                  <h3 className="text-base font-semibold text-[var(--sf-ink)]">
                    {proj.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--sf-ink-secondary)]">
                    {proj.client?.companyName || "Client"} | PIC:{" "}
                    {proj.client?.picName || "-"} ({proj.client?.billingEmail || "-"})
                  </p>
                  {proj.sourceDocName && (
                    <p className="font-mono-code mt-0.5 text-[11px] text-[var(--sf-ink-muted)]">
                      Source: {proj.sourceDocName}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="tabular-nums text-lg font-semibold text-[var(--sf-ink)]">
                    {formatIDR(proj.totalAmount)}
                  </p>
                  <p className="tabular-nums text-[11px] text-[var(--sf-ink-secondary)]">
                    Subtotal {formatIDR(proj.subtotalAmount)} + PPN {proj.taxRatePercent}%
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-6 lg:grid-cols-2">
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-[var(--sf-ink-secondary)]">
                    Line Items (RAB)
                  </h4>
                  <ul className="divide-y divide-[var(--sf-border)] text-xs">
                    {proj.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <span className="text-[var(--sf-ink)]">
                          {item.name} ({item.quantity} {item.unit})
                        </span>
                        <span className="tabular-nums font-medium text-[var(--sf-ink)]">
                          {formatIDR(item.lineTotal)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-semibold text-[var(--sf-ink-secondary)]">
                    Milestones (Termin)
                  </h4>
                  <ul className="space-y-2 text-xs">
                    {proj.milestones.map((ms) => (
                      <li
                        key={ms.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--sf-border)] bg-[var(--sf-bg)] px-3 py-2"
                      >
                        <div>
                          <p className="font-medium text-[var(--sf-ink)]">
                            {ms.name} ({ms.percentage}%)
                          </p>
                          <p className="tabular-nums text-[11px] text-[var(--sf-ink-secondary)]">
                            {formatIDR(ms.amount)} | Due {formatDate(ms.dueDate)}
                          </p>
                        </div>
                        {ms.linkedInvoice ? (
                          <span className="font-mono-code rounded bg-[var(--sf-surface)] px-2 py-1 text-[11px] font-medium text-[var(--sf-ink)] border border-[var(--sf-border)]">
                            {ms.linkedInvoice.invoiceNumber} ({ms.linkedInvoice.status})
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openCopilotWithPrompt(
                                `Prepare invoice draft for pending milestone ${ms.name} on project ${proj.title}.`
                              )
                            }
                            className="min-h-[44px] rounded bg-[var(--sf-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--sf-accent-hover)]"
                          >
                            Prepare Invoice
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </article>
          ))
        )}
      </section>

      {manualOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sf-scrim)] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-project-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-6">
            <div className="flex items-center justify-between border-b border-[var(--sf-border)] pb-3">
              <h2 id="manual-project-title" className="text-base font-semibold text-[var(--sf-ink)]">
                Create New Project (Manual)
              </h2>
              <button
                type="button"
                aria-label="Close manual project modal"
                onClick={() => setManualOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--sf-radius)] text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)]"
              >
                <CloseIcon />
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="mt-4 space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  placeholder="Project Title"
                  value={manualForm.projectTitle}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, projectTitle: e.target.value })
                  }
                  className="sm:col-span-2 rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
                <input
                  type="text"
                  required
                  placeholder="Client Company"
                  value={manualForm.companyName}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, companyName: e.target.value })
                  }
                  className="rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
                <input
                  type="text"
                  required
                  placeholder="PIC Name"
                  value={manualForm.picName}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, picName: e.target.value })
                  }
                  className="rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
                <input
                  type="email"
                  required
                  placeholder="Billing Email"
                  value={manualForm.billingEmail}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, billingEmail: e.target.value })
                  }
                  className="rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
                <input
                  type="text"
                  placeholder="Phone / WhatsApp"
                  value={manualForm.phone}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, phone: e.target.value })
                  }
                  className="rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--sf-ink)]">
                    RAB Line Items
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setManualForm({
                        ...manualForm,
                        items: [
                          ...manualForm.items,
                          { name: "", quantity: 1, unit: "unit", unitPrice: 0 },
                        ],
                      })
                    }
                    className="cursor-pointer font-semibold text-[var(--sf-accent)] hover:underline"
                  >
                    + Add Item
                  </button>
                </div>
                {manualForm.items.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5">
                    <input
                      type="text"
                      required
                      placeholder="Item name"
                      value={item.name}
                      onChange={(e) => {
                        const next = [...manualForm.items];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setManualForm({ ...manualForm, items: next });
                      }}
                      className="col-span-5 rounded border border-[var(--sf-border-strong)] px-2 py-1.5"
                    />
                    <input
                      type="number"
                      min={1}
                      required
                      value={item.quantity}
                      onChange={(e) => {
                        const next = [...manualForm.items];
                        next[idx] = { ...next[idx], quantity: Number(e.target.value) || 1 };
                        setManualForm({ ...manualForm, items: next });
                      }}
                      className="col-span-2 rounded border border-[var(--sf-border-strong)] px-2 py-1.5 tabular-nums"
                    />
                    <input
                      type="text"
                      value={item.unit}
                      onChange={(e) => {
                        const next = [...manualForm.items];
                        next[idx] = { ...next[idx], unit: e.target.value };
                        setManualForm({ ...manualForm, items: next });
                      }}
                      className="col-span-2 rounded border border-[var(--sf-border-strong)] px-2 py-1.5"
                    />
                    <input
                      type="number"
                      min={0}
                      required
                      value={item.unitPrice}
                      onChange={(e) => {
                        const next = [...manualForm.items];
                        next[idx] = { ...next[idx], unitPrice: Number(e.target.value) || 0 };
                        setManualForm({ ...manualForm, items: next });
                      }}
                      className="col-span-2 rounded border border-[var(--sf-border-strong)] px-2 py-1.5 tabular-nums"
                    />
                    <button
                      type="button"
                      aria-label={`Remove item ${idx + 1}`}
                      onClick={() =>
                        setManualForm({
                          ...manualForm,
                          items: manualForm.items.filter((_, i) => i !== idx),
                        })
                      }
                      className="col-span-1 cursor-pointer rounded border border-[var(--sf-border)] text-[var(--sf-ink-muted)] hover:text-[var(--sf-danger)]"
                    >
                      x
                    </button>
                  </div>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="text-[var(--sf-ink-secondary)]">Discount (IDR)</span>
                  <input
                    type="number"
                    min={0}
                    value={manualForm.discountAmount}
                    onChange={(e) =>
                      setManualForm({
                        ...manualForm,
                        discountAmount: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2 py-1.5 tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--sf-ink-secondary)]">Tax / PPN (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={manualForm.taxRatePercent}
                    onChange={(e) =>
                      setManualForm({
                        ...manualForm,
                        taxRatePercent: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2 py-1.5 tabular-nums"
                  />
                </label>
                <div className="flex flex-col justify-end rounded bg-[var(--sf-bg)] px-3 py-1.5 border border-[var(--sf-border)]">
                  <span className="text-[11px] text-[var(--sf-ink-secondary)]">Total w/ PPN</span>
                  <span className="tabular-nums font-semibold text-[var(--sf-ink)]">
                    {formatIDR(manualTotal)}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--sf-ink)]">
                    Milestones (Termin)
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`tabular-nums rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                        manualPctSum === 100
                          ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                          : "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                      }`}
                    >
                      Sum: {manualPctSum}%
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setManualForm({
                          ...manualForm,
                          milestones: [
                            ...manualForm.milestones,
                            { name: "", percentage: 0, dueDate: "" },
                          ],
                        })
                      }
                      className="cursor-pointer font-semibold text-[var(--sf-accent)] hover:underline"
                    >
                      + Add Milestone
                    </button>
                  </div>
                </div>
                {manualForm.milestones.map((ms, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5">
                    <input
                      type="text"
                      required
                      placeholder="Term name"
                      value={ms.name}
                      onChange={(e) => {
                        const next = [...manualForm.milestones];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setManualForm({ ...manualForm, milestones: next });
                      }}
                      className="col-span-5 rounded border border-[var(--sf-border-strong)] px-2 py-1.5"
                    />
                    <input
                      type="number"
                      min={1}
                      max={100}
                      required
                      value={ms.percentage}
                      onChange={(e) => {
                        const next = [...manualForm.milestones];
                        next[idx] = { ...next[idx], percentage: Number(e.target.value) || 0 };
                        setManualForm({ ...manualForm, milestones: next });
                      }}
                      className="col-span-2 rounded border border-[var(--sf-border-strong)] px-2 py-1.5 tabular-nums"
                    />
                    <input
                      type="date"
                      required
                      value={ms.dueDate}
                      onChange={(e) => {
                        const next = [...manualForm.milestones];
                        next[idx] = { ...next[idx], dueDate: e.target.value };
                        setManualForm({ ...manualForm, milestones: next });
                      }}
                      className="col-span-4 rounded border border-[var(--sf-border-strong)] px-2 py-1.5"
                    />
                    <button
                      type="button"
                      aria-label={`Remove milestone ${idx + 1}`}
                      onClick={() =>
                        setManualForm({
                          ...manualForm,
                          milestones: manualForm.milestones.filter((_, i) => i !== idx),
                        })
                      }
                      className="col-span-1 cursor-pointer rounded border border-[var(--sf-border)] text-[var(--sf-ink-muted)] hover:text-[var(--sf-danger)]"
                    >
                      x
                    </button>
                  </div>
                ))}
              </div>

              {manualError && (
                <p
                  role="alert"
                  className="rounded bg-[var(--sf-danger-soft)] px-3 py-2 text-xs text-[var(--sf-danger)]"
                >
                  {manualError}
                </p>
              )}

              <div className="flex justify-end gap-2 border-t border-[var(--sf-border)] pt-3">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-4 font-medium text-[var(--sf-ink)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingManual}
                  className="min-h-[44px] cursor-pointer rounded-[var(--sf-radius)] bg-[var(--sf-accent)] px-5 font-semibold text-white hover:bg-[var(--sf-accent-hover)] disabled:opacity-60"
                >
                  {savingManual ? "Saving..." : "Create Project"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
