# Research & Technical Decisions: SettleFlow (Tech League 2026)

**Feature Directory**: `specs/001-settleflow-core/`
**Date**: 2026-12-21
**Status**: Complete (all technical unknowns resolved)

This document consolidates the architectural and technical decisions for **SettleFlow**, the AI-agent-powered quote-to-cash administration and billing copilot for service SMEs and freelancers built for **Tech League 2026 (GDG on Campus IPB University)**.

---

## 1. Full-Stack Web Framework & Deployment Topology

- **Decision**: Full-stack **Next.js 15 (App Router, TypeScript)** with **React 19** and **Tailwind CSS v4**, deployed as a single application on Vercel (or any Node.js host).
- **Rationale**:
  - Eliminates cross-origin (CORS) issues and split-deploy maintenance between frontend, API routes, webhook receivers, and PDF streaming.
  - Co-locates server-only secrets (`DATABASE_URL`, `GEMINI_API_KEY`, payment/email keys) strictly inside App Router API handlers under `src/app/api/`.
  - Keeps local setup and judge verification simple: a single `npm run dev` / `npm run build` / `npm run start` lifecycle.
- **Alternatives considered**:
  - *Next.js frontend + FastAPI Python backend*: Stronger for heavy Python ML pipelines, but adds dual-deployment complexity, CORS configuration, and two cold-start surfaces without offering advantages for document parsing and tool calling handled by `@google/genai`.
  - *Vite SPA + Express/Hono API*: Viable, but loses built-in App Router layout composition, SSR-ready middleware (`src/middleware.ts`), and native Vercel zero-config routing.

---

## 2. Database Engine, ORM & Security Posture

- **Decision**: **Drizzle ORM** (`drizzle-orm/pg-core`) with a dual-driver runtime in `src/db/index.ts`:
  - **Cloud / Production**: **Supabase PostgreSQL 17** via the Transaction Pooler (`aws-0-ap-southeast-2.pooler.supabase.com:6543`, `prepare: false`) when `DATABASE_URL` is configured and does not contain a `[YOUR-` placeholder.
  - **Local / Test Fallback**: Embedded **PGlite** (`@electric-sql/pglite` in `./.pglite-data` for dev runtime, `memory://` in Vitest) when `DATABASE_URL` is absent.
  - **RLS Posture**: Row-Level Security (`ENABLE ROW LEVEL SECURITY`) is enabled on all 11 `public` tables in Supabase (`init_settleflow_schema` migration) with no public PostgREST policies, locking down browser access via `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` while server-side Drizzle executes authenticated database operations over `DATABASE_URL`.
- **Rationale**:
  - One canonical PostgreSQL schema (`src/db/schema.ts`) works identically across Supabase Postgres 17 and local/in-memory PGlite, enabling fast deterministic unit/integration testing without Docker or local `psql`.
  - `bigint({ mode: "number" })` stores all IDR monetary values as exact integers to avoid floating-point rounding drift.
  - `prepare: false` ensures compatibility with Supabase's PgBouncer transaction pooler.
  - `serverExternalPackages: ["@electric-sql/pglite"]` in `next.config.ts` prevents webpack bundling errors for WASM assets.
- **Alternatives considered**:
  - *Prisma ORM*: Heavier runtime engine and larger serverless bundle; dual Postgres/PGlite switching is more awkward than Drizzle.
  - *Direct `@supabase/supabase-js` queries only*: Would remove embedded zero-config local/in-memory testing and require duplicating SQL DDL/type definitions instead of typed Drizzle tables. (Supabase SSR helpers remain wired in `src/utils/supabase/` and `src/middleware.ts` for optional future Auth/Storage expansion.)

---

## 3. AI Agent Model & Fallback Strategy

- **Decision**: **Google Gemini API** via `@google/genai` defaulting to **`gemini-3.5-flash-lite`** (`GEMINI_MODEL`), paired with a deterministic **Local Fallback** parser and workflow planner (`src/lib/agent/parser.ts`, `src/lib/agent/orchestrator.ts`).
- **Rationale**:
  - Live connectivity probing confirmed that `gemini-2.5-flash` and `gemini-2.5-flash-lite` return HTTP `404` for new API keys (`models/gemini-2.5-flash is no longer available to new users`), while `gemini-3.5-flash-lite` responds `OK` over the standard Gemini Developer API client (`new GoogleGenAI({ apiKey })`).
  - Supports multimodal document extraction (`inlineData` for PDFs and images) and programmatic function calling across 9 typed tools.
  - The local fallback guarantees the UI, trace panel, and approval gates remain functional and never crash if `GEMINI_API_KEY` is missing, rate-limited, or offline (transparently badged `LOCAL_FALLBACK` in `agent_runs.mode` and the UI header).
- **Alternatives considered**:
  - *OpenAI / Anthropic SDK*: Viable, but `@google/genai` aligns directly with the GDG on Campus competition context and natively handles multimodal PDF/image extraction with a single SDK.
  - *Hard-fail without LLM key*: Risky during live judging demos or offline evaluation.

---

## 4. Deterministic Validation Boundary (Zero LLM Arithmetic Trust)

- **Decision**: Isolate all business validation, Rupiah arithmetic, duplicate detection, CSV parsing, invoice sequence rules, payment reconciliation matching, and follow-up tier classification inside pure TypeScript functions in `src/lib/validation.ts`, and re-execute validation inside `POST /api/approvals/[id]/resolve` before writing to the database.
- **Rationale**:
  - LLMs can miscalculate totals, silently "fix" source document discrepancies, or miss duplicate clients. Extracting raw stated figures via the LLM and verifying them deterministically ensures every anomaly (e.g., RAB sum mismatch, installment percentage != 100%, past due date, missing email) is caught accurately and blocked with HTTP `422` until the human fixes it.
  - Pure functions are unit-tested independently via Vitest (`src/lib/__tests__/validation.test.ts`).
- **Alternatives considered**:
  - *Prompt-only validation inside the LLM system prompt*: Non-deterministic and unsuitable for financial/billing integrity.

---

## 5. PDF Invoice Generation Engine

- **Decision**: Pure JavaScript A4 PDF generation using **`pdf-lib`** in `src/lib/pdf/invoice.ts`, streamed on demand via `GET /api/invoices/[id]/pdf` with `Content-Type: application/pdf` and `Cache-Control: no-store`.
- **Rationale**:
  - Zero headless browser (Puppeteer/Playwright) or native binary dependencies, making it lightweight and reliable on Vercel serverless functions and Windows dev machines.
  - Generates invoices dynamically from the latest database state (reflecting updated `paidAmount`, `balanceDue`, and `effectiveStatus`).
  - Uses `safeAscii()` sanitization with standard Helvetica/HelveticaBold fonts to guarantee stable PDF rendering without font-loading failures.
- **Alternatives considered**:
  - *Puppeteer/Playwright HTML-to-PDF*: Excessive bundle size and cold-start timeouts on serverless platforms.
  - *Client-side `window.print()`*: Does not produce a downloadable binary PDF stream suitable for API attachments or verification.

---

## 6. Hybrid External Payment & Email Integrations

- **Decision**: Default to self-contained, database-backed simulators with automatic environment-variable upgrades:
  - **Payment Links (`src/lib/integrations/payment.ts`)**: Uses Midtrans Sandbox API (`MIDTRANS_SERVER_KEY`) or Xendit Sandbox API (`XENDIT_SECRET_KEY`) when configured; otherwise creates a live interactive **Checkout Simulator** link (`/pay/[invoiceId]`) whose buttons post real webhook payloads to `POST /api/webhooks/payment`.
  - **Email Delivery (`src/lib/integrations/email.ts`)**: Always writes dispatched invoices and follow-up reminders to `communications` (rendered in `/inbox`); additionally sends via Resend HTTP API when `RESEND_API_KEY` is configured.
- **Rationale**:
  - Guarantees reliable one-take demo recording and independent judge testing even without external sandbox merchant approval, while supporting real sandbox APIs cleanly when credentials are provided.
  - Webhook callbacks from the simulator still pass through the Human-in-the-Loop `APPLY_RECONCILIATION` approval gate before altering invoice balances.
- **Alternatives considered**:
  - *Hard dependency on live Midtrans/Xendit/Resend*: Fragile if third-party sandbox APIs are slow, misconfigured, or expire before the January 17, 2027 Finals.

---

## 7. Clean-Slate Workspace & Design Token Readiness

- **Decision**:
  - Ship **zero** hardcoded synthetic personas, seed scripts, or sample files in `src/`. Every view handles an empty database gracefully and provides a header **Clear All Data** modal (`POST /api/workspace/clear`).
  - Centralize visual styling in semantic `:root` CSS custom properties (`--sf-*`) inside `src/app/globals.css`, using crisp system font stacks (no compile-time `next/font/google` network fetch).
- **Rationale**:
  - Meets the user's explicit clean-slate requirement so only real/user-uploaded records exist in Supabase.
  - Allows dropping a `DESIGN.md` file later to re-skin the entire workspace through CSS tokens without rewriting component layout logic.
  - Eliminates offline/sandbox build failures caused by unreachable Google Fonts endpoints.
- **Alternatives considered**:
  - *Auto-seeded dummy agency data*: Rejected explicitly by the user; kept outside the repository.
  - *`next/font/google` imports*: Caused `ENOTFOUND fonts.googleapis.com` build failures in restricted environments.
