# Data Model & Validation Rules: SettleFlow

**Source of Truth**: `src/db/schema.ts`, `src/db/index.ts`, `src/lib/validation.ts`
**Database**: PostgreSQL 17 (Supabase `public` schema, RLS enabled on all 11 tables) with local PGlite parity.

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    business_profiles {
        text id PK
        text business_name
        text email
        text bank_name
        text bank_account_number
        text bank_account_holder
        text invoice_prefix
        integer next_invoice_seq
        boolean tax_enabled
        integer tax_rate_percent
        text address
        text updated_at
    }

    clients ||--o{ projects : "owns"
    clients ||--o{ invoices : "billed_to"
    clients ||--o{ communications : "receives"
    projects ||--o{ project_items : "contains"
    projects ||--o{ milestones : "scheduled_as"
    projects ||--o{ invoices : "generates"
    milestones |o--o{ invoices : "billed_by"
    invoices |o--o{ bank_transactions : "reconciled_by"
    invoices |o--o{ communications : "referenced_in"
    agent_runs ||--o{ agent_steps : "logs"
    agent_runs ||--o{ approval_gates : "pauses_at"

    clients {
        text id PK
        text company_name
        text pic_name
        text billing_email
        text phone
        text address
        text created_at
    }

    projects {
        text id PK
        text client_id FK
        text title
        text description
        text source_doc_name
        bigint subtotal_amount
        bigint discount_amount
        integer tax_rate_percent
        bigint tax_amount
        bigint total_amount
        text status
        text created_at
    }

    project_items {
        text id PK
        text project_id FK
        text name
        integer quantity
        text unit
        bigint unit_price
        bigint line_total
    }

    milestones {
        text id PK
        text project_id FK
        text name
        integer percentage
        bigint amount
        text due_date
        text status
        integer sort_order
    }

    invoices {
        text id PK
        text invoice_number UK
        text project_id FK
        text milestone_id FK
        text client_id FK
        bigint subtotal_amount
        bigint tax_amount
        bigint total_amount
        bigint paid_amount
        text due_date
        text status
        text payment_link_url
        text payment_provider
        text payment_external_id
        text sent_at
        text paid_at
        text created_at
    }

    bank_transactions {
        text id PK
        text external_ref
        text transaction_date
        text sender_name
        text description
        bigint amount
        text source
        text matched_invoice_id FK
        text reconciliation_status
        bigint discrepancy_amount
        text notes
        text created_at
    }

    communications {
        text id PK
        text invoice_id FK
        text client_id FK
        text to_email
        text subject
        text body
        text tier
        text delivery_channel
        text status
        text payment_link_url
        text sent_at
        text created_at
    }

    agent_runs {
        text id PK
        text prompt
        text source_file_name
        text mode
        text status
        jsonb plan_json
        text summary
        text created_at
        text updated_at
    }

    agent_steps {
        text id PK
        text run_id FK
        integer step_index
        text step_type
        text tool_name
        text title
        jsonb input_json
        jsonb output_json
        text status
        integer duration_ms
        text created_at
    }

    approval_gates {
        text id PK
        text run_id FK
        text gate_type
        text title
        text description
        text severity
        jsonb payload_json
        jsonb validation_issues_json
        text status
        text decision_notes
        jsonb resolved_payload_json
        text created_at
        text resolved_at
    }
```

---

## 2. Table Definitions & Delete Semantics

All monetary fields use `BIGINT` mapped to integer IDR (`bigint({ mode: "number" })`). Primary keys are UUID strings (`crypto.randomUUID()`). Dates use ISO `YYYY-MM-DD` strings; timestamps use ISO 8601 UTC strings.

| Table | Purpose | Foreign Keys & Delete Behavior | Key Constraints / Defaults |
| :--- | :--- | :--- | :--- |
| `business_profiles` | SME / freelancer identity, dummy/real bank details, invoice sequence, tax settings | None | `invoice_prefix` default `'INV'`, `next_invoice_seq` default `1`, `tax_enabled` default `true`, `tax_rate_percent` default `11` |
| `clients` | Client company/entity records and billing PIC contact | None | Required `company_name`, `pic_name`, `billing_email` |
| `projects` | Validated project contracts & financial summaries | `client_id -> clients.id` (`ON DELETE CASCADE`) | `status` default `'ACTIVE'` (`DRAFT`, `ACTIVE`, `COMPLETED`) |
| `project_items` | BoQ / RAB line items tied to a project | `project_id -> projects.id` (`ON DELETE CASCADE`) | `quantity` default `1`, `unit` default `'unit'`, `line_total = quantity * unit_price` |
| `milestones` | Payment terms (DP, progress, final) | `project_id -> projects.id` (`ON DELETE CASCADE`) | `status` default `'PENDING'`, `sort_order` default `1` |
| `invoices` | Issued billing records and payment link metadata | `project_id -> projects.id` (`CASCADE`), `milestone_id -> milestones.id` (`SET NULL`), `client_id -> clients.id` (`CASCADE`) | `invoice_number` `UNIQUE`, `paid_amount` default `0`, `payment_provider` default `'SIMULATOR'` |
| `bank_transactions` | Incoming bank mutations from CSV uploads or payment webhooks | `matched_invoice_id -> invoices.id` (`SET NULL`) | `source` (`CSV_UPLOAD`, `WEBHOOK_SIMULATOR`, `MIDTRANS_WEBHOOK`, `XENDIT_WEBHOOK`), `reconciliation_status` default `'UNMATCHED'` |
| `communications` | Dispatched invoices and tiered follow-up messages (In-App Client Inbox) | `invoice_id -> invoices.id` (`SET NULL`), `client_id -> clients.id` (`SET NULL`) | `tier` (`INVOICE_SEND`, `T_MINUS_3`, `T_PLUS_3`, `T_PLUS_7`), `delivery_channel` (`IN_APP_SANDBOX`, `RESEND`) |
| `agent_runs` | High-level agent executions, decomposed plans, and continuation intents | None | `mode` (`GEMINI_LIVE`, `LOCAL_FALLBACK`), `status` (`RUNNING`, `WAITING_APPROVAL`, `COMPLETED`, `FAILED`), `plan_json` (`AgentPlanState`) |
| `agent_steps` | Ordered chronological trace logs for UI transparency | `run_id -> agent_runs.id` (`CASCADE`) | `step_type` (`PLAN`, `THOUGHT`, `TOOL_CALL`, `TOOL_RESULT`, `GATE_PAUSED`, `GATE_RESUMED`, `ERROR`), `duration_ms` |
| `approval_gates` | Human-in-the-Loop checkpoints pausing critical actions | `run_id -> agent_runs.id` (`CASCADE`) | `gate_type` (`SAVE_VALIDATED_PROJECT`, `ISSUE_AND_SEND_INVOICE`, `SEND_FOLLOWUP`, `APPLY_RECONCILIATION`), `severity` (`INFO`, `WARNING`, `CRITICAL`), `status` (`PENDING`, `APPROVED`, `REJECTED`) |

---

## 3. State Transitions

```mermaid
stateDiagram-v2
    direction LR

    state "Milestone Lifecycle" as MS {
        [*] --> PENDING
        PENDING --> INVOICED: "ISSUE_AND_SEND_INVOICE approved"
        INVOICED --> PAID: "APPLY_RECONCILIATION reaches full total"
    }

    state "Invoice Lifecycle" as INV {
        [*] --> SENT: "Gate approved"
        SENT --> OVERDUE: "dueDate < today (effective)"
        SENT --> PARTIAL: "0 < paidAmount < totalAmount"
        OVERDUE --> PARTIAL: "Partial reconciliation approved"
        SENT --> PAID: "paidAmount >= totalAmount"
        PARTIAL --> PAID: "Remaining balance approved"
        OVERDUE --> PAID: "Full balance approved"
    }

    state "Agent Run & Gate Lifecycle" as AGT {
        [*] --> RUNNING
        RUNNING --> WAITING_APPROVAL: "Gate created (PENDING)"
        WAITING_APPROVAL --> WAITING_APPROVAL: "Gate approved, downstream gates queued"
        WAITING_APPROVAL --> COMPLETED: "All gates resolved or rejected"
        RUNNING --> COMPLETED: "No approval actions needed"
    }
```

### Derived Invoice Effective Status (`computeInvoiceEffectiveStatus`)
Computed on read relative to `todayISODate()`:
1. If stored status is `PAID`, `CANCELLED`, `DRAFT`, or `PENDING_APPROVAL`, return stored status.
2. If `paidAmount >= totalAmount && totalAmount > 0`, return `PAID`.
3. If `dueDate < todayISO`, return `OVERDUE`.
4. If `paidAmount > 0`, return `PARTIAL`.
5. Otherwise return stored status (`SENT`).

---

## 4. Deterministic Validation Rules (`src/lib/validation.ts`)

| Entity | Rule Code | Severity | Condition & Enforcement |
| :--- | :--- | :--- | :--- |
| Business Profile | `PROFILE_NAME_REQUIRED` | error | `businessName.trim().length >= 2` |
| Business Profile | `PROFILE_EMAIL_INVALID` | error | Matches `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` |
| Business Profile | `PROFILE_BANK_REQUIRED` | error | `bankName.trim().length >= 2` |
| Business Profile | `PROFILE_ACCOUNT_INVALID` | error | At least 6 numeric digits in `bankAccountNumber` |
| Business Profile | `PROFILE_HOLDER_REQUIRED` | error | `bankAccountHolder.trim().length >= 2` |
| Business Profile | `PROFILE_PREFIX_INVALID` | error | Matches `/^[A-Za-z0-9/_-]{2,20}$/` |
| Business Profile | `PROFILE_SEQ_INVALID` | error | Integer `>= 1` |
| Business Profile | `PROFILE_TAX_INVALID` | error | `0 <= taxRatePercent <= 100` |
| Client | `CLIENT_COMPANY_REQUIRED` | error | `companyName.trim().length >= 2` |
| Client | `CLIENT_PIC_REQUIRED` | error | `picName.trim().length >= 2` |
| Client | `CLIENT_EMAIL_INVALID` | error | Valid billing email required before save/dispatch |
| Client | `DUPLICATE_CLIENT_DETECTED` | warning | Normalized `companyName` OR lowercase `billingEmail` matches existing row (manual `POST /api/clients` returns HTTP `409` unless `allowDuplicate: true`) |
| Project / RAB | `PROJECT_TITLE_REQUIRED` | error | `projectTitle.trim().length >= 2` |
| Project / RAB | `RAB_ITEMS_REQUIRED` | error | At least 1 line item |
| Project / RAB | `RAB_ITEM_NAME_REQUIRED` | error | Non-empty description per line item |
| Project / RAB | `RAB_ITEM_QTY_INVALID` | error | `quantity > 0` |
| Project / RAB | `RAB_ITEM_PRICE_INVALID` | error | `unitPrice >= 0` |
| Project / RAB | `RAB_LINE_TOTAL_MISMATCH` | error | Provided `lineTotal` must equal `Math.round(quantity * unitPrice)` |
| Project / RAB | `DISCOUNT_EXCEEDS_SUBTOTAL` | error | `discountAmount <= computedSubtotal` |
| Project / RAB | `RAB_SUBTOTAL_MISMATCH` | error | Provided `statedSubtotal` must equal sum of line totals (exact Rp variance reported) |
| Project / RAB | `CONTRACT_TOTAL_MISMATCH` | error | Provided `statedTotal` must equal `(computedSubtotal - discountAmount) + round((subtotal - discount) * taxRate / 100)` |
| Milestones | `MILESTONES_REQUIRED` | error | At least 1 milestone |
| Milestones | `MILESTONE_NAME_REQUIRED` | error | Non-empty name |
| Milestones | `MILESTONE_PERCENTAGE_RANGE` | error | `1 <= percentage <= 100` |
| Milestones | `MILESTONE_DUE_DATE_INVALID` | error | Valid `YYYY-MM-DD` format |
| Milestones | `PAST_DUE_DATE` | error | `dueDate >= todayISO` on new creation |
| Milestones | `MILESTONE_PERCENTAGE_SUM` | error | Sum of rounded percentages must equal **exactly `100`** |
| Milestones | `MILESTONE_AMOUNT_ALIGNMENT` | warning | Stated milestone amount differs by `> Rp 100` from `round(totalAmount * pct / 100)` (recalculated on save) |
| Invoices | `DUPLICATE_MILESTONE_INVOICE` | error | Prevents creating more than one non-`CANCELLED` invoice per `milestoneId` |

### Reconciliation Matching Priority (`reconcileTransactionsAgainstInvoices`)
1. Direct `invoiceNumber` substring in `${description} ${externalRef} ${senderName}` (case-insensitive).
2. Normalized `clientName` or `picName` match (if multiple open invoices for that client, prefers exact remaining balance match).
3. Unique exact remaining balance match (`totalAmount - paidAmount === amount`).

Classification relative to `remaining = totalAmount - paidAmount`:
- `tx.amount === remaining`: `EXACT_MATCH` (`discrepancyAmount = 0`)
- `tx.amount < remaining`: `PARTIAL_MATCH` (`discrepancyAmount = tx.amount - remaining`, negative)
- `tx.amount > remaining`: `OVERPAYMENT` (`discrepancyAmount = tx.amount - remaining`, positive)
- No candidate found: `UNMATCHED`

### Follow-Up Tier Classification (`classifyFollowupTier`)
Applies only to open invoices with `balanceDue > 0` (`daysPastDue = diffDays(todayISO, dueDate)`):
- `daysPastDue >= 7`: `T_PLUS_7` (Escalation notice, severity `CRITICAL`)
- `1 <= daysPastDue <= 6`: `T_PLUS_3` (Formal overdue follow-up, severity `WARNING`)
- `-3 <= daysPastDue <= 0`: `T_MINUS_3` (Friendly reminder, severity `INFO`)
- `daysPastDue < -3`: `null` (not yet due for follow-up)

---

## 5. Security & Row-Level Security (RLS) Notes

- All 11 tables in Supabase `public` schema have `ENABLE ROW LEVEL SECURITY` active with **no permissive `anon` or `authenticated` policies**.
- Result: Direct browser queries using `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` return zero rows (safe against accidental public data exposure). All reads/writes run server-side through Next.js API routes via Drizzle ORM over `DATABASE_URL`.
- When adding multi-tenant Supabase Auth later, add `user_id`/`org_id` columns and explicit `auth.uid()` RLS policies before exposing tables directly to browser clients.
