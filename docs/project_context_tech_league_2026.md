# Temporary Project Context — Tech League 2026 (Software Development)

This document captures the initial context, problem scope, and combined feature design for the browser-based web application to be developed for the **Software Development — Tech League 2026 (GDG on Campus IPB University)** competition.

## 1. Competition Overview & Requirements

| Aspect | Guidebook Requirement |
| :--- | :--- |
| **Main Theme** | *Agentic Era: Human-AI Collaboration in the Digital Economy* |
| **Product Format** | Full browser-based web application with an interactive frontend and backend logic |
| **Target Focus** | 1 core problem and 1 primary customer segment in the digital economy |
| **Development Period** | December 7, 2026 – January 6, 2027 (23:59 WIB) |
| **Post-Preliminary Status** | Code freeze on January 6, 2027; only a pitch deck is added for the Finals (January 17, 2027) |
| **Data Policy** | Must use synthetic/dummy data or licensed open data (real personal or transaction data without written consent is prohibited) |
| **Deployment Access** | Live URL (Vercel, Railway, Render, Cloud Run, etc.) accessible without login barriers or with provided demo credentials, active at least until January 19, 2027 |

## 2. Core Problem & Target Customer

- **Primary Target Customer**: Freelancers and small service-based SMEs or creative agencies (design, web development, content production, consulting) managing multiple projects and clients in parallel.
- **Core Problem**: The project administration to payment cycle (*quote-to-cash*) remains manual and fragmented, creating two interconnected bottlenecks:
  1. **Unstructured operational data prone to input errors**: Project details, client identities, budget/milestone breakdowns (BoQ/RAB), and payment terms are often scattered across different files (proposal PDFs, contracts, chats, or text notes), leading to inaccurate, incomplete, or miscalculated entries.
  2. **Cash flow delays caused by manual billing workflows**: Tracking milestones, generating invoices, reconciling payment statements, and sending overdue reminders consume productive time and are frequently missed.

## 3. Solution Concept (Combining Option #2 + #5)

An AI-agent-powered operational web assistant acting as an **administration and billing copilot** for freelancers and service-based SMEs. The system combines:

- **Core from Option #2**: Automated invoicing, payment reconciliation, and overdue invoice follow-ups.
- **Integration from Option #5**: Automated extraction, smart data entry, and document/budget validation (proposals, contracts, budgets/RAB, client records) to ensure all operational data entering the system is accurate, consistent, and valid before generating invoices or executing transactions.

### 5 Core Features

1. **Structured Data Extraction, Auto-Fill & Validation (Adapted from Option #5)**
   - Users upload unstructured documents (contract PDFs/text, project proposals, budget sheets/RAB, or client profiles).
   - The agent extracts key fields (client name and contact details, line items, installment/down-payment schedules, subtotals, tax/discounts, due dates), auto-fills database forms, and runs validation checks (required field completeness, arithmetic consistency, and alignment with contract/budget caps).
   - Missing, mismatched, or ambiguous fields are explicitly flagged for user completion or confirmation.
2. **Automated Invoice & Payment Link Generation (Option #2)**
   - The agent monitors project milestone/installment statuses in the database, generates standardized PDF invoices using validated data, and calls a sandbox payment gateway API (e.g., Midtrans/Xendit Sandbox) to create simulated payment links.
3. **Payment Reconciliation & Cash Flow Tracking (Option #2)**
   - The agent matches incoming transaction logs (dummy data/CSV upload) against open invoices to detect full payments, partial payments, amount discrepancies, or overdue bills.
4. **Adaptive Tiered Billing Follow-ups (Option #2)**
   - The agent drafts reminder emails or messages tailored to payment delay stages (T-3 friendly reminder, T+3 formal follow-up, T+7 escalation), attaching the relevant invoice details and payment link.
5. **Agent Trace Panel & Approval Gate (Human-in-the-Loop)**
   - A transparent UI displaying the agent's planned sub-tasks, real-time tool-calling execution logs (DB queries, validation checks, API calls), and an approval queue before any critical action is permanently executed.

## 4. Mapping to the 4 AI Agent Technical Criteria

| Guidebook Criterion (Page 6) | Web Application Implementation |
| :--- | :--- |
| **1. Beyond Text Generation** | The agent goes beyond chat responses by parsing files, validating data schemas, updating database states, generating PDF invoices, and triggering external APIs/webhooks. |
| **2. Tool Calling / Action Execution** | Executes programmatic tools: document parser and validator, database read/write operations (projects, clients, invoices, transactions), PDF invoice generator, sandbox payment gateway API, and email/notification delivery webhooks (sandbox). |
| **3. Reasoning & Task Decomposition** | Accepts high-level instructions (e.g., *"Process Client A's new contract, validate its budget breakdown, prepare the down-payment invoice, and follow up on last month's overdue invoices"*) and decomposes them into sequential, adaptive sub-tasks based on validation results. |
| **4. Human-in-the-Loop (Approval Gate)** | The agent pauses at mandatory checkpoints before: (a) saving extracted data with validation warnings/anomalies, (b) issuing and sending final invoices to clients, (c) sending escalation follow-up messages, and (d) marking ledger records as paid or applying late fees. |

## 5. Data Validation Requirements for SMEs / Freelancers

To guarantee accurate and valid data (the primary value-add from merging Option #5 into Option #2), the system enforces the following validation layer:

| Data Entity | Required Extracted & Filled Fields | Agent Validation Rules |
| :--- | :--- | :--- |
| **SME / Freelancer Profile** | Business/personal name, business email, bank account number (dummy), invoice numbering format, tax status (optional) | Valid email and account format; sequential invoice numbering with no duplicates |
| **Client Data** | PIC name, company/entity name, billing email, address/contact info | Duplicate client detection in database; contact format verification before dispatch |
| **Projects, Budgets (RAB) & Milestones** | Project title, item list and unit prices, total contract value, installment percentages/amounts (DP, progress, final), target dates | Installment percentages must sum to exactly 100%; line-item totals match contract value; no past due dates upon new creation |
| **Invoices & Payment Transactions** | Invoice number, project reference, billed amount, payment status, incoming transaction amount and date | Discrepancy checks (underpayment/overpayment); duplicate invoice prevention for the same milestone |

## 6. Submission & Evaluation Compliance Checklist

- **Technical Proposal (PDF)**: Maximum 10 content pages (+ 1 reference page + maximum 5 appendix pages containing 3–6 screenshots of the running application).
- **Project Poster (PNG/JPG)**: Vertical 4:5 aspect ratio (min. 1080 × 1350 px) featuring architecture/key features, UI visuals, and a QR code linking to a login-free project preview.
- **Demo Video**: 90 seconds to 3 minutes (min. 720p), recorded in **one continuous take** without cuts hiding errors, demonstrating the end-to-end flow (data extraction & validation → task decomposition & tool calling → approval gate → final execution).
- **Public Repository (GitHub/GitLab)**: Includes a complete `README.md` (project header, key features, tech stack, system prerequisites, environment variables, getting started, usage example, demo credentials, license & acknowledgments).
- **Finals Live Demo Readiness (10-minute demo + 10-minute Q&A)**: Includes a 1-click demo login button and a dummy data reset feature to ensure reliable independent judge testing and live demonstrations.

## 7. Next Decisions to Finalize

- [ ] **Application Name & Team Name**: `[TBD]`
- [ ] **Team Role Allocation (2–4 members)**: `[Frontend / Backend / AI Agent / UI-UX & Proposal]`
- [ ] **Tech Stack Selection**: `[e.g., Next.js / React, FastAPI / Node.js, PostgreSQL / Supabase, LLM API + Function Calling]`
- [ ] **Primary 1-Take Demo Scenario**: `[Define 1 end-to-end case from uploading a dummy contract document to payment reconciliation and billing approval]`
