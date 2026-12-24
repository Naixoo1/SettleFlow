# Implementation & Operations Plan: SettleFlow (Tech League 2026)

**Branch**: `not initialized (local workspace)`
**Date**: 2026-12-21
**Feature Directory**: `specs/001-settleflow-core/`
**Source Context**: `docs/project_context_tech_league_2026.md`, `docs/konteks_proyek_tech_league_2026.md`
**Related Artifacts**: [research.md](./research.md) | [data-model.md](./data-model.md) | [contracts/api-and-tools.md](./contracts/api-and-tools.md) | [quickstart.md](./quickstart.md)

---

## Summary

SettleFlow is a full-stack browser-based AI-agent **quote-to-cash administration and billing copilot** for freelancers and small service-based SMEs/creative agencies. It merges automated document extraction and validation (Option #5) with automated invoicing, payment reconciliation, and tiered follow-ups (Option #2), guarded by a transparent **Agent Trace Panel** and mandatory **Human-in-the-Loop Approval Gates**.

The core MVP architecture is already implemented and verified against clean-slate checks (`tsc --noEmit`, `vitest` 8/8, `next build` 25/25 routes, Supabase Postgres 17 migration with RLS enabled on all 11 tables, and live `gemini-3.5-flash-lite` connectivity). This plan documents the **feature-by-feature development plan**, **remaining hardening tasks before the January 6, 2027 code freeze**, and **step-by-step operating instructions** for every feature.

---

## Technical Context

| Dimension | Selection |
| :--- | :--- |
| **Language / Runtime** | TypeScript 5.8, Node.js 22.x (Windows PowerShell uses `npm.cmd` / `npx.cmd`) |
| **Framework** | Next.js 15 (App Router), React 19, Tailwind CSS v4 (`--sf-*` tokens) |
| **Database / ORM** | Drizzle ORM over Supabase PostgreSQL 17 (`aws-0-ap-southeast-2.pooler.supabase.com:6543`, RLS enabled on all 11 `public` tables) + local PGlite fallback |
| **AI Agent SDK / Model** | `@google/genai` with `gemini-3.5-flash-lite` + deterministic local fallback orchestrator |
| **PDF Engine** | `pdf-lib` (pure JS A4 PDF generation streamed from API) |
| **Validation / Schema** | Deterministic TypeScript (`src/lib/validation.ts`) + `zod` on API inputs |
| **Testing** | Vitest (`src/lib/__tests__/validation.test.ts`), TypeScript strict check, Next.js build |
| **Target Platform** | Web browser (responsive `375px` to `1440px`), single Vercel deployment |
| **Integrations** | Built-in `/pay/[invoiceId]` simulator (optional Midtrans/Xendit Sandbox) + In-App Client Inbox `/inbox` (optional Resend) + Supabase SSR middleware (`src/utils/supabase/`, `src/middleware.ts`) |
| **Scale / Scope** | Tech League 2026 MVP: single core quote-to-cash workflow, clean-slate storage (zero hardcoded synthetic datasets) |

All technical choices are resolved (zero `NEEDS CLARIFICATION` items remain). See [research.md](./research.md) for rationales and alternatives considered.

---

## Constitution & Tech League 2026 Compliance Gate

| Gate | Requirement | Status (Pre- & Post-Design) |
| :--- | :--- | :--- |
| **Beyond Text Generation** | Agent parses files, validates numeric schemas, persists DB state, generates PDFs, and triggers webhooks | PASS (9 typed tools + real DB/PDF/webhook execution) |
| **Tool Calling / Action Execution** | Programmatic tool declarations wired to real handlers | PASS (`AGENT_TOOL_DECLARATIONS` in `src/lib/agent/tools.ts`) |
| **Reasoning & Task Decomposition** | Accepts compound prompts and decomposes into sequential sub-tasks with continuation | PASS (`plan_json` + `pendingIntents` auto-resume in `orchestrator.ts`) |
| **Human-in-the-Loop (Approval Gate)** | Pauses before saving flagged data, issuing invoices, sending escalations, and marking paid | PASS (4 gate types + server-side `422` re-validation) |
| **Data Policy & Clean Slate** | Zero real personal data without consent; zero hardcoded synthetic datasets in repo | PASS (all 11 Supabase tables at `0` rows; no `seed.ts`/`samples.ts`) |
| **No-Login-Barrier Access** | Accessible via `/?demo=1` or 1-click entry button | PASS (`src/app/page.tsx` + `POST /api/workspace/access`) |
| **UI & Accessibility (`antislop`)** | Zero em dashes in UI, `>=44px` tap targets, `Escape` closes modals, WCAG AA contrast, Empty/Loading/Error states | PASS (verified in build; visual `DESIGN.md` re-skin scheduled below) |
| **Credential Hygiene** | Zero secrets in `.env.example` or client bundles | PASS (rotation before public submission tracked in Phase 4 below) |

---

## Feature-by-Feature Development Plan & Step-by-Step How to Operate

### Feature 0: Workspace Entry, Business Profile & Clean-Slate Controls

- **Implemented Baseline**:
  - Entry view with `/?demo=1` redirect and live runtime status readout: `src/app/page.tsx`, `src/app/api/workspace/access/route.ts`.
  - Shared shell, live sidebar badges, **Approvals** header counter, and **Clear All Data** confirmation modal: `src/components/WorkspaceShell.tsx`, `src/components/WorkspaceContext.tsx`, `src/app/api/workspace/clear/route.ts`.
  - Business Profile CRUD, manual client directory, and integration status panel: `src/app/(workspace)/settings/page.tsx`, `src/app/api/profile/route.ts`, `src/app/api/clients/route.ts`, `src/app/api/dashboard/route.ts`.
  - Theme tokens ready for `DESIGN.md`: `src/app/globals.css`.
- **Next Development & Hardening Tasks**:
  1. **Apply `DESIGN.md` tokens** once added to the repo root: map color, typography, radius, and spacing rules onto `--sf-*` variables in `src/app/globals.css` without breaking WCAG AA contrast.
  2. **Add inline "Edit Client" and "Edit/Delete" actions** on `/settings` Client Directory (currently add + search only).
  3. **Surface clear Supabase DB connection errors** (distinguish wrong password vs paused project in `GET /api/dashboard` error state).
  4. **Add `robots` / submission metadata & clean favicon/wordmark** if requested after `DESIGN.md`.
- **Step-by-Step How to Operate**:
  1. Open `/` in a browser (or go directly to `/?demo=1` to skip the landing screen).
  2. Verify the **Active Runtime Configuration** table shows `PostgreSQL` (or `Local PGlite`), `Gemini (gemini-3.5-flash-lite)`, and active payment/email adapters.
  3. Click **1-Click Enter Workspace** to land on `/dashboard`.
  4. If the amber **Business profile is not configured yet** banner appears, click **Configure Profile** (or navigate to **Clients & Settings** `/settings`).
  5. Enter your business/studio name, email, bank name, bank account number (min 6 digits), account holder, invoice prefix (e.g., `INV`), starting sequence (`1`), tax rate (`11`), and optional address.
  6. Click **Save Business Profile**. *System validates via `validateBusinessProfile()`, writes to `business_profiles`, refreshes the header identity, and hides the onboarding banner.*
  7. Optionally register clients manually via **Add Client Manually** (the system rejects duplicates with HTTP `409` unless forced).
  8. To wipe the workspace back to zero records at any time, click **Clear All Data** in the top bar -> click **Confirm Clear All** (or press `Escape` to cancel).

---

### Feature 1: Structured Document Extraction, Auto-Fill & Validation

- **Implemented Baseline**:
  - Upload/paste UI on `/projects` (`src/app/(workspace)/projects/page.tsx`) and file attachment in `src/components/CopilotSidebar.tsx`.
  - Gemini multimodal extraction (`PDF`, `PNG`, `JPG`, `WEBP`, `TXT`) with local heuristic fallback: `src/lib/agent/parser.ts`.
  - Duplicate client detection and deterministic RAB/milestone validation: `src/lib/validation.ts`, `src/lib/agent/tools.ts` (`extract_contract_document`, `check_client_duplicate`, `validate_project_budget`, `propose_project_save`).
  - Inline editable `SAVE_VALIDATED_PROJECT` gate in `src/components/CopilotSidebar.tsx` with server-side HTTP `422` re-validation in `src/lib/agent/orchestrator.ts`.
- **Next Development & Hardening Tasks**:
  1. **Live Multimodal QA with `gemini-3.5-flash-lite`**: Test uploading real synthetic contract PDFs, RAB tables, and photographed/screenshot proposals to tune the JSON extraction prompt in `src/lib/agent/parser.ts` (verify zero silent "auto-correction" of bad totals).
  2. **Add "Add / Remove Line Item" and "Add / Remove Milestone" buttons** inside the `SAVE_VALIDATED_PROJECT` gate editor in `CopilotSidebar.tsx` (currently edits existing extracted rows).
  3. **Add explicit Duplicate Client radio toggle** inside Gate #1 ("Link to existing client" vs "Create separate client record") when `DUPLICATE_CLIENT_DETECTED` fires.
  4. **Add "New Project (Manual)" modal** on `/projects` wired to the already-built `POST /api/projects` endpoint so users can also create projects without running document extraction.
  5. **Add Discount & Tax % editable inputs** inside Gate #1 alongside line items and milestones.
- **Step-by-Step How to Operate**:
  1. Go to **Intake & Projects** (`/projects`), or use the right **Agent Copilot** panel from any workspace page.
  2. Upload a contract/proposal/RAB file (`.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.txt`) **or** paste raw text/chat notes into **Or Paste Proposal / Chat Notes / RAB Text**.
  3. Keep or customize the **Agent Instruction** (e.g., requesting extraction, validation, and first-milestone invoice prep in one compound prompt).
  4. Click **Extract & Validate** (or **Run Agent** in the Copilot).
     - *Backend runs `POST /api/agent/run` -> decomposes plan -> calls `extract_contract_document` -> `check_client_duplicate` -> `validate_project_budget` -> `propose_project_save` -> pauses at `WAITING_APPROVAL`.*
  5. Copilot switches automatically to **Approval Queue** showing the `SAVE_VALIDATED_PROJECT` gate and every flagged error/warning (missing email, line-item math mismatch, subtotal/total mismatch, milestone sum != `100%`, past due dates, duplicate client).
  6. Edit the fields directly inside the gate card until:
     - **Billing Email** is valid.
     - **RAB Line Items** sum accurately (live `Sum` and `Total w/ PPN` update as you type).
     - **Payment Terms (Termin)** sum indicator turns green (`Sum: 100%`).
     - Every **Due Date** is today or later.
  7. Click **Validate & Approve**. *If any error remains, the server returns HTTP `422` and keeps the gate open with the exact error list. Once clean, the client, project, line items, and milestones are persisted, and any chained invoice/follow-up intent auto-resumes.*
  8. Verify the saved project, RAB items, and milestone statuses immediately on `/projects`.

---

### Feature 2: Automated Invoice & Payment Link Generation

- **Implemented Baseline**:
  - Pending milestone lookup & duplicate invoice prevention: `find_billable_milestones`, `prepare_invoice_draft`, `validateInvoiceCreation()`.
  - Sequential numbering & persistence on gate approval (`ISSUE_AND_SEND_INVOICE`) in `src/lib/agent/orchestrator.ts`.
  - Pure-JS A4 PDF renderer: `src/lib/pdf/invoice.ts`, streamed at `GET /api/invoices/[id]/pdf`.
  - Hybrid payment link creator (`MIDTRANS` -> `XENDIT` -> `SIMULATOR`): `src/lib/integrations/payment.ts`.
  - Invoices listing, search, status filter tabs, and embedded PDF preview modal (`Escape` closes): `src/app/(workspace)/invoices/page.tsx`.
- **Next Development & Hardening Tasks**:
  1. **Add atomic invoice sequence increment** using a Postgres transaction / `SELECT ... FOR UPDATE` in `src/lib/agent/orchestrator.ts` so concurrent approvals can never collide on `invoice_number`.
  2. **Add "Cancel Invoice" action** (`status = 'CANCELLED'`) with confirmation modal so a user can void a mistaken invoice and re-bill its milestone cleanly.
  3. **Add "Copy Payment Link" button** (clipboard API with inline `"Copied"` state) on `/invoices` and `/inbox`.
  4. **Verify PDF visual layout** on multi-item contracts (10+ RAB rows, long project titles, custom tax disabled `0%`, and Indonesian characters sanitized cleanly).
  5. **Optional live sandbox test**: Verify Midtrans Sandbox or Xendit Sandbox API response parsing if team acquires sandbox merchant keys before code freeze.
- **Step-by-Step How to Operate**:
  1. Either let a compound prompt auto-resume from Feature 1, click **Prepare Invoice** beside any `PENDING` milestone on `/projects`, or click **Prepare Pending Invoices** on `/invoices`.
  2. *Agent runs `find_billable_milestones` + `prepare_invoice_draft`, checking `validateInvoiceCreation()` to block duplicate invoices for the same milestone, and creates an `ISSUE_AND_SEND_INVOICE` gate.*
  3. In the Copilot **Approval Queue**, review client name, milestone term, proposed invoice number, total billed (incl. PPN), and due date.
  4. Click **Approve & Execute**.
     - *Server increments `next_invoice_seq`, creates the `invoices` row, calls `createPaymentLink()` (generating `/pay/[invoiceId]` or Midtrans/Xendit URL), updates the milestone to `INVOICED`, and writes the `INVOICE_SEND` email to `/inbox` (plus Resend if configured).*
  5. Open **Invoices** (`/invoices`), use the status tabs (`ALL`, `OVERDUE`, `SENT`, `PARTIAL`, `PAID`) or search bar to locate the invoice.
  6. Click **PDF** to preview the rendered A4 invoice in-modal, or click **Download PDF** to save the `.pdf` file. Press `Escape` to close.
  7. Click **Pay Link** to open the client-facing payment checkout page.

---

### Feature 3: Payment Reconciliation & Cash Flow Tracking

- **Implemented Baseline**:
  - RFC-4180-safe CSV parser handling quoted commas and Rupiah formats: `parseBankCsv()` and `parseRupiahAmount()` in `src/lib/validation.ts`.
  - Blank CSV header template download: `GET /api/templates/bank-csv`.
  - Reconciliation page with CSV file upload, raw text paste, and transaction comparison table: `src/app/(workspace)/reconciliation/page.tsx`.
  - Interactive Checkout Simulator triggering real webhook payloads: `src/app/pay/[invoiceId]/page.tsx`, `POST /api/webhooks/payment`.
  - `APPLY_RECONCILIATION` approval gate updating `bank_transactions`, `invoices.paid_amount`, `invoices.status`, and `milestones.status`.
  - Live Dashboard KPIs (Total Contract Value, Collected Cash, Outstanding Receivables, Overdue Balance): `src/app/(workspace)/dashboard/page.tsx`.
- **Next Development & Hardening Tasks**:
  1. **Add per-row checkbox selection & manual invoice override dropdown** inside `APPLY_RECONCILIATION` gate (so users can manually assign `UNMATCHED` rows or skip an erroneous overpayment row before approving).
  2. **Add "Ignore Transaction" action** for non-invoice bank rows (e.g., monthly bank admin fees) so they clear out of the unmatched badge count.
  3. **Add webhook signature verification** when `MIDTRANS_SERVER_KEY` (SHA-512 `signature_key`) or `XENDIT_WEBHOOK_TOKEN` is set in production.
  4. **Add duplicate CSV row guard** (skip or warn if `external_ref` + `transaction_date` + `amount` already exists in `bank_transactions`).
  5. **Add Cash Flow Status Breakdown visual bar** on `/dashboard` using real `statusCounts` returned by `GET /api/dashboard` (already provided by the API).
- **Step-by-Step How to Operate**:
  - **Path A: Simulated / Online Payment Webhook**
    1. From `/invoices` or `/inbox`, open the invoice's payment link (`/pay/[invoiceId]`).
    2. Select a channel (`BCA Virtual Account`, `QRIS`, or `Bank Mandiri VA`).
    3. Click **Simulate Full Payment**, **Partial 50%**, or **Overpay +Rp 500.000**.
       - *Checkout posts to `POST /api/webhooks/payment`, stores the `bank_transactions` row, computes `EXACT_MATCH` / `PARTIAL_MATCH` / `OVERPAYMENT`, and queues an `APPLY_RECONCILIATION` gate.*
    4. Click **Review in Reconciliation** (or click **Approvals** in the top header), inspect incoming amount vs remaining balance, and click **Approve & Execute**.
  - **Path B: Bank Mutation CSV Upload**
    1. Open **Reconciliation** (`/reconciliation`).
    2. Click **Download Blank CSV Template** if you need the expected columns (`date,sender_name,description,amount,reference`).
    3. Upload your `.csv` file or paste CSV lines directly into **Or Paste CSV Text**.
    4. Click **Upload & Reconcile**. *Agent parses rows, persists them, matches against open invoices, and opens the `APPLY_RECONCILIATION` gate.*
    5. Verify matched invoice numbers and discrepancy badges in the **Approval Queue**, then click **Approve & Execute**.
    6. Confirm updated `PARTIAL` / `PAID` status on `/invoices`, `PAID` milestone status on `/projects`, and updated **Collected Cash** / **Outstanding Receivables** on `/dashboard`.

---

### Feature 4: Adaptive Tiered Billing Follow-Ups (`T-3`, `T+3`, `T+7`)

- **Implemented Baseline**:
  - Deterministic tiering (`classifyFollowupTier`) and effective overdue detection (`computeInvoiceEffectiveStatus`) in `src/lib/validation.ts`.
  - Follow-up drafting tool using Gemini with tone-specific template fallback: `draft_tiered_followup` in `src/lib/agent/tools.ts`.
  - Editable `subject` and `body` inside the `SEND_FOLLOWUP` gate in `src/components/CopilotSidebar.tsx`.
  - Delivery persistence and tier filtering (`ALL`, `INVOICE_SEND`, `T_MINUS_3`, `T_PLUS_3`, `T_PLUS_7`) in `src/app/(workspace)/inbox/page.tsx`.
- **Next Development & Hardening Tasks**:
  1. **Add Bahasa Indonesia / English tone selector** inside the `SEND_FOLLOWUP` gate (helpful for Indonesian SMEs sending reminders in ID or EN).
  2. **Prevent duplicate reminders on the same day/tier** (display a subtle warning inside `SEND_FOLLOWUP` if a message for that invoice and tier was already sent within 24 hours).
  3. **Remove the 2-invoice cap per scan** (or make batching configurable) once tested with larger open-invoice lists (`orchestrator.ts` currently slices `.slice(0, 2)`).
  4. **Add "Copy Message" button** on `/inbox` cards so freelancers can paste reminders straight into WhatsApp if desired.
- **Step-by-Step How to Operate**:
  1. Click **Follow Up** on an open invoice in `/invoices`, click **Scan Overdue Follow-Ups** in `/inbox`, or click **Scan overdue follow-ups** quick chip inside the Copilot.
  2. *Agent runs `scan_overdue_and_upcoming_invoices` + `draft_tiered_followup`, selecting `T_MINUS_3` (0 to 3 days before due), `T_PLUS_3` (1 to 6 days overdue), or `T_PLUS_7` (7+ days overdue), or `T_MINUS_3` when explicitly targeting an open future invoice by invoice number.*
  3. Open **Approval Queue**, review the severity badge (`INFO` / `WARNING` / `CRITICAL`), recipient email, and payment link, and edit **Subject** or **Message Body** if needed.
  4. Click **Approve & Execute**.
  5. Navigate to **Client Inbox** (`/inbox`) and filter by tier tab (`T MINUS 3`, `T PLUS 3`, `T PLUS 7`) to inspect the dispatched message, delivery channel (`IN_APP_SANDBOX` or `RESEND`), linked **View PDF**, and **Open Payment Link**.

---

### Feature 5: Agent Trace Panel & Human-in-the-Loop Approval Queue

- **Implemented Baseline**:
  - Persistent right sidebar on desktop (`xl:block`) and slide-over drawer on tablet/mobile (`Escape` closes): `src/components/CopilotSidebar.tsx`.
  - Compound prompt intent detection and Gemini tool-calling loop with local fallback: `src/lib/agent/orchestrator.ts`.
  - Run history selector, **Decomposed Plan** checklist with live status badges (`pending`, `in_progress`, `waiting_approval`, `done`, `skipped`), and expandable JSON tool-call inspection with `ms` timing.
  - Approval Queue with `PENDING` / resolved history toggle, inline editing, and automatic state refresh via `WorkspaceContext.triggerRefresh()`.
- **Next Development & Hardening Tasks**:
  1. **Verify live `gemini-3.5-flash-lite` multi-turn function calling** with real compound prompts (inspect `agent_steps` in Supabase to confirm Gemini passes arguments cleanly and does not skip `propose_project_save`).
  2. **Add optional `decisionNotes` input box** on every Approval Gate card (API already accepts `decisionNotes` in `POST /api/approvals/[id]/resolve`).
  3. **Add run-status polling or streaming progress** during multi-second Gemini tool loops so the user sees sub-tasks completing in real time instead of waiting until the HTTP response returns (great for the 1-take demo video).
  4. **Add "Cancel / Retry Failed Run" indicator** and clear inline message if a Gemini rate-limit triggers `LOCAL_FALLBACK`.
- **Step-by-Step How to Operate**:
  1. Open the Copilot panel (always visible on wide screens; click **Open Copilot** on mobile/tablet).
  2. Enter a single or compound natural-language instruction (e.g., attach a contract and ask to extract, validate, prepare the DP invoice, and scan overdue invoices), or click one of the 3 quick-prompt chips.
  3. Click **Run Agent**.
  4. Switch to the **Plan & Trace** tab to inspect:
     - Engine badge (`GEMINI_LIVE` or `LOCAL_FALLBACK`) and run status (`RUNNING`, `WAITING_APPROVAL`, `COMPLETED`).
     - Decomposed sub-task checklist.
     - Chronological `PLAN`, `TOOL_CALL`, `TOOL_RESULT`, `GATE_PAUSED`, and `GATE_RESUMED` entries with execution duration (`ms`). Expand **Inspect tool payload** to view raw JSON inputs/outputs.
  5. Use **Inspect Run History** dropdown to revisit previous runs (including payment webhook runs triggered from `/pay/[invoiceId]`).
  6. Switch to **Approval Queue** to approve or reject pending gates. Click **Show resolved gates** to audit historical decisions.

---

## Pre-Code-Freeze Roadmap (Dec 21, 2026 to Jan 6, 2027)

| Phase | Target Window | Focus & Deliverables |
| :--- | :--- | :--- |
| **Phase 1: Core Hardening** | Dec 21 - Dec 25, 2026 | Live `gemini-3.5-flash-lite` multimodal & tool-calling QA; atomic invoice sequence transaction; Gate #1 add/remove row + duplicate client radio toggle + manual New Project modal; per-row selection & Ignore action in reconciliation. |
| **Phase 2: UX & `DESIGN.md` Polish** | Dec 26 - Dec 30, 2026 | Apply upcoming `DESIGN.md` to `--sf-*` tokens; Cash Flow visual breakdown bar on `/dashboard`; streaming/step-progress feedback during agent runs; Copy Link / Copy Reminder buttons; responsive browser QA at `375px`, `768px`, `1280px`, `1440px`. |
| **Phase 3: Security & Deployment** | Dec 31 - Jan 3, 2027 | Initialize Git repo & push to public GitHub/GitLab (confirm `.env.local` is ignored); **rotate Supabase DB password & Gemini API key** (previously shared in chat / old `.env.example`); deploy to Vercel with `NEXT_PUBLIC_APP_URL` set; optional Midtrans/Xendit HMAC webhook check; run live smoke tests on production URL. |
| **Phase 4: Competition Submission Assets** | Jan 4 - Jan 6, 2027 (Freeze 23:59 WIB) | Record 90s to 3m **1-take demo video** (using temporary test data cleared via **Clear All Data** afterward if needed); capture 3-6 app screenshots for Technical Proposal PDF (max 10 content pages); design 4:5 Poster with QR code to `/?demo=1`; final `README.md` check. |

---

## Next Step

Run `/speckit-tasks` to convert **Phase 1 through Phase 4** of this plan into a dependency-ordered `specs/001-settleflow-core/tasks.md` implementation checklist.
