"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { formatDate, formatIDR } from "@/lib/brand";
import type { AgentPlanStep } from "@/db/schema";
import {
  buildFollowupTemplate,
  getFallbackNoticeReason,
  type FollowupLanguage,
  type FollowupTier,
  type ProjectBudgetDraft,
  type ReconciliationMatch,
  type ValidationIssue,
} from "@/lib/validation";
import { AlertIcon, CheckCircleIcon, CloseIcon, PaperclipIcon } from "./Icons";
import { useWorkspace } from "./WorkspaceContext";

interface AgentRunRow {
  id: string;
  prompt: string;
  sourceFileName: string | null;
  mode: string;
  status: string;
  planJson: { steps: AgentPlanStep[] };
  summary: string;
  createdAt: string;
}

interface AgentStepRow {
  id: string;
  stepIndex: number;
  stepType: string;
  toolName: string | null;
  title: string;
  inputJson: Record<string, unknown> | null;
  outputJson: Record<string, unknown> | null;
  status: string;
  durationMs: number;
}

interface ApprovalGateRow {
  id: string;
  runId: string;
  gateType: string;
  title: string;
  description: string;
  severity: string;
  payloadJson: Record<string, unknown>;
  validationIssuesJson: ValidationIssue[];
  status: string;
  decisionNotes: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

interface CopilotSidebarProps {
  onCloseMobile?: () => void;
}

export function CopilotSidebar({ onCloseMobile }: CopilotSidebarProps) {
  const {
    refreshKey,
    triggerRefresh,
    copilotTab,
    setCopilotTab,
    activeRunId,
    setActiveRunId,
    queuedPrompt,
  } = useWorkspace();

  const [prompt, setPrompt] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runNotice, setRunNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeRunIdRef = useRef<string | null>(activeRunId);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    activeRunIdRef.current = activeRunId;
  }, [activeRunId]);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPolling();
      abortRef.current?.abort();
    };
  }, [stopPolling]);

  const [runs, setRuns] = useState<AgentRunRow[]>([]);
  const [currentRun, setCurrentRun] = useState<AgentRunRow | null>(null);
  const [steps, setSteps] = useState<AgentStepRow[]>([]);
  const [gates, setGates] = useState<ApprovalGateRow[]>([]);
  const [showResolvedGates, setShowResolvedGates] = useState(false);

  const loadCopilotState = useCallback(
    async (targetRunId?: string | null) => {
      const seq = ++reqSeqRef.current;
      try {
        const [runsRes, gatesRes] = await Promise.all([
          fetch("/api/agent/runs", { cache: "no-store" }),
          fetch("/api/approvals", { cache: "no-store" }),
        ]);
        if (seq !== reqSeqRef.current) return;
        if (gatesRes.ok) {
          const gatesData = (await gatesRes.json()) as { gates: ApprovalGateRow[] };
          if (seq !== reqSeqRef.current) return;
          setGates(gatesData.gates || []);
        }
        if (runsRes.ok) {
          const runsData = (await runsRes.json()) as { runs: AgentRunRow[] };
          if (seq !== reqSeqRef.current) return;
          const runsList = runsData.runs || [];
          setRuns(runsList);
          if (runsList.length === 0) {
            activeRunIdRef.current = null;
            setCurrentRun(null);
            setSteps([]);
            setActiveRunId(null);
          } else {
            const currentActive = activeRunIdRef.current;
            const candidateId = targetRunId ?? currentActive;
            const hasExplicitTarget = Boolean(targetRunId);
            const candidateValid =
              Boolean(candidateId) &&
              (hasExplicitTarget || runsList.some((r) => r.id === candidateId));
            const chosenId = candidateValid ? candidateId! : runsList[0].id;
            const detailRes = await fetch(`/api/agent/runs/${chosenId}`, {
              cache: "no-store",
            });
            if (seq !== reqSeqRef.current) return;
            if (detailRes.ok) {
              const detail = (await detailRes.json()) as {
                run: AgentRunRow;
                steps: AgentStepRow[];
              };
              if (seq !== reqSeqRef.current) return;
              setCurrentRun(detail.run);
              setSteps(detail.steps || []);
              if (currentActive !== chosenId) {
                activeRunIdRef.current = chosenId;
                setActiveRunId(chosenId);
              }
            } else if (!hasExplicitTarget) {
              activeRunIdRef.current = null;
              setCurrentRun(null);
              setSteps([]);
              setActiveRunId(null);
            }
          }
        }
      } catch {
        // Handled softly; user can trigger another run or refresh
      }
    },
    [setActiveRunId]
  );

  useEffect(() => {
    void loadCopilotState();
  }, [refreshKey, loadCopilotState]);

  useEffect(() => {
    if (queuedPrompt?.text) {
      setPrompt(queuedPrompt.text);
    }
  }, [queuedPrompt]);

  async function handleRunAgent(e?: React.FormEvent) {
    e?.preventDefault();
    if (!prompt.trim() && selectedFiles.length === 0) {
      setRunError("Enter an instruction or attach at least one file before running.");
      return;
    }

    const clientRunId = crypto.randomUUID();
    const controller = new AbortController();
    abortRef.current = controller;

    setRunning(true);
    setRunError(null);
    setRunNotice(null);
    activeRunIdRef.current = clientRunId;
    setActiveRunId(clientRunId);
    setCopilotTab("trace");

    // Poll run steps while POST /api/agent/run runs synchronously on the server
    stopPolling();
    pollRef.current = setInterval(() => {
      void fetch(`/api/agent/runs/${clientRunId}`, { cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) return;
          const detail = (await r.json()) as {
            run: AgentRunRow;
            steps: AgentStepRow[];
          };
          setCurrentRun(detail.run);
          setSteps(detail.steps || []);
        })
        .catch(() => {
          // Ignore transient poll errors while the run is in flight
        });
    }, 1200);

    try {
      const formData = new FormData();
      const fileNames = selectedFiles.map((f) => f.name).join(", ");
      formData.append("clientRunId", clientRunId);
      formData.append(
        "prompt",
        prompt.trim() || `Process attached file(s): ${fileNames}`
      );
      for (const f of selectedFiles) {
        formData.append("files", f);
      }

      const res = await fetch("/api/agent/run", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
      const data = (await res.json()) as {
        error?: string;
        run?: AgentRunRow;
        steps?: AgentStepRow[];
        gates?: ApprovalGateRow[];
      };

      if (!res.ok) {
        throw new Error(data.error || "Agent execution failed.");
      }

      if (data.run) {
        activeRunIdRef.current = data.run.id;
        setActiveRunId(data.run.id);
        setCurrentRun(data.run);
        setSteps(data.steps || []);
      }

      setPrompt("");
      setSelectedFiles([]);
      triggerRefresh();

      if (data.gates && data.gates.some((g) => g.status === "PENDING")) {
        setCopilotTab("approvals");
      } else {
        setCopilotTab("trace");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // shortcut: client Cancel aborts UI polling/fetch without stopping an in-flight Gemini call on the server; add a server abort registry if needed.
        setRunNotice(
          "Cancelled waiting in panel. Any completed steps remain available in Run History."
        );
        await loadCopilotState(clientRunId);
      } else {
        setRunError(err instanceof Error ? err.message : "Agent run failed.");
      }
    } finally {
      stopPolling();
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  }

  function handleCancelRun() {
    stopPolling();
    abortRef.current?.abort();
  }

  const pendingGates = gates.filter((g) => g.status === "PENDING");
  const resolvedGates = gates.filter((g) => g.status !== "PENDING");

  return (
    <div className="flex h-full flex-col bg-[var(--sf-surface)]">
      <div className="flex items-center justify-between border-b border-[var(--sf-border)] px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
            Agent Copilot
          </h2>
          <p className="text-xs text-[var(--sf-ink-secondary)]">
            Task decomposition, tool trace, and approval gates
          </p>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close Copilot panel"
            className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--sf-radius)] text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)] xl:hidden"
          >
            <CloseIcon />
          </button>
        )}
      </div>

      <form
        onSubmit={handleRunAgent}
        className="border-b border-[var(--sf-border)] bg-[var(--sf-bg)] p-4"
      >
        <label htmlFor="copilot-prompt" className="sr-only">
          Copilot instruction
        </label>
        <textarea
          id="copilot-prompt"
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Instruct the agent, e.g. Extract this contract, validate RAB and milestones, draft the DP invoice, and scan overdue bills..."
          className="w-full resize-none rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] p-3 text-sm text-[var(--sf-ink)] placeholder:text-[var(--sf-ink-muted)]"
        />

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]">
            <PaperclipIcon className="h-3.5 w-3.5" />
            <span>
              {selectedFiles.length > 0
                ? `${selectedFiles.length} file${selectedFiles.length > 1 ? "s" : ""} attached`
                : "Attach PDF/Image/TXT/CSV"}
            </span>
            <input
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,application/pdf,image/png,image/jpeg,image/webp,text/plain,text/csv"
              className="sr-only"
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                if (picked.length > 0) {
                  setSelectedFiles((prev) => [...prev, ...picked].slice(0, 5));
                }
                e.target.value = "";
              }}
            />
          </label>

          <div className="flex items-center gap-2">
            {selectedFiles.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedFiles([])}
                className="min-h-[44px] cursor-pointer px-2 text-xs text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
              >
                Clear files
              </button>
            )}
            {running && (
              <button
                type="button"
                onClick={handleCancelRun}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-xs font-medium text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)]"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={running}
              className="inline-flex min-h-[44px] items-center rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-4 text-xs font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] disabled:opacity-60"
            >
              {running ? "Running..." : "Run Agent"}
            </button>
          </div>
        </div>

        {selectedFiles.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {selectedFiles.map((f, idx) => (
              <li
                key={`${f.name}-${idx}`}
                className="inline-flex items-center gap-1 rounded border border-[var(--sf-border)] bg-[var(--sf-surface)] px-2 py-1 text-[11px] text-[var(--sf-ink)]"
              >
                <span className="max-w-[150px] truncate">{f.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() =>
                    setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="cursor-pointer font-semibold text-[var(--sf-ink-muted)] hover:text-[var(--sf-danger)]"
                >
                  x
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {[
            {
              label: "Draft pending invoices",
              text: "Find pending milestones and prepare invoice drafts for approval.",
            },
            {
              label: "Scan overdue follow-ups",
              text: "Scan open and overdue invoices and draft tiered follow-up reminders.",
            },
            {
              label: "Reconcile transactions",
              text: "Reconcile unmatched bank transactions against open invoices.",
            },
          ].map((quick) => (
            <button
              key={quick.label}
              type="button"
              onClick={() => setPrompt(quick.text)}
              className="min-h-[44px] rounded-md border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2.5 text-[11px] font-medium text-[var(--sf-ink-secondary)] transition-colors hover:border-[var(--sf-accent)] hover:text-[var(--sf-accent)]"
            >
              {quick.label}
            </button>
          ))}
        </div>

        {runNotice && (
          <p
            role="status"
            className="mt-2 rounded-md border border-[var(--sf-warning-border)] bg-[var(--sf-warning-soft)] px-3 py-2 text-xs text-[var(--sf-warning)]"
          >
            {runNotice}
          </p>
        )}

        {runError && (
          <div
            role="alert"
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--sf-danger-border)] bg-[var(--sf-danger-soft)] px-3 py-2 text-xs text-[var(--sf-danger)]"
          >
            <span>{runError}</span>
            <button
              type="button"
              onClick={() => void handleRunAgent()}
              className="min-h-[44px] shrink-0 rounded bg-[var(--sf-danger)] px-3 text-xs font-semibold text-white"
            >
              Retry Run
            </button>
          </div>
        )}
      </form>

      <div className="grid grid-cols-2 border-b border-[var(--sf-border)] bg-[var(--sf-surface)]">
        <button
          type="button"
          onClick={() => setCopilotTab("trace")}
          className={`min-h-[44px] cursor-pointer border-b-2 text-xs font-semibold transition-colors ${
            copilotTab === "trace"
              ? "border-[var(--sf-accent)] text-[var(--sf-accent)]"
              : "border-transparent text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
          }`}
        >
          Plan &amp; Trace {steps.length > 0 ? `(${steps.length})` : ""}
        </button>
        <button
          type="button"
          onClick={() => setCopilotTab("approvals")}
          className={`min-h-[44px] cursor-pointer border-b-2 text-xs font-semibold transition-colors ${
            copilotTab === "approvals"
              ? "border-[var(--sf-accent)] text-[var(--sf-accent)]"
              : "border-transparent text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
          }`}
        >
          Approval Queue{" "}
          {pendingGates.length > 0 && (
            <span className="ml-1 inline-flex items-center rounded-full bg-[var(--sf-warning-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--sf-warning)]">
              {pendingGates.length}
            </span>
          )}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {copilotTab === "trace" ? (
          <div className="space-y-4">
            {runs.length > 1 && (
              <div>
                <label
                  htmlFor="run-selector"
                  className="mb-1 block text-[11px] font-medium text-[var(--sf-ink-secondary)]"
                >
                  Inspect Run History
                </label>
                <select
                  id="run-selector"
                  value={currentRun?.id || ""}
                  onChange={(e) => {
                    const id = e.target.value;
                    activeRunIdRef.current = id;
                    setActiveRunId(id);
                    void loadCopilotState(id);
                  }}
                  className="w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 py-2 text-xs text-[var(--sf-ink)]"
                >
                  {runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      [{r.status}] {r.prompt.slice(0, 48)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!currentRun ? (
              <div className="rounded-[var(--sf-radius)] border border-dashed border-[var(--sf-border-strong)] p-5 text-center">
                <p className="text-sm font-medium text-[var(--sf-ink)]">
                  No agent runs yet
                </p>
                <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
                  Upload a contract, proposal, or bank CSV above to inspect the
                  agent plan and tool calls.
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--sf-ink)]">
                      Decomposed Plan
                    </span>
                    <span className="font-mono-code rounded bg-[var(--sf-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--sf-ink-secondary)] border border-[var(--sf-border)]">
                      {currentRun.mode} | {currentRun.status}
                    </span>
                  </div>
                  {(() => {
                    const fallbackReason = getFallbackNoticeReason(
                      steps,
                      currentRun.mode
                    );
                    if (!fallbackReason) return null;
                    return (
                      <div
                        role="status"
                        className="mt-2 flex items-start gap-2 rounded-md border border-[var(--sf-warning-border)] bg-[var(--sf-warning-soft)] px-2.5 py-2 text-[11px] text-[var(--sf-warning)]"
                      >
                        <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          Fallback active (LOCAL_FALLBACK): {fallbackReason}
                        </span>
                      </div>
                    );
                  })()}
                  <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
                    {currentRun.summary || currentRun.prompt}
                  </p>
                  <ul className="mt-2.5 space-y-1.5">
                    {(currentRun.planJson?.steps || []).map((st) => (
                      <li
                        key={st.id}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-[var(--sf-ink)]">{st.title}</span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                            st.status === "done"
                              ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                              : st.status === "waiting_approval"
                                ? "bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
                                : st.status === "failed"
                                  ? "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                                  : "bg-[var(--sf-surface-subtle)] text-[var(--sf-ink-secondary)]"
                          }`}
                        >
                          {st.status.replace("_", " ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--sf-ink-secondary)]">
                    Execution trace
                  </h3>
                  {steps.map((step) => (
                    <div
                      key={step.id}
                      className={`rounded-[var(--sf-radius)] border p-3 text-xs ${
                        step.status === "WARNING"
                          ? "border-[var(--sf-warning-border)] bg-[var(--sf-warning-soft)]/30"
                          : step.status === "FAILED" || step.status === "ERROR"
                            ? "border-[var(--sf-danger-border)] bg-[var(--sf-danger-soft)]/40"
                            : "border-[var(--sf-border)] bg-[var(--sf-surface)]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono-code text-[11px] font-semibold text-[var(--sf-accent)]">
                            {step.stepType}
                            {step.toolName ? ` | ${step.toolName}` : ""}
                          </span>
                          <p className="mt-0.5 font-medium text-[var(--sf-ink)]">
                            {step.title}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                              step.status === "SUCCESS"
                                ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                                : step.status === "WARNING"
                                  ? "bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
                                  : step.status === "FAILED" || step.status === "ERROR"
                                    ? "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                                    : "bg-[var(--sf-surface-subtle)] text-[var(--sf-ink-secondary)]"
                            }`}
                          >
                            {step.status}
                          </span>
                          <span className="font-mono-code text-[10px] text-[var(--sf-ink-muted)]">
                            {step.durationMs}ms
                          </span>
                        </div>
                      </div>
                      {(step.inputJson || step.outputJson) && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] font-medium text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]">
                            Inspect tool payload
                          </summary>
                          <pre className="font-mono-code mt-1.5 max-h-40 overflow-auto rounded bg-[var(--sf-bg)] p-2 text-[10px] text-[var(--sf-ink)] border border-[var(--sf-border)]">
                            {JSON.stringify(
                              {
                                ...(step.inputJson ? { input: step.inputJson } : {}),
                                ...(step.outputJson ? { output: step.outputJson } : {}),
                              },
                              null,
                              2
                            )}
                          </pre>
                        </details>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {pendingGates.length === 0 ? (
              <div className="rounded-[var(--sf-radius)] border border-dashed border-[var(--sf-border-strong)] p-5 text-center">
                <CheckCircleIcon className="mx-auto h-6 w-6 text-[var(--sf-success)]" />
                <p className="mt-2 text-sm font-medium text-[var(--sf-ink)]">
                  Approval queue is clear
                </p>
                <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
                  Critical actions (saving flagged extractions, issuing invoices,
                  sending follow-ups, and updating paid balances) pause here for
                  your review.
                </p>
              </div>
            ) : (
              pendingGates.map((gate) => (
                <ApprovalGateCard
                  key={gate.id}
                  gate={gate}
                  onResolved={(runId) => {
                    activeRunIdRef.current = runId;
                    setActiveRunId(runId);
                    triggerRefresh();
                  }}
                />
              ))
            )}

            {resolvedGates.length > 0 && (
              <div className="border-t border-[var(--sf-border)] pt-3">
                <button
                  type="button"
                  onClick={() => setShowResolvedGates((v) => !v)}
                  className="min-h-[44px] text-xs font-medium text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
                >
                  {showResolvedGates ? "Hide" : "Show"} resolved gates ({resolvedGates.length})
                </button>
                {showResolvedGates && (
                  <div className="mt-2 space-y-2">
                    {resolvedGates.slice(0, 10).map((g) => (
                      <div
                        key={g.id}
                        className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-bg)] p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[var(--sf-ink)]">
                            {g.title}
                          </span>
                          <span
                            className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold ${
                              g.status === "APPROVED"
                                ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                                : "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                            }`}
                          >
                            {g.status}
                          </span>
                        </div>
                        <p className="font-mono-code text-[10px] text-[var(--sf-ink-muted)]">
                          {g.gateType.replace(/_/g, " ")}
                          {g.resolvedAt ? ` | ${formatDate(g.resolvedAt)}` : ""}
                        </p>
                        {g.decisionNotes && (
                          <p className="text-[11px] text-[var(--sf-ink-secondary)]">
                            Note: {g.decisionNotes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ApprovalGateCard({
  gate,
  onResolved,
}: {
  gate: ApprovalGateRow;
  onResolved: (runId: string) => void | Promise<void>;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState("");
  const [validationErrors, setValidationErrors] = useState<ValidationIssue[]>(
    gate.validationIssuesJson || []
  );

  const [projectDraft, setProjectDraft] = useState<ProjectBudgetDraft | null>(() => {
    if (gate.gateType !== "SAVE_VALIDATED_PROJECT") return null;
    return JSON.parse(JSON.stringify(gate.payloadJson)) as ProjectBudgetDraft;
  });
  const [saveBusinessProfile, setSaveBusinessProfile] = useState(false);

  const [invoiceDueDate, setInvoiceDueDate] = useState(
    String(gate.payloadJson.dueDate || "")
  );
  const [invoiceNotes, setInvoiceNotes] = useState(
    String(gate.payloadJson.notes || "")
  );

  const [followupToEmail, setFollowupToEmail] = useState(
    String(gate.payloadJson.toEmail || "")
  );
  const [followupTier, setFollowupTier] = useState<FollowupTier>(
    gate.payloadJson.tier === "T_MINUS_3" ||
      gate.payloadJson.tier === "T_PLUS_7"
      ? gate.payloadJson.tier
      : "T_PLUS_3"
  );
  const [followupLanguage, setFollowupLanguage] = useState<FollowupLanguage>(
    gate.payloadJson.language === "ID" ? "ID" : "EN"
  );
  const [followupSubject, setFollowupSubject] = useState(
    String(gate.payloadJson.subject || "")
  );
  const [followupBody, setFollowupBody] = useState(
    String(gate.payloadJson.body || "")
  );
  const recentSentByTier =
    (gate.payloadJson.recentSentByTier as Partial<Record<FollowupTier, string>> | undefined) ||
    {};
  const activeDuplicateSentAt = recentSentByTier[followupTier] || null;

  function regenerateFollowup(nextTier: FollowupTier, nextLang: FollowupLanguage) {
    setFollowupTier(nextTier);
    setFollowupLanguage(nextLang);
    const tpl = buildFollowupTemplate({
      tier: nextTier,
      language: nextLang,
      invoiceNumber: String(gate.payloadJson.invoiceNumber || ""),
      clientName: String(gate.payloadJson.clientName || ""),
      picName: String(gate.payloadJson.picName || ""),
      balanceDue: Number(gate.payloadJson.balanceDue || 0),
      dueDate: String(gate.payloadJson.dueDate || ""),
      paymentLinkUrl: String(gate.payloadJson.paymentLinkUrl || ""),
      pdfUrl: String(gate.payloadJson.pdfUrl || ""),
      businessName: String(gate.payloadJson.businessName || "Billing Team"),
      bankName: String(gate.payloadJson.bankName || ""),
      bankAccountNumber: String(gate.payloadJson.bankAccountNumber || ""),
      bankAccountHolder: String(gate.payloadJson.bankAccountHolder || ""),
    });
    setFollowupSubject(tpl.subject);
    setFollowupBody(tpl.body);
  }

  const [reconRows, setReconRows] = useState<
    Array<ReconciliationMatch & { include: boolean }>
  >(() => {
    if (gate.gateType !== "APPLY_RECONCILIATION") return [];
    const list = (gate.payloadJson.matches as ReconciliationMatch[]) || [];
    return list.map((m) => ({
      ...m,
      include: Boolean(m.matchedInvoiceId),
    }));
  });
  const reconOpenInvoices =
    gate.gateType === "APPLY_RECONCILIATION"
      ? ((gate.payloadJson.openInvoices as Array<{
          id: string;
          invoiceNumber: string;
          clientName: string;
          remaining: number;
        }>) || [])
      : [];

  function recalculateTotalsFromItems() {
    if (!projectDraft) return;
    const itemsWithLineTotal = projectDraft.items.map((it) => ({
      ...it,
      lineTotal: Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0)),
    }));
    const sub = itemsWithLineTotal.reduce((acc, it) => acc + it.lineTotal, 0);
    const disc = Math.max(0, Math.round(Number(projectDraft.discountAmount || 0)));
    const taxR = Math.round(Number(projectDraft.taxRatePercent ?? 11));
    const taxA = Math.round((Math.max(0, sub - disc) * taxR) / 100);
    setProjectDraft({
      ...projectDraft,
      items: itemsWithLineTotal,
      statedSubtotal: sub,
      statedTotal: Math.max(0, sub - disc) + taxA,
    });
  }

  async function submitDecision(action: "APPROVE" | "REJECT") {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      let editedPayload: Record<string, unknown> | undefined;

      if (action === "APPROVE" && gate.gateType === "SAVE_VALIDATED_PROJECT" && projectDraft) {
        // Preserve statedSubtotal/statedTotal as-is so validation catches unacknowledged mismatches
        editedPayload = {
          ...projectDraft,
          saveBusinessProfile,
        };
      } else if (action === "APPROVE" && gate.gateType === "ISSUE_AND_SEND_INVOICE") {
        editedPayload = {
          ...gate.payloadJson,
          dueDate: invoiceDueDate,
          notes: invoiceNotes,
        };
      } else if (action === "APPROVE" && gate.gateType === "SEND_FOLLOWUP") {
        editedPayload = {
          ...gate.payloadJson,
          toEmail: followupToEmail,
          tier: followupTier,
          language: followupLanguage,
          subject: followupSubject,
          body: followupBody,
        };
      } else if (action === "APPROVE" && gate.gateType === "APPLY_RECONCILIATION") {
        editedPayload = {
          ...gate.payloadJson,
          matches: reconRows,
        };
      }

      const res = await fetch(`/api/approvals/${gate.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          editedPayload,
          decisionNotes: decisionNotes.trim() || undefined,
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        validation?: { errors: ValidationIssue[]; warnings: ValidationIssue[] };
      };

      if (!res.ok) {
        if (data.validation) {
          setValidationErrors([...data.validation.errors, ...data.validation.warnings]);
        }
        throw new Error(data.error || "Could not resolve approval gate.");
      }

      await onResolved(gate.runId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Resolution failed.");
    } finally {
      setSubmitting(false);
    }
  }

  const pctSum = projectDraft
    ? projectDraft.milestones.reduce((acc, m) => acc + Number(m.percentage || 0), 0)
    : 0;
  const computedSub = projectDraft
    ? projectDraft.items.reduce(
        (acc, it) => acc + Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0)),
        0
      )
    : 0;
  const taxRate = projectDraft ? Number(projectDraft.taxRatePercent ?? 11) : 11;
  const discount = projectDraft ? Number(projectDraft.discountAmount || 0) : 0;
  const computedTotal =
    computedSub - discount + Math.round(((computedSub - discount) * taxRate) / 100);

  return (
    <div className="rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span
            className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
              gate.severity === "CRITICAL"
                ? "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                : gate.severity === "WARNING"
                  ? "bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
                  : "bg-[var(--sf-accent-soft)] text-[var(--sf-accent)]"
            }`}
          >
            {gate.gateType.replace(/_/g, " ")}
          </span>
          <h3 className="mt-1.5 text-sm font-semibold text-[var(--sf-ink)]">
            {gate.title}
          </h3>
          <p className="mt-1 text-xs text-[var(--sf-ink-secondary)]">
            {gate.description}
          </p>
        </div>
      </div>

      {(() => {
        const visibleIssues =
          gate.gateType === "SEND_FOLLOWUP"
            ? validationErrors.filter((i) => i.code !== "DUPLICATE_FOLLOWUP_24H")
            : validationErrors;
        if (visibleIssues.length === 0) return null;
        return (
          <ul className="mt-3 space-y-1.5">
            {visibleIssues.map((issue, idx) => (
              <li
                key={`${issue.code}-${idx}`}
                className={`flex items-start gap-2 rounded-md px-2.5 py-2 text-xs ${
                  issue.severity === "error"
                    ? "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                    : "bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
                }`}
              >
                <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{issue.message}</span>
              </li>
            ))}
          </ul>
        );
      })()}

      {gate.gateType === "SAVE_VALIDATED_PROJECT" && projectDraft && (
        <div className="mt-3 space-y-3 border-t border-[var(--sf-border)] pt-3 text-xs">
          {projectDraft.rawExtractedText && (
            <details className="rounded border border-[var(--sf-border)] bg-[var(--sf-bg)] px-2.5 py-2">
              <summary className="cursor-pointer text-[11px] font-medium text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]">
                Extracted source text preview
                {projectDraft.sourceDocName ? ` (${projectDraft.sourceDocName})` : ""}
              </summary>
              <pre className="font-mono-code mt-2 max-h-36 overflow-auto whitespace-pre-wrap text-[10px] text-[var(--sf-ink)]">
                {projectDraft.rawExtractedText}
              </pre>
            </details>
          )}

          {projectDraft.duplicateMatch && (
            <fieldset className="rounded border border-[var(--sf-warning-border)] bg-[var(--sf-warning-soft)] p-2.5 text-[11px] text-[var(--sf-warning)]">
              <legend className="font-semibold">
                Duplicate client match: {projectDraft.duplicateMatch.companyName}
              </legend>
              <div className="mt-1 space-y-1">
                <label className="flex cursor-pointer items-center gap-2 text-[var(--sf-ink)]">
                  <input
                    type="radio"
                    name={`dup-${gate.id}`}
                    checked={projectDraft.createSeparateClient !== true}
                    onChange={() =>
                      setProjectDraft({
                        ...projectDraft,
                        createSeparateClient: false,
                        existingClientId: projectDraft.duplicateMatch!.id,
                      })
                    }
                  />
                  <span>Link project to existing client</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[var(--sf-ink)]">
                  <input
                    type="radio"
                    name={`dup-${gate.id}`}
                    checked={projectDraft.createSeparateClient === true}
                    onChange={() =>
                      setProjectDraft({
                        ...projectDraft,
                        createSeparateClient: true,
                        existingClientId: null,
                      })
                    }
                  />
                  <span>Create a separate new client record</span>
                </label>
              </div>
            </fieldset>
          )}

          {projectDraft.businessProfileCandidate && (
            <div className="rounded border border-[var(--sf-border)] bg-[var(--sf-accent-soft)] p-2.5 space-y-2">
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-[var(--sf-accent)]">
                <input
                  type="checkbox"
                  checked={saveBusinessProfile}
                  onChange={(e) => setSaveBusinessProfile(e.target.checked)}
                />
                <span>Also save detected Business Profile to Settings</span>
              </label>
              {saveBusinessProfile && (
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    placeholder="Business Name"
                    value={projectDraft.businessProfileCandidate.businessName || ""}
                    onChange={(e) =>
                      setProjectDraft({
                        ...projectDraft,
                        businessProfileCandidate: {
                          ...projectDraft.businessProfileCandidate,
                          businessName: e.target.value,
                        },
                      })
                    }
                    className="col-span-2 rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-xs"
                  />
                  <input
                    type="email"
                    placeholder="Business Email"
                    value={projectDraft.businessProfileCandidate.email || ""}
                    onChange={(e) =>
                      setProjectDraft({
                        ...projectDraft,
                        businessProfileCandidate: {
                          ...projectDraft.businessProfileCandidate,
                          email: e.target.value,
                        },
                      })
                    }
                    className="col-span-2 rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Bank Name"
                    value={projectDraft.businessProfileCandidate.bankName || ""}
                    onChange={(e) =>
                      setProjectDraft({
                        ...projectDraft,
                        businessProfileCandidate: {
                          ...projectDraft.businessProfileCandidate,
                          bankName: e.target.value,
                        },
                      })
                    }
                    className="rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Account Number"
                    value={projectDraft.businessProfileCandidate.bankAccountNumber || ""}
                    onChange={(e) =>
                      setProjectDraft({
                        ...projectDraft,
                        businessProfileCandidate: {
                          ...projectDraft.businessProfileCandidate,
                          bankAccountNumber: e.target.value,
                        },
                      })
                    }
                    className="rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-xs font-mono-code"
                  />
                  <input
                    type="text"
                    placeholder="Account Holder"
                    value={projectDraft.businessProfileCandidate.bankAccountHolder || ""}
                    onChange={(e) =>
                      setProjectDraft({
                        ...projectDraft,
                        businessProfileCandidate: {
                          ...projectDraft.businessProfileCandidate,
                          bankAccountHolder: e.target.value,
                        },
                      })
                    }
                    className="col-span-2 rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-xs"
                  />
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2">
            <label className="block">
              <span className="font-medium text-[var(--sf-ink-secondary)]">
                Project Title
              </span>
              <input
                type="text"
                value={projectDraft.projectTitle}
                onChange={(e) =>
                  setProjectDraft({ ...projectDraft, projectTitle: e.target.value })
                }
                className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
              />
            </label>
            <label className="block">
              <span className="font-medium text-[var(--sf-ink-secondary)]">
                Scope / Description
              </span>
              <input
                type="text"
                value={projectDraft.description || ""}
                onChange={(e) =>
                  setProjectDraft({ ...projectDraft, description: e.target.value })
                }
                className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Client Company
                </span>
                <input
                  type="text"
                  value={projectDraft.client.companyName}
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      client: { ...projectDraft.client, companyName: e.target.value },
                    })
                  }
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  PIC Name
                </span>
                <input
                  type="text"
                  value={projectDraft.client.picName}
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      client: { ...projectDraft.client, picName: e.target.value },
                    })
                  }
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Billing Email
                </span>
                <input
                  type="email"
                  value={projectDraft.client.billingEmail}
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      client: { ...projectDraft.client, billingEmail: e.target.value },
                    })
                  }
                  placeholder="billing@client-domain.com"
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Phone / WhatsApp
                </span>
                <input
                  type="text"
                  value={projectDraft.client.phone || ""}
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      client: { ...projectDraft.client, phone: e.target.value },
                    })
                  }
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
                />
              </label>
            </div>
            <label className="block">
              <span className="font-medium text-[var(--sf-ink-secondary)]">
                Client Address
              </span>
              <input
                type="text"
                value={projectDraft.client.address || ""}
                onChange={(e) =>
                  setProjectDraft({
                    ...projectDraft,
                    client: { ...projectDraft.client, address: e.target.value },
                  })
                }
                className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
              />
            </label>
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
              <span className="font-semibold text-[var(--sf-ink)]">
                RAB Line Items
              </span>
              <button
                type="button"
                onClick={() =>
                  setProjectDraft({
                    ...projectDraft,
                    items: [
                      ...projectDraft.items,
                      { name: "", quantity: 1, unit: "unit", unitPrice: 0 },
                    ],
                  })
                }
                className="cursor-pointer font-semibold text-[var(--sf-accent)] hover:underline"
              >
                + Add Item
              </button>
            </div>
            <div className="space-y-1.5">
              {projectDraft.items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1">
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => {
                      const next = [...projectDraft.items];
                      next[idx] = { ...next[idx], name: e.target.value };
                      setProjectDraft({ ...projectDraft, items: next });
                    }}
                    placeholder="Item name"
                    aria-label={`Item ${idx + 1} name`}
                    className="col-span-4 rounded border border-[var(--sf-border-strong)] px-1.5 py-1 text-[11px]"
                  />
                  <input
                    type="number"
                    min={1}
                    value={item.quantity}
                    onChange={(e) => {
                      const next = [...projectDraft.items];
                      const qty = Number(e.target.value) || 0;
                      next[idx] = {
                        ...next[idx],
                        quantity: qty,
                        lineTotal: undefined,
                      };
                      setProjectDraft({ ...projectDraft, items: next });
                    }}
                    aria-label={`Item ${idx + 1} quantity`}
                    className="col-span-2 rounded border border-[var(--sf-border-strong)] px-1.5 py-1 text-[11px] tabular-nums"
                  />
                  <input
                    type="text"
                    value={item.unit || "unit"}
                    onChange={(e) => {
                      const next = [...projectDraft.items];
                      next[idx] = { ...next[idx], unit: e.target.value };
                      setProjectDraft({ ...projectDraft, items: next });
                    }}
                    aria-label={`Item ${idx + 1} unit`}
                    className="col-span-2 rounded border border-[var(--sf-border-strong)] px-1.5 py-1 text-[11px]"
                  />
                  <input
                    type="number"
                    min={0}
                    value={item.unitPrice}
                    onChange={(e) => {
                      const next = [...projectDraft.items];
                      next[idx] = {
                        ...next[idx],
                        unitPrice: Number(e.target.value) || 0,
                        lineTotal: undefined,
                      };
                      setProjectDraft({ ...projectDraft, items: next });
                    }}
                    aria-label={`Item ${idx + 1} unit price`}
                    className="col-span-3 rounded border border-[var(--sf-border-strong)] px-1.5 py-1 text-[11px] tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label={`Remove item ${idx + 1}`}
                    onClick={() =>
                      setProjectDraft({
                        ...projectDraft,
                        items: projectDraft.items.filter((_, i) => i !== idx),
                      })
                    }
                    className="col-span-1 cursor-pointer rounded border border-[var(--sf-border)] text-[11px] text-[var(--sf-ink-muted)] hover:text-[var(--sf-danger)]"
                  >
                    x
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded border border-[var(--sf-border)] bg-[var(--sf-bg)] p-2.5 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-[var(--sf-ink-secondary)]">
                  Discount (IDR)
                </span>
                <input
                  type="number"
                  min={0}
                  value={projectDraft.discountAmount || 0}
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      discountAmount: Number(e.target.value) || 0,
                    })
                  }
                  className="mt-0.5 w-full rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-[11px] tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--sf-ink-secondary)]">
                  Tax / PPN (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={projectDraft.taxRatePercent ?? 11}
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      taxRatePercent: Number(e.target.value) || 0,
                    })
                  }
                  className="mt-0.5 w-full rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-[11px] tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--sf-ink-secondary)]">
                  Stated Subtotal
                </span>
                <input
                  type="number"
                  value={projectDraft.statedSubtotal ?? ""}
                  placeholder="Optional"
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      statedSubtotal: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  className="mt-0.5 w-full rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-[11px] tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[var(--sf-ink-secondary)]">
                  Stated Total
                </span>
                <input
                  type="number"
                  value={projectDraft.statedTotal ?? ""}
                  placeholder="Optional"
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      statedTotal: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  className="mt-0.5 w-full rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-[11px] tabular-nums"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="tabular-nums text-[var(--sf-ink-secondary)]">
                Computed: {formatIDR(computedSub)} | Total: {formatIDR(computedTotal)}
              </span>
              <button
                type="button"
                onClick={recalculateTotalsFromItems}
                className="min-h-[44px] whitespace-nowrap rounded border border-[var(--sf-accent)] bg-[var(--sf-surface)] px-2.5 text-[11px] font-semibold text-[var(--sf-accent)] hover:bg-[var(--sf-accent-soft)]"
              >
                Recalculate Totals
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
              <span className="font-semibold text-[var(--sf-ink)]">
                Payment Terms (Termin)
              </span>
              <div className="flex items-center gap-2">
                <span
                  className={`tabular-nums rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                    pctSum === 100
                      ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                      : "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                  }`}
                >
                  Sum: {pctSum}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setProjectDraft({
                      ...projectDraft,
                      milestones: [
                        ...projectDraft.milestones,
                        { name: "", percentage: 0, dueDate: "" },
                      ],
                    })
                  }
                  className="cursor-pointer font-semibold text-[var(--sf-accent)] hover:underline"
                >
                  + Add
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              {projectDraft.milestones.map((ms, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1">
                  <input
                    type="text"
                    value={ms.name}
                    placeholder="Term name"
                    aria-label={`Milestone ${idx + 1} name`}
                    onChange={(e) => {
                      const next = [...projectDraft.milestones];
                      next[idx] = { ...next[idx], name: e.target.value };
                      setProjectDraft({ ...projectDraft, milestones: next });
                    }}
                    className="col-span-4 rounded border border-[var(--sf-border-strong)] px-1.5 py-1 text-[11px]"
                  />
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={ms.percentage}
                    onChange={(e) => {
                      const next = [...projectDraft.milestones];
                      next[idx] = {
                        ...next[idx],
                        percentage: Number(e.target.value) || 0,
                      };
                      setProjectDraft({ ...projectDraft, milestones: next });
                    }}
                    aria-label={`Milestone ${idx + 1} percentage`}
                    className="col-span-2 rounded border border-[var(--sf-border-strong)] px-1.5 py-1 text-[11px] tabular-nums"
                  />
                  <input
                    type="date"
                    value={ms.dueDate}
                    onChange={(e) => {
                      const next = [...projectDraft.milestones];
                      next[idx] = { ...next[idx], dueDate: e.target.value };
                      setProjectDraft({ ...projectDraft, milestones: next });
                    }}
                    aria-label={`Milestone ${idx + 1} due date`}
                    className="col-span-5 rounded border border-[var(--sf-border-strong)] px-1.5 py-1 text-[11px]"
                  />
                  <button
                    type="button"
                    aria-label={`Remove milestone ${idx + 1}`}
                    onClick={() =>
                      setProjectDraft({
                        ...projectDraft,
                        milestones: projectDraft.milestones.filter((_, i) => i !== idx),
                      })
                    }
                    className="col-span-1 cursor-pointer rounded border border-[var(--sf-border)] text-[11px] text-[var(--sf-ink-muted)] hover:text-[var(--sf-danger)]"
                  >
                    x
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {gate.gateType === "ISSUE_AND_SEND_INVOICE" && (
        <div className="mt-3 space-y-2.5 border-t border-[var(--sf-border)] pt-3 text-xs">
          <dl className="space-y-1.5 rounded bg-[var(--sf-bg)] p-3 border border-[var(--sf-border)]">
            <div className="flex justify-between">
              <dt className="text-[var(--sf-ink-secondary)]">Client</dt>
              <dd className="font-medium text-[var(--sf-ink)]">
                {String(gate.payloadJson.clientName || "")}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--sf-ink-secondary)]">Term</dt>
              <dd className="font-medium text-[var(--sf-ink)]">
                {String(gate.payloadJson.milestoneName || "")} (
                {String(gate.payloadJson.milestonePercentage || 0)}%)
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--sf-ink-secondary)]">Total Billed</dt>
              <dd className="tabular-nums font-semibold text-[var(--sf-ink)]">
                {formatIDR(Number(gate.payloadJson.totalAmount || 0))}
              </dd>
            </div>
          </dl>
          <label className="block">
            <span className="font-medium text-[var(--sf-ink-secondary)]">
              Due Date
            </span>
            <input
              type="date"
              value={invoiceDueDate}
              onChange={(e) => setInvoiceDueDate(e.target.value)}
              className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
            />
          </label>
          <label className="block">
            <span className="font-medium text-[var(--sf-ink-secondary)]">
              Billing Notes / Reference
            </span>
            <input
              type="text"
              value={invoiceNotes}
              onChange={(e) => setInvoiceNotes(e.target.value)}
              className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
            />
          </label>
        </div>
      )}

      {gate.gateType === "SEND_FOLLOWUP" && (
        <div className="mt-3 space-y-2.5 border-t border-[var(--sf-border)] pt-3 text-xs">
          {activeDuplicateSentAt && (
            <div className="flex items-start gap-2 rounded-md bg-[var(--sf-warning-soft)] px-2.5 py-2 text-xs text-[var(--sf-warning)]">
              <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                A {followupTier.replace(/_/g, " ")} reminder was already sent within
                24 hours ({activeDuplicateSentAt.slice(0, 16).replace("T", " ")} UTC).
              </span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="font-medium text-[var(--sf-ink-secondary)]">
                Tier
              </span>
              <select
                value={followupTier}
                onChange={(e) =>
                  regenerateFollowup(e.target.value as FollowupTier, followupLanguage)
                }
                className="mt-1 w-full rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1.5 text-xs"
              >
                <option value="T_MINUS_3">T-3 (Upcoming)</option>
                <option value="T_PLUS_3">T+3 (Overdue)</option>
                <option value="T_PLUS_7">T+7 (Escalation)</option>
              </select>
            </label>
            <div>
              <span className="block font-medium text-[var(--sf-ink-secondary)]">
                Language / Tone
              </span>
              <div className="mt-1 grid grid-cols-2 gap-1">
                {(["EN", "ID"] as FollowupLanguage[]).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => regenerateFollowup(followupTier, lang)}
                    className={`min-h-[44px] rounded border text-xs font-semibold transition-colors ${
                      followupLanguage === lang
                        ? "border-[var(--sf-navy)] bg-[var(--sf-navy)] text-white"
                        : "border-[var(--sf-border-strong)] bg-[var(--sf-surface)] text-[var(--sf-ink-secondary)] hover:text-[var(--sf-ink)]"
                    }`}
                  >
                    {lang === "EN" ? "English" : "Indonesia"}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <label className="block">
            <span className="font-medium text-[var(--sf-ink-secondary)]">
              Recipient Email
            </span>
            <input
              type="email"
              value={followupToEmail}
              onChange={(e) => setFollowupToEmail(e.target.value)}
              className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
            />
          </label>
          <label className="block">
            <span className="font-medium text-[var(--sf-ink-secondary)]">
              Subject
            </span>
            <input
              type="text"
              value={followupSubject}
              onChange={(e) => setFollowupSubject(e.target.value)}
              className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
            />
          </label>
          <label className="block">
            <span className="font-medium text-[var(--sf-ink-secondary)]">
              Message Body
            </span>
            <textarea
              rows={6}
              value={followupBody}
              onChange={(e) => setFollowupBody(e.target.value)}
              className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-2.5 py-1.5 text-xs"
            />
          </label>
        </div>
      )}

      {gate.gateType === "APPLY_RECONCILIATION" && (
        <div className="mt-3 space-y-2 border-t border-[var(--sf-border)] pt-3 text-xs">
          {Number(gate.payloadJson.skippedDuplicates || 0) > 0 && (
            <p className="rounded bg-[var(--sf-bg)] px-2.5 py-1.5 text-[11px] text-[var(--sf-ink-secondary)] border border-[var(--sf-border)]">
              Skipped {String(gate.payloadJson.skippedDuplicates)} duplicate CSV row(s) already in ledger.
            </p>
          )}
          {reconRows.map((m, idx) => {
            const disc = m.matchedInvoiceId ? m.amount - m.invoiceRemainingBefore : 0;
            const liveStatus = !m.matchedInvoiceId
              ? "UNMATCHED"
              : disc === 0
                ? "EXACT_MATCH"
                : disc < 0
                  ? "PARTIAL_MATCH"
                  : "OVERPAYMENT";
            return (
              <div
                key={m.transactionId || idx}
                className="rounded border border-[var(--sf-border)] bg-[var(--sf-bg)] p-2.5 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 font-semibold text-[var(--sf-ink)]">
                    <input
                      type="checkbox"
                      checked={m.include && Boolean(m.matchedInvoiceId)}
                      disabled={!m.matchedInvoiceId}
                      onChange={(e) => {
                        const next = [...reconRows];
                        next[idx] = { ...next[idx], include: e.target.checked };
                        setReconRows(next);
                      }}
                    />
                    <span className="truncate max-w-[140px]">
                      {m.senderName || m.externalRef}
                    </span>
                  </label>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      liveStatus === "EXACT_MATCH"
                        ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                        : liveStatus === "UNMATCHED"
                          ? "bg-[var(--sf-surface-subtle)] text-[var(--sf-ink-secondary)]"
                          : "bg-[var(--sf-warning-soft)] text-[var(--sf-warning)]"
                    }`}
                  >
                    {liveStatus.replace("_", " ")}
                  </span>
                </div>
                <p className="tabular-nums text-[11px] text-[var(--sf-ink-secondary)]">
                  Incoming: {formatIDR(m.amount)}
                  {m.matchedInvoiceId
                    ? ` | Balance: ${formatIDR(m.invoiceRemainingBefore)}${
                        disc > 0
                          ? ` | Overpaid by ${formatIDR(disc)}`
                          : disc < 0
                            ? ` | Short by ${formatIDR(Math.abs(disc))}`
                            : ""
                      }`
                    : ""}
                </p>
                {reconOpenInvoices.length > 0 && (
                  <label className="block">
                    <span className="sr-only">Assign invoice for {m.senderName}</span>
                    <select
                      value={m.matchedInvoiceId || ""}
                      onChange={(e) => {
                        const invId = e.target.value;
                        const picked = reconOpenInvoices.find((o) => o.id === invId);
                        const next = [...reconRows];
                        if (!picked) {
                          next[idx] = {
                            ...next[idx],
                            matchedInvoiceId: null,
                            matchedInvoiceNumber: null,
                            matchedClientName: null,
                            invoiceRemainingBefore: 0,
                            discrepancyAmount: 0,
                            reconciliationStatus: "UNMATCHED",
                            include: false,
                          };
                        } else {
                          const newDisc = next[idx].amount - picked.remaining;
                          next[idx] = {
                            ...next[idx],
                            matchedInvoiceId: picked.id,
                            matchedInvoiceNumber: picked.invoiceNumber,
                            matchedClientName: picked.clientName,
                            invoiceRemainingBefore: picked.remaining,
                            discrepancyAmount: newDisc,
                            reconciliationStatus:
                              newDisc === 0
                                ? "EXACT_MATCH"
                                : newDisc < 0
                                  ? "PARTIAL_MATCH"
                                  : "OVERPAYMENT",
                            include: true,
                          };
                        }
                        setReconRows(next);
                      }}
                      className="w-full rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2 py-1 text-[11px]"
                    >
                      <option value="">Unassigned (skip row)</option>
                      {reconOpenInvoices.map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.invoiceNumber} - {inv.clientName} ({formatIDR(inv.remaining)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            );
          })}
        </div>
      )}

      {errorMsg && (
        <p
          role="alert"
          className="mt-3 rounded bg-[var(--sf-danger-soft)] px-3 py-2 text-xs text-[var(--sf-danger)]"
        >
          {errorMsg}
        </p>
      )}

      <label className="mt-3 block text-xs">
        <span className="font-medium text-[var(--sf-ink-secondary)]">
          Decision Notes (optional)
        </span>
        <input
          type="text"
          value={decisionNotes}
          onChange={(e) => setDecisionNotes(e.target.value)}
          placeholder="Optional reason or audit note..."
          className="mt-1 w-full rounded border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-2.5 py-1.5 text-xs"
        />
      </label>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={
            submitting ||
            (gate.gateType === "APPLY_RECONCILIATION" &&
              !reconRows.some((r) => r.include && Boolean(r.matchedInvoiceId)))
          }
          onClick={() => submitDecision("APPROVE")}
          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[var(--sf-radius)] bg-[var(--sf-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--sf-accent-hover)] disabled:opacity-60"
        >
          {submitting
            ? "Applying..."
            : gate.gateType === "SAVE_VALIDATED_PROJECT"
              ? "Validate & Approve"
              : "Approve & Execute"}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => submitDecision("REJECT")}
          className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-3 text-xs font-medium text-[var(--sf-ink-secondary)] hover:bg-[var(--sf-surface-subtle)] disabled:opacity-60"
        >
          Reject
        </button>
      </div>
    </div>
  );
}
