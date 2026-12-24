# SettleFlow

**AI-Agent Quote-to-Cash Administration and Billing Copilot for Service SMEs and Freelancers**

Built for **Software Development, Tech League 2026 (GDG on Campus IPB University)** under the theme *Agentic Era: Human-AI Collaboration in the Digital Economy*.

---

## Key Features

1. **Structured Document Extraction, Auto-Fill, and Validation**
   - Upload contracts, proposals, RAB/BoQ sheets, or screenshots (PDF, PNG, JPG, TXT) or paste raw notes.
   - Extracts client details, line items, installment schedules (termin), taxes, and due dates, then runs deterministic validation (line-item math, subtotal/contract total match, installment percentages summing to exactly 100%, duplicate client detection, and past due date checks).
2. **Automated PDF Invoice and Payment Link Generation**
   - Monitors pending project milestones, generates standardized A4 PDF invoices (`pdf-lib`), prevents duplicate milestone invoices, and creates payment links via Midtrans/Xendit Sandbox or the built-in Checkout Simulator (`/pay/[invoiceId]`).
3. **Payment Reconciliation and Cash Flow Tracking**
   - Parses uploaded bank mutation CSVs or incoming payment webhooks and matches them against open invoices, flagging exact matches, partial underpayments, overpayments, and unmatched rows.
4. **Adaptive Tiered Billing Follow-Ups**
   - Scans open invoices and drafts delay-stage reminders (`T-3` friendly reminder, `T+3` formal follow-up, `T+7` escalation) with invoice details and payment links delivered to the In-App Client Inbox (and optionally Resend).
5. **Agent Trace Panel and Human-in-the-Loop Approval Gates**
   - Decomposes compound user prompts into sub-tasks, streams real-time tool-calling logs (`inputJson`, `outputJson`, `durationMs`), and pauses at mandatory Approval Gates with inline anomaly fixing before executing database writes or external dispatches.

### Mapping to Tech League 2026 AI Agent Criteria

| Criterion | Implementation in SettleFlow |
| :--- | :--- |
| **Beyond Text Generation** | Parses binary PDFs/images, validates numeric schemas, persists PostgreSQL state, renders downloadable A4 PDFs, and handles payment webhooks. |
| **Tool Calling / Action Execution** | Executes 9 typed tools via Google Gemini (`gemini-3.5-flash-lite`) function calling (`extract_contract_document`, `check_client_duplicate`, `validate_project_budget`, `propose_project_save`, `find_billable_milestones`, `prepare_invoice_draft`, `scan_overdue_and_upcoming_invoices`, `draft_tiered_followup`, `reconcile_bank_transactions`). |
| **Reasoning & Task Decomposition** | Breaks compound instructions into sequential steps in `agent_runs.plan_json` and auto-resumes downstream billing tasks after human approval. |
| **Human-in-the-Loop (Approval Gate)** | Enforces explicit approval before saving extracted/flagged projects (`SAVE_VALIDATED_PROJECT`), issuing invoices (`ISSUE_AND_SEND_INVOICE`), sending follow-ups (`SEND_FOLLOWUP`), and updating paid balances (`APPLY_RECONCILIATION`). |

---

## Tech Stack

- **Frontend & Backend**: Next.js 15 (App Router, TypeScript), React 19, Tailwind CSS v4
- **Database & ORM**: PostgreSQL (`postgres` driver for Supabase/Neon) with automatic local embedded **PGlite** fallback (`@electric-sql/pglite`), managed via Drizzle ORM
- **AI Agent**: Google Gemini API (`@google/genai`, `gemini-3.5-flash-lite`) with deterministic local fallback
- **Documents & Validation**: `pdf-lib` (pure JS PDF generation), `zod`, Vitest

---

## System Prerequisites

- **Node.js** `22.x` or newer
- **npm** `10.x` or newer
- Optional for cloud deployment: PostgreSQL database URL (Supabase/Neon), Google Gemini API key, Midtrans/Xendit Sandbox keys, Resend API key

---

## Environment Variables

Copy `.env.example` to `.env.local`:

| Variable | Required | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | Optional locally | PostgreSQL connection string (Supabase/Neon). When omitted, SettleFlow uses local embedded PGlite (`./.pglite-data`). |
| `AUTO_RUN_DDL` | Optional | Set `false` in production once Supabase migrations manage schema tables (skips cold-start DDL connection). |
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
# 1. Install dependencies
npm install

# 2. Configure optional environment variables
cp .env.example .env.local

# 3. Run unit tests and type-check
npm test
npx tsc --noEmit

# 4. Start development server
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## Usage Walkthrough

1. **Workspace Entry**: Click **1-Click Enter Workspace** (or visit `/?demo=1` directly with zero login barriers).
2. **Configure Business Profile**: Open **Clients & Settings** (`/settings`) to enter your business name, bank account details, invoice prefix, and PPN rate.
3. **Upload & Validate Contract**: Go to **Intake & Projects** (`/projects`) or use the right **Agent Copilot** to attach a contract/proposal/RAB and submit your instruction.
4. **Fix & Approve Gate**: Review flagged math or milestone anomalies inline in the **Approval Queue**, fix them until the validation check passes, and click **Validate & Approve**.
5. **Issue Invoice & Reconcile**: Approve the generated DP invoice gate, preview/download the PDF in **Invoices** (`/invoices`), test payment via the checkout link or upload a bank mutation CSV in **Reconciliation** (`/reconciliation`), and approve the final ledger update.
6. **Clean Reset**: Click **Clear All Data** in the top header at any time to wipe all workspace records cleanly.

---

## Workspace Access

- **No Login Barrier**: Direct workspace entry is available at `/` and `/?demo=1`.
- **Clean-Slate Storage**: The repository ships with zero synthetic/hardcoded sample datasets; all records are created from your own uploaded documents and profile settings.

---

## Operations, Security & Testing

- **Smoke test**: With the server running (or `BASE_URL=https://your-app.vercel.app`), run `npm run test:smoke` to verify `/api/health`, SEO/legal routes, `404` handling, client CRUD, invoice cancellation, webhook idempotency, and input caps.
- **CI**: `.github/workflows/ci.yml` runs `tsc --noEmit`, `npm test`, `npm run build`, and `npm audit --omit=dev --audit-level=high` on pushes and PRs.
- **Security notes**: Rotate any DB password or API key shared outside `.env.local` before pushing publicly. Supabase tables have Row Level Security enabled; full per-user Supabase Auth is intentionally deferred until after the no-login competition demo window. Set `ADMIN_ACCESS_TOKEN` and `ALLOW_PAYMENT_SIMULATOR=false` before exposing real customer data.
- **Database backups & restore**: Enable automated backups in Supabase (**Database -> Backups**) or run `pg_dump "$DATABASE_URL" -Fc -f backup.dump`. Test restores periodically on a separate Supabase branch or scratch Postgres instance (`pg_restore --clean --no-owner -d "$TEST_DB_URL" backup.dump`) and compare row counts across all 11 tables.
- **Deploy rollback plan**: Keep schema changes additive so older builds keep working. If a production deploy breaks, roll back immediately via **Vercel -> Deployments -> Instant Rollback** to the last healthy build, verify `/api/health` returns `200`, and only then revert the commit on `main`.
- **External checklists (manual dashboards)**: Configure spend caps/alerts (Google AI Studio, Supabase, Vercel), uptime monitoring pointing to `/api/health`, preview/staging environments, custom domain SSL, and DNS SPF/DKIM/DMARC records when sending mail via Resend.

## License & Acknowledgments

Developed for **Tech League 2026 (GDG on Campus IPB University)**.
Licensed under the MIT License.
