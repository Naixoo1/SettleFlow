# Interface Contracts: REST API, Agent Tools & Approval Gates

**Source of Truth**: `src/app/api/**`, `src/lib/agent/tools.ts`, `src/lib/agent/orchestrator.ts`

---

## 1. REST API Route Contracts (`src/app/api/`)

All routes ensure schema readiness via `ensureDbReady()` before querying and return JSON error bodies `{ error: string, ... }` on failure.

### Workspace & Configuration

| Method & Path | Request | Response (`200`/`201`) | Errors |
| :--- | :--- | :--- | :--- |
| `POST /api/workspace/access` | Empty body | `{ ok: true }` + sets `settleflow_session=active` cookie (7 days, `SameSite=Lax`) | `500` |
| `POST /api/workspace/clear` | Empty body | `{ ok: true }` after deleting all rows across all 11 tables in FK-safe order | `500` |
| `GET /api/dashboard` | Query: none | `{ kpis, statusCounts, pendingGates (max 6), recentInvoices (max 8), recentRuns (max 5), profile, integrations: { dbDriver, supabaseConfigured, aiMode, aiLabel, paymentMode, paymentLabel, emailMode, emailLabel, profileConfigured } }` | `500` |
| `GET /api/profile` | None | `{ profile: BusinessProfile \| null }` | `500` |
| `PUT /api/profile` | JSON: `{ businessName, email, bankName, bankAccountNumber, bankAccountHolder, invoicePrefix, nextInvoiceSeq, taxEnabled, taxRatePercent, address? }` | `{ profile: BusinessProfile }` | `400` (Zod), `422` (`validation`), `500` |

### Clients & Projects

| Method & Path | Request | Response (`200`/`201`) | Errors |
| :--- | :--- | :--- | :--- |
| `GET /api/clients` | None | `{ clients: Array<Client & { projectCount, invoiceCount }> }` | `500` |
| `POST /api/clients` | JSON: `{ companyName, picName, billingEmail, phone?, address?, allowDuplicate? }` | `201 { id, ok: true }` | `400`, `409` (`duplicateMatch`), `422` (`validation`), `500` |
| `GET /api/projects` | None | `{ projects: Array<Project & { client, items, milestones: Array<Milestone & { linkedInvoice }> }> }` | `500` |
| `POST /api/projects` | JSON: `{ existingClientId?, client, projectTitle, description?, items[], discountAmount?, taxRatePercent?, milestones[] }` | `201 { id, ok: true }` | `400`, `422` (`validation`), `500` |
| `GET /api/projects/[id]` | Path param `id` | `{ project: Project & { client, items, milestones, invoices } }` | `404`, `500` |

### Invoices & PDF Stream

| Method & Path | Request | Response (`200`) | Errors |
| :--- | :--- | :--- | :--- |
| `GET /api/invoices` | None | `{ invoices: Array<Invoice & { effectiveStatus, balanceDue, followupTier, daysDelta, client, project, milestone }> }` | `500` |
| `GET /api/invoices/[id]` | Path param `id` | `{ invoice: Invoice & { effectiveStatus, balanceDue, profile, client, project, milestone, items } }` | `404`, `500` |
| `GET /api/invoices/[id]/pdf` | Path param `id` | Binary stream (`Content-Type: application/pdf`, `Content-Disposition: inline; filename="<num>.pdf"`, `Cache-Control: no-store`) | `404`, `500` |

### Reconciliation, Webhooks & Communications

| Method & Path | Request | Response (`200`/`201`) | Errors |
| :--- | :--- | :--- | :--- |
| `GET /api/templates/bank-csv` | None | Blank CSV template header (`date,sender_name,description,amount,reference\n`) | None |
| `GET /api/transactions` | None | `{ transactions: Array<BankTransaction & { matchedInvoiceNumber }> }` | `500` |
| `POST /api/transactions/upload-csv` | `multipart/form-data` (`file`, `csvText`, `reconcile`) or JSON `{ csvText, reconcile? }` | When `reconcile !== false`: `201 { ok: true, runResult }`. When `reconcile === false`: `200 { ok: true, insertedCount, warnings }` | `400`, `422`, `500` |
| `POST /api/webhooks/payment` | JSON: `{ invoiceId?, order_id?, external_id?, amount?, gross_amount?, paymentMethod?, senderName?, provider? }` | `201 { ok: true, transactionId, runId, gateId, reconciliationStatus, discrepancyAmount }` (always creates a `PENDING` `APPLY_RECONCILIATION` gate) | `400`, `404`, `500` |
| `GET /api/communications` | None | `{ communications: Array<Communication & { clientName, invoiceNumber }> }` | `500` |

### Agent Orchestration & Approval Gates

| Method & Path | Request | Response (`200`/`201`) | Errors |
| :--- | :--- | :--- | :--- |
| `POST /api/agent/run` | `multipart/form-data` (`prompt`, optional `file`, optional `rawText`) or JSON `{ prompt, rawText?, fileName? }` | `201 { run, steps, gates }` | `400`, `500` |
| `GET /api/agent/runs` | None | `{ runs: AgentRun[] }` (latest 20) | `500` |
| `GET /api/agent/runs/[id]` | Path param `id` | `{ run, steps, gates }` | `404`, `500` |
| `GET /api/approvals` | Optional query `?status=PENDING\|APPROVED\|REJECTED` | `{ gates: ApprovalGate[] }` | `500` |
| `POST /api/approvals/[id]/resolve` | JSON: `{ action: "APPROVE" \| "REJECT", editedPayload?, decisionNotes? }` | `200 { ok: true, gate, run }` | `400` (already resolved / bad body), `404`, `422` (validation errors remain on edited project draft), `500` |

---

## 2. Gemini Function Calling Tool Contracts (`src/lib/agent/tools.ts`)

| Tool Name | Parameters | Execution Behavior & Output |
| :--- | :--- | :--- |
| `extract_contract_document` | `{ useAttachedSource: boolean }` | Runs `extractStructuredProjectFromDocument()` via Gemini multimodal (`inlineData` PDF/image) or heuristic fallback. Preserves raw stated totals so validation catches errors. |
| `check_client_duplicate` | `{ companyName: string, billingEmail?: string }` | Queries `clients` table using normalized name/email matching. Returns `{ duplicateFound, duplicateMatch, existingClientsCount }`. |
| `validate_project_budget` | `{ draftJson: string }` | Runs `validateProjectAndBudget()` against `todayISODate()` and existing clients. Returns `{ valid, errors, warnings, computed }`. |
| `propose_project_save` | `{ draftJson: string }` | Inserts `PENDING` `SAVE_VALIDATED_PROJECT` gate with `validationIssuesJson`. Severity is `CRITICAL` if errors exist, `WARNING` if warnings only, `INFO` if clean. |
| `find_billable_milestones` | `{ projectId?: string }` | Returns `PENDING` milestones that pass `validateInvoiceCreation()` (no duplicate non-cancelled invoice). |
| `prepare_invoice_draft` | `{ milestoneId: string }` | Computes milestone subtotal/tax/total ratio, previews next sequential invoice number, inserts `PENDING` `ISSUE_AND_SEND_INVOICE` gate. |
| `scan_overdue_and_upcoming_invoices` | `{}` | Scans all invoices using `computeInvoiceEffectiveStatus()` and `classifyFollowupTier()`. Returns `{ actionableInvoices, count }`. |
| `draft_tiered_followup` | `{ invoiceId: string, tier?: "T_MINUS_3" \| "T_PLUS_3" \| "T_PLUS_7" }` | Generates tone-appropriate email subject & body (Gemini with template fallback), inserts `PENDING` `SEND_FOLLOWUP` gate. |
| `reconcile_bank_transactions` | `{ csvText?: string }` | Parses & inserts CSV rows if supplied (else loads non-approved/non-ignored rows), runs `reconcileTransactionsAgainstInvoices()`, updates transaction match columns, inserts `PENDING` `APPLY_RECONCILIATION` gate if any row matches an open invoice. |

---

## 3. Approval Gate Payload Contracts

### `SAVE_VALIDATED_PROJECT`
- `payloadJson`: `ProjectBudgetDraft` (`client`, `existingClientId?`, `projectTitle`, `description?`, `sourceDocName?`, `items[]`, `statedSubtotal`, `discountAmount`, `taxRatePercent`, `statedTotal`, `milestones[]`).
- **Approve enforcement**: Re-validates `editedPayload` on server. Returns HTTP `422` with full `validation` object if any error remains; never persists invalid RAB math, non-100% milestones, past due dates, or invalid emails.
- **Auto-resume**: On approval, saves client/project/items/milestones, then executes `planJson.pendingIntents.prepareDpInvoice` and/or `scanOverdue` automatically to queue downstream gates.

### `ISSUE_AND_SEND_INVOICE`
- `payloadJson`: `{ projectId, projectTitle, milestoneId, milestoneName, milestonePercentage, clientId, clientName, clientEmail, proposedInvoiceNumber, subtotalAmount, taxAmount, totalAmount, dueDate, notes }`.
- **Approve side effects**: Verifies no duplicate milestone invoice (`422` otherwise), increments `business_profiles.next_invoice_seq`, creates `invoices` row, generates payment link (`MIDTRANS` / `XENDIT` / `SIMULATOR`), sets milestone to `INVOICED`, dispatches `INVOICE_SEND` communication to `/inbox` (and optional Resend).

### `SEND_FOLLOWUP`
- `payloadJson`: `{ invoiceId, invoiceNumber, clientId, clientName, toEmail, tier, balanceDue, dueDate, paymentLinkUrl, subject, body }`.
- **Editable fields**: `subject`, `body`.
- **Approve side effects**: Dispatches communication via `dispatchCommunication()` and logs trace completion.

### `APPLY_RECONCILIATION`
- `payloadJson`: `{ matches: ReconciliationMatch[] }`.
- **Approve side effects**: For each matched row, marks `bank_transactions.reconciliation_status = 'APPROVED'`, increments `invoices.paid_amount`, transitions invoice to `PAID` (and linked milestone to `PAID`) when `paidAmount >= totalAmount`, or `PARTIAL` otherwise, retaining discrepancy notes.

---

## 4. UI Navigation & Modal Accessibility Contracts

- Every route listed in `WorkspaceShell.tsx` points to a live App Router page (`/dashboard`, `/projects`, `/invoices`, `/reconciliation`, `/inbox`, `/settings`).
- Every modal/drawer (mobile nav, mobile Copilot, PDF preview modal, Clear All Data modal) supports closing via **`Escape`**.
- Every interactive control triggers a real API mutation or filter/state change (no placebo controls).
- Visual tokens remain isolated to `--sf-*` CSS custom properties in `src/app/globals.css`.
