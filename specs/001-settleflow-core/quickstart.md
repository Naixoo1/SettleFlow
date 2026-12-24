# Quickstart & End-to-End Validation Guide: SettleFlow

This guide provides runnable commands and end-to-end validation scenarios covering every SettleFlow feature. For schemas and payload structures, refer to [data-model.md](./data-model.md) and [contracts/api-and-tools.md](./contracts/api-and-tools.md).

---

## 1. Prerequisites & Environment

- **Node.js** `22.x+` and **npm** `10.x+` (on Windows PowerShell where script execution policy blocks `.ps1`, use `npm.cmd` and `npx.cmd`).
- **Configured `.env.local`** (never commit secrets; keep `.env.example` empty):
  - `DATABASE_URL`: Supabase Transaction Pooler URI (`aws-0-ap-southeast-2.pooler.supabase.com:6543`) for cloud persistence, or omit to use embedded local PGlite (`./.pglite-data`).
  - `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: Supabase SSR project settings.
  - `GEMINI_API_KEY` & `GEMINI_MODEL=gemini-3.5-flash-lite`: Enables live multimodal extraction and tool calling.
  - `NEXT_PUBLIC_APP_URL`: `http://localhost:3000` locally; update to your deployed Vercel URL before submission.
  - Optional: `MIDTRANS_SERVER_KEY`, `XENDIT_SECRET_KEY`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`.

---

## 2. Automated Verification Commands

Run from the repository root (`c:\code\Tech League`):

```powershell
# Type-check
npx.cmd tsc --noEmit

# Unit tests (pure validation rules & PDF header check)
npm.cmd test

# Production build
npm.cmd run build

# Start development server
npm.cmd run dev
```

**Expected outcomes**:
- `tsc --noEmit` exits `0` with zero errors.
- `vitest run` passes `8/8` tests in `src/lib/__tests__/validation.test.ts`.
- `next build` exits `0`, compiling all 25 routes and `Middleware`.
- `http://localhost:3000` loads cleanly with `200 OK`.

---

## 3. Runnable End-to-End Operational Scenarios

All scenarios assume a **clean-slate database** (`0` rows across all 11 tables). Replace angle-bracket placeholders (`<...>`) with your own test data.

### Scenario 1: Direct Workspace Entry & SME Profile Setup
1. Open `http://localhost:3000/?demo=1` (or click **1-Click Enter Workspace** at `/`).
   - *Expected*: Redirects directly to `/dashboard` with zero login barrier; KPIs display `Rp 0`; amber banner prompts Business Profile setup.
2. Navigate to **Clients & Settings** (`/settings`).
3. Inspect **System & Integration Status**:
   - *Expected*: Shows `PostgreSQL (Cloud)` (when `DATABASE_URL` is set) or `Local PGlite`, `Supabase SDK: Configured`, `Gemini (gemini-3.5-flash-lite)` (when `GEMINI_API_KEY` is set), and active Payment/Email modes.
4. Fill **SME / Freelancer Billing Profile** (`<Your Business>`, valid email, bank name, account number with >= 6 digits, account holder, prefix `<PREFIX>`, sequence `1`, PPN `11`) and click **Save Business Profile**.
   - *Expected*: Success message appears; top header displays `<Your Business>`; onboarding banner disappears on `/dashboard`.

### Scenario 2: Anomalous Document Extraction, Inline Fix & `422` Guard
1. Open **Intake & Projects** (`/projects`).
2. Paste contract/RAB text (or attach a PDF/image/TXT) containing intentional anomalies:
   - Missing client billing email.
   - Line items whose sum does not match `Subtotal` or `Total`.
   - Milestones whose percentages sum to `95%` instead of `100%`.
   - One milestone with a past due date (`< today`).
3. Use the default compound prompt (*"Extract this project document, check for duplicate clients, validate the RAB and milestone percentages, and prepare the first milestone invoice once approved."*) and click **Extract & Validate**.
   - *Expected*: Right Copilot panel opens on **Approval Queue** with a `CRITICAL` `SAVE_VALIDATED_PROJECT` gate listing the exact validation errors. Switch to **Plan & Trace** to inspect decomposed steps and JSON tool outputs (`extract_contract_document`, `check_client_duplicate`, `validate_project_budget`, `propose_project_save`).
4. Try clicking **Validate & Approve** *without* fixing the errors.
   - *Expected*: Backend returns HTTP `422`; gate remains `PENDING` and displays the remaining errors inline.
5. Edit the inline fields until the email is valid, line items/totals align, due dates are today or later, and the milestone badge turns green (`Sum: 100%`), then click **Validate & Approve**.
   - *Expected*: Client, project, line items, and milestones are persisted; run auto-resumes to create a `PENDING` `ISSUE_AND_SEND_INVOICE` gate for the first milestone.

### Scenario 3: Automated PDF Invoice & Payment Link Generation
1. In the **Approval Queue**, review the `ISSUE_AND_SEND_INVOICE` gate and click **Approve & Execute**.
   - *Expected*: Gate resolves to `APPROVED`; invoice appears on `/invoices` with sequential number `<PREFIX>/<YEAR>/001` and status `SENT`; milestone updates to `INVOICED`.
2. On `/invoices`, click **PDF** next to the invoice.
   - *Expected*: Modal renders the live A4 PDF (`GET /api/invoices/[id]/pdf`) containing your business header, bank details, line items, PPN, balance due, and payment link. Press `Escape` to close.
3. Open **Client Inbox** (`/inbox`).
   - *Expected*: Shows the `INVOICE SEND` dispatch with clickable **View PDF** and **Open Payment Link** buttons.

### Scenario 4: Payment Checkout Simulator & Partial Reconciliation
1. Click **Open Payment Link** (or **Pay Link** on `/invoices`) to open `/pay/[invoiceId]`.
2. Choose a channel (`BCA Virtual Account`, `QRIS`, or `Bank Mandiri VA`) and click **Partial 50%**.
   - *Expected*: Confirmation displays `Webhook delivered (PARTIAL MATCH)` and queues a `PENDING` `APPLY_RECONCILIATION` gate.
3. Open **Reconciliation** (`/reconciliation`) and verify the incoming transaction row shows `PARTIAL MATCH` with a negative discrepancy amount.
4. Open **Approvals** in the Copilot header, review the matched discrepancy, and click **Approve & Execute**.
   - *Expected*: Invoice balance updates to `PARTIAL` on `/invoices`, and **Collected Cash** increases on `/dashboard`.

### Scenario 5: Bank Mutation CSV Upload & Full Settlement
1. On `/reconciliation`, click **Download Blank CSV Template** (`GET /api/templates/bank-csv`) to confirm the expected header: `date,sender_name,description,amount,reference`.
2. Create or paste a CSV row containing today's date, `<Client Entity>`, description referencing `<PREFIX>/<YEAR>/001`, and the exact remaining balance amount.
3. Click **Upload & Reconcile**.
   - *Expected*: Agent matches the row as `EXACT_MATCH` and queues an `APPLY_RECONCILIATION` gate.
4. Click **Approve & Execute**.
   - *Expected*: Invoice transitions to `PAID`, linked milestone transitions to `PAID`, and **Outstanding Receivables** drops accordingly on `/dashboard`.

### Scenario 6: Adaptive Tiered Billing Follow-Up
1. On `/invoices`, click **Follow Up** on any open invoice (or click **Scan Overdue Follow-Ups** on `/inbox`).
   - *Expected*: Copilot drafts a `SEND_FOLLOWUP` gate with appropriate tier (`T_MINUS_3`, `T_PLUS_3`, or `T_PLUS_7`), editable subject, and message body including balance due and payment link.
2. Adjust wording if desired and click **Approve & Execute**.
   - *Expected*: Message appears in `/inbox` filtered under the matching tier tab.

### Scenario 7: Clean-Slate Reset
1. Click **Clear All Data** in the top header.
2. Press `Escape` once to verify modal dismissal, reopen it, and click **Confirm Clear All**.
   - *Expected*: All 11 tables return to `0` rows, header reverts to **Setup Business Profile**, and `/dashboard` returns to empty state cleanly.
