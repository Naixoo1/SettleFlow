# SettleFlow

**AI-Agent Quote-to-Cash Administration and Billing Copilot for Service SMEs and Freelancers**

Built for **Software Development, Tech League 2026 (GDG on Campus IPB University)** under the theme *Agentic Era: Human-AI Collaboration in the Digital Economy*.

- **Repository**: https://github.com/Naixoo1/SettleFlow
- **Live Demo URL**: TBD after Vercel deployment (local entry: `http://localhost:3000/?demo=1`)
- **Access Mode**: No login barrier (1-click workspace entry, clean-slate database)

---

## Key Features

1. **Structured Document Extraction, Auto-Fill, and Validation**
   - Upload up to 5 contracts, proposals, RAB/BoQ sheets, or screenshots (`PDF`, `PNG`, `JPG`, `WEBP`, `TXT`) or paste raw notes.
   - Extracts client details, line items, installment schedules (termin), taxes, discounts, and due dates, with optional Business Profile auto-fill when unconfigured.
   - Runs deterministic validation (line-item math, subtotal/contract total match, installment percentages summing to exactly 100%, duplicate client detection with link vs separate toggle, and past due date checks).
2. **Automated PDF Invoice and Payment Link Generation**
   - Monitors pending project milestones, reserves invoice numbers atomically inside a database transaction, prevents duplicate milestone invoices, and supports invoice cancellation with milestone reset.
   - Generates multi-page A4 PDF invoices (`pdf-lib`) with attached/linked delivery, Copy Payment Link actions, and payment links via Midtrans/Xendit Sandbox or the built-in Checkout Simulator (`/pay/[invoiceId]`).
3. **Payment Reconciliation and Cash Flow Tracking**
   - Parses uploaded bank mutation CSVs (comma or semicolon delimited, debit row skip, duplicate row fingerprint guard) or signature-verified payment webhooks with replay idempotency.
   - Matches payments against open invoices with per-row selection, manual invoice override, ignore/restore actions, overpayment/partial badges, and a Cash Flow Breakdown bar on `/dashboard`.
4. **Adaptive Tiered Billing Follow-Ups (`T-3`, `T+3`, `T+7`)**
   - Scans all actionable open invoices (no 2-invoice cap), drafts delay-stage reminders in English or Bahasa Indonesia (`EN`/`ID` toggle) with bank transfer details, PDF link, and payment link.
   - Warns on 24-hour duplicate reminders per invoice/tier, blocks follow-ups on `PAID`/`CANCELLED`/zero-balance invoices, and provides **Copy Message** and **Copy Link** buttons on `/inbox`.
5. **Agent Trace Panel and Human-in-the-Loop Approval Gates**
   - Decomposes compound user prompts into sub-tasks, polls live tool-calling steps (`inputJson`, `outputJson`, `durationMs`, status badges) via `clientRunId`, and supports **Cancel**, **Retry Run**, and inline `LOCAL_FALLBACK` reason notices.
   - Pauses at mandatory Approval Gates with inline editing and optional `decisionNotes` before executing database writes or external dispatches.
6. **Light Editorial Workspace & Accessibility**
   - Unified light workspace theme across the left navigation sidebar, warm cream canvas, and right Agent Copilot panel, framed with CSS design tokens (`--sf-*`) in `src/app/globals.css`.
   - WCAG AA contrast pairings, SSR route titles across workspace and legal routes, visible form labels, `>=44px` tap targets, keyboard `Escape` modal dismissal, and `prefers-reduced-motion` support.

### Mapping to Tech League 2026 AI Agent Criteria

| Criterion | Implementation in SettleFlow |
| :--- | :--- |
| **Beyond Text Generation** | Parses binary PDFs/images, validates numeric schemas, persists PostgreSQL state inside transactions, renders downloadable A4 PDFs, and verifies payment webhooks. |
| **Tool Calling / Action Execution** | Executes 9 typed tools via Google Gemini (`gemini-3.5-flash-lite`) function calling (`extract_contract_document`, `check_client_duplicate`, `validate_project_budget`, `propose_project_save`, `find_billable_milestones`, `prepare_invoice_draft`, `scan_overdue_and_upcoming_invoices`, `draft_tiered_followup`, `reconcile_bank_transactions`). |
| **Reasoning & Task Decomposition** | Breaks compound instructions into sequential steps in `agent_runs.plan_json` and auto-resumes downstream billing tasks after human approval. |
| **Human-in-the-Loop (Approval Gate)** | Enforces explicit approval before saving extracted/flagged projects (`SAVE_VALIDATED_PROJECT`), issuing invoices (`ISSUE_AND_SEND_INVOICE`), sending follow-ups (`SEND_FOLLOWUP`), and updating paid balances (`APPLY_RECONCILIATION`). |

---

## Tech Stack

- **Frontend & Backend**: Next.js 15 (App Router, TypeScript 5.8), React 19, Tailwind CSS v4
- **Database & ORM**: PostgreSQL (`postgres` driver for Supabase/Neon) with automatic local embedded **PGlite** fallback (`@electric-sql/pglite`), managed via Drizzle ORM (`0.45.4`)
- **AI Agent**: Google Gemini API (`@google/genai`, `gemini-3.5-flash-lite`) with deterministic local fallback
- **Documents, Validation & Auth Middleware**: `pdf-lib`, `zod`, `@supabase/ssr` / `@supabase/supabase-js` (optional session refresh middleware)
- **Testing & CI**: Vitest (unit, security, extraction evals), Node smoke suite (`tests/smoke.mjs`), GitHub Actions (`.github/workflows/ci.yml`)

---

## System Prerequisites

- **Node.js** `22.x` or newer
- **npm** `10.x` or newer (on Windows PowerShell, use `npm.cmd` / `npx.cmd` if `.ps1` execution policy blocks scripts)
- **Optional for cloud deployment**: PostgreSQL database URL (Supabase/Neon), Google Gemini API key, Midtrans/Xendit Sandbox keys, Resend API key

---

## Environment Variables

Copy `.env.example` to `.env.local`:

| Variable | Required | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | Optional locally | PostgreSQL connection string (Supabase/Neon). When omitted, SettleFlow uses local embedded PGlite (`./.pglite-data`). |
| `AUTO_RUN_DDL` | Optional | Set `false` in production once Supabase migrations manage schema tables (skips cold-start DDL connection). |
| `NEXT_PUBLIC_SUPABASE_URL` | Optional | Supabase project URL for optional `@supabase/ssr` middleware. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Optional | Supabase publishable/anon key for optional `@supabase/ssr` middleware. |
| `ADMIN_ACCESS_TOKEN` | Optional | Protects destructive `POST /api/workspace/clear` via `x-admin-token` or Bearer token. Leave unset for 1-click demo mode. |
| `GEMINI_API_KEY` | Optional | Google Gemini API key for multimodal PDF/image extraction and live function calling. Falls back to local heuristic orchestration when unset. |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.5-flash-lite`. |
| `NEXT_PUBLIC_APP_URL` | Optional | Public URL used inside generated payment links, PDF links, sitemap, and OpenGraph metadata (defaults to `http://localhost:3000` or request origin). |
| `MIDTRANS_SERVER_KEY` | Optional | Enables Midtrans Sandbox payment links and SHA-512 webhook signature verification. |
| `XENDIT_SECRET_KEY` | Optional | Enables Xendit Sandbox invoice links when Midtrans is not set. |
| `XENDIT_WEBHOOK_TOKEN` | Optional | Verifies `x-callback-token` on Xendit webhooks when set. |
| `ALLOW_PAYMENT_SIMULATOR` | Optional | Defaults to `true`; set `false` in live production to reject simulated checkout webhooks. |
| `RESEND_API_KEY` | Optional | Enables external email delivery alongside the built-in In-App Client Inbox. |
| `RESEND_FROM_EMAIL` | Optional | Sender email address when `RESEND_API_KEY` is configured. |

---

## Getting Started

```bash
# 1. Clone the repository
git clone https://github.com/Naixoo1/SettleFlow.git
cd SettleFlow

# 2. Install dependencies
npm install

# 3. Configure optional environment variables
cp .env.example .env.local

# 4. Run type-check and unit tests
npx tsc --noEmit
npm test

# 5. Start development server
npm run dev

# Or run a production build locally
npm run build
npm start
```

Open `http://localhost:3000` in your browser. Verify DB connectivity with `GET /api/health` or `npm run test:smoke`.

---

## Usage Example

### End-to-End Flow

1. **Enter Workspace**: Click **1-Click Enter Workspace** on `/` (or visit `/?demo=1` directly).
2. **Configure Business Profile**: Open **Clients & Settings** (`/settings`) and enter your business name, email, bank details, invoice prefix, and PPN rate.
3. **Run a Compound Agent Task**: Open **Intake & Projects** (`/projects`) or the **Agent Copilot** panel, attach a contract/proposal/RAB file (`PDF`, `PNG`, `JPG`, `WEBP`, or `TXT`), and submit a prompt such as:

   ```text
   Extract this contract, validate RAB and milestones, draft the DP invoice, and scan overdue invoices.
   ```

4. **Review & Approve Gate #1**: Fix any flagged fields inline (billing email, line-item math, discount/tax, milestone sum `= 100%`, due dates), add optional **Decision Notes**, and click **Validate & Approve**. Downstream invoice/follow-up intents auto-resume.
5. **Issue Invoice, Pay & Reconcile**:
   - Approve the `ISSUE_AND_SEND_INVOICE` gate, then preview/download the PDF or copy the payment link in **Invoices** (`/invoices`).
   - Open `/pay/[invoiceId]` to simulate a full, partial, or overpayment webhook, **or** upload a bank CSV in **Reconciliation** (`/reconciliation`) matching the header from `GET /api/templates/bank-csv`:

     ```csv
     date,sender_name,description,amount,reference
     YYYY-MM-DD,<sender-name>,<invoice-number-or-note>,<amount-idr>,<unique-ref>
     ```

   - Approve the `APPLY_RECONCILIATION` gate to update paid balances and dashboard KPIs.
6. **Send Tiered Follow-Ups**: Click **Scan Overdue Follow-Ups** in `/inbox` (or use the quick prompt chip), switch `EN`/`ID` tone or tier (`T-3`, `T+3`, `T+7`) inside the gate, approve, and copy the dispatched message from `/inbox`.
7. **Health & Smoke Verification**:

   ```bash
   curl http://localhost:3000/api/health
   BASE_URL=http://localhost:3000 npm run test:smoke
   ```

---

## Demo Credentials

SettleFlow follows a **no-login-barrier** evaluation workflow:

| Field | Value |
| :--- | :--- |
| **Entry URL** | `/` (**1-Click Enter Workspace**) or `/?demo=1` |
| **Username / Email** | Not required (no login account needed) |
| **Password** | Not required |
| **Admin Token (`ADMIN_ACCESS_TOKEN`)** | Unset in demo mode (optional guard for `POST /api/workspace/clear` in production) |
| **Sample Data** | None pre-seeded (clean-slate storage; upload your own test documents and click **Clear All Data** to reset) |

---

## Operations, Security & Testing

- **Smoke test**: With the server running (or `BASE_URL=https://your-app.vercel.app`), run `npm run test:smoke` to verify `/api/health`, SEO/legal routes, `404` handling, client CRUD, invoice cancellation, webhook idempotency, and input caps.
- **CI**: `.github/workflows/ci.yml` runs `tsc --noEmit`, `npm test`, `npm run build`, and `npm audit --omit=dev --audit-level=high` on pushes and PRs.
- **Security notes**: Rotate any DB password or API key shared outside `.env.local` before pushing publicly. Supabase tables have Row Level Security enabled; full per-user Supabase Auth is intentionally deferred until after the no-login competition demo window. Set `ADMIN_ACCESS_TOKEN` and `ALLOW_PAYMENT_SIMULATOR=false` before exposing real customer data.
- **Database backups & restore**: Enable automated backups in Supabase (**Database -> Backups**) or run `pg_dump "$DATABASE_URL" -Fc -f backup.dump`. Test restores periodically on a separate Supabase branch or scratch Postgres instance (`pg_restore --clean --no-owner -d "$TEST_DB_URL" backup.dump`) and compare row counts across all 11 tables.
- **Deploy & rollback plan**: Pushes to `main` trigger Vercel automatic redeploys when the repository is linked. Set `DATABASE_URL`, `AUTO_RUN_DDL=false`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `NEXT_PUBLIC_APP_URL` in Vercel Project Settings (plus optional `ADMIN_ACCESS_TOKEN` and `ALLOW_PAYMENT_SIMULATOR=false`). Keep schema changes additive so older builds keep working. If a production deploy breaks, roll back immediately via **Vercel -> Deployments -> Instant Rollback** to the last healthy build, verify `/api/health` returns `200`, and only then revert the commit on `main`.
- **External checklists (manual dashboards)**: Configure spend caps/alerts (Google AI Studio, Supabase, Vercel), uptime monitoring pointing to `/api/health`, preview/staging environments, custom domain SSL, and DNS SPF/DKIM/DMARC records when sending mail via Resend.

## License & Acknowledgments

Developed for **Tech League 2026 (GDG on Campus IPB University)**.
Licensed under the MIT License (note: add a standalone `LICENSE` file if required by your distribution channel).

### Acknowledgments

- GDG on Campus IPB University for organizing Tech League 2026.
- Open-source tools and platforms powering this project: Next.js, React, Tailwind CSS, Drizzle ORM, PGlite, PostgreSQL / Supabase, Google Gemini API (`@google/genai`), `pdf-lib`, `zod`, and Vitest.
