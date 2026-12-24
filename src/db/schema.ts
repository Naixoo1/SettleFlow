import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
} from "drizzle-orm/pg-core";

export interface AgentPlanStep {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "waiting_approval" | "done" | "skipped" | "failed";
}

export interface AgentPlanState {
  steps: AgentPlanStep[];
  pendingIntents?: {
    prepareDpInvoice?: boolean;
    scanOverdue?: boolean;
    reconcileTransactions?: boolean;
  };
}

export const businessProfiles = pgTable("business_profiles", {
  id: text("id").primaryKey(),
  businessName: text("business_name").notNull(),
  email: text("email").notNull(),
  bankName: text("bank_name").notNull(),
  bankAccountNumber: text("bank_account_number").notNull(),
  bankAccountHolder: text("bank_account_holder").notNull(),
  invoicePrefix: text("invoice_prefix").notNull().default("INV"),
  nextInvoiceSeq: integer("next_invoice_seq").notNull().default(1),
  taxEnabled: boolean("tax_enabled").notNull().default(true),
  taxRatePercent: integer("tax_rate_percent").notNull().default(11),
  address: text("address").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

export const clients = pgTable("clients", {
  id: text("id").primaryKey(),
  companyName: text("company_name").notNull(),
  picName: text("pic_name").notNull(),
  billingEmail: text("billing_email").notNull(),
  phone: text("phone").notNull().default(""),
  address: text("address").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  clientId: text("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  sourceDocName: text("source_doc_name"),
  subtotalAmount: bigint("subtotal_amount", { mode: "number" }).notNull(),
  discountAmount: bigint("discount_amount", { mode: "number" }).notNull().default(0),
  taxRatePercent: integer("tax_rate_percent").notNull().default(11),
  taxAmount: bigint("tax_amount", { mode: "number" }).notNull().default(0),
  totalAmount: bigint("total_amount", { mode: "number" }).notNull(),
  status: text("status").notNull().default("ACTIVE"),
  createdAt: text("created_at").notNull(),
});

export const projectItems = pgTable("project_items", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  quantity: integer("quantity").notNull().default(1),
  unit: text("unit").notNull().default("unit"),
  unitPrice: bigint("unit_price", { mode: "number" }).notNull(),
  lineTotal: bigint("line_total", { mode: "number" }).notNull(),
});

export const milestones = pgTable("milestones", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  percentage: integer("percentage").notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
  dueDate: text("due_date").notNull(),
  status: text("status").notNull().default("PENDING"),
  sortOrder: integer("sort_order").notNull().default(1),
});

export const invoices = pgTable("invoices", {
  id: text("id").primaryKey(),
  invoiceNumber: text("invoice_number").notNull().unique(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  milestoneId: text("milestone_id").references(() => milestones.id, {
    onDelete: "set null",
  }),
  clientId: text("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  subtotalAmount: bigint("subtotal_amount", { mode: "number" }).notNull(),
  taxAmount: bigint("tax_amount", { mode: "number" }).notNull().default(0),
  totalAmount: bigint("total_amount", { mode: "number" }).notNull(),
  paidAmount: bigint("paid_amount", { mode: "number" }).notNull().default(0),
  dueDate: text("due_date").notNull(),
  status: text("status").notNull().default("SENT"),
  paymentLinkUrl: text("payment_link_url").notNull().default(""),
  paymentProvider: text("payment_provider").notNull().default("SIMULATOR"),
  paymentExternalId: text("payment_external_id").notNull().default(""),
  sentAt: text("sent_at"),
  paidAt: text("paid_at"),
  createdAt: text("created_at").notNull(),
});

export const bankTransactions = pgTable("bank_transactions", {
  id: text("id").primaryKey(),
  externalRef: text("external_ref").notNull().default(""),
  transactionDate: text("transaction_date").notNull(),
  senderName: text("sender_name").notNull(),
  description: text("description").notNull().default(""),
  amount: bigint("amount", { mode: "number" }).notNull(),
  source: text("source").notNull().default("CSV_UPLOAD"),
  matchedInvoiceId: text("matched_invoice_id").references(() => invoices.id, {
    onDelete: "set null",
  }),
  reconciliationStatus: text("reconciliation_status").notNull().default("UNMATCHED"),
  discrepancyAmount: bigint("discrepancy_amount", { mode: "number" }).notNull().default(0),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const communications = pgTable("communications", {
  id: text("id").primaryKey(),
  invoiceId: text("invoice_id").references(() => invoices.id, {
    onDelete: "set null",
  }),
  clientId: text("client_id").references(() => clients.id, {
    onDelete: "set null",
  }),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  tier: text("tier").notNull().default("INVOICE_SEND"),
  deliveryChannel: text("delivery_channel").notNull().default("IN_APP_SANDBOX"),
  status: text("status").notNull().default("SENT"),
  paymentLinkUrl: text("payment_link_url").notNull().default(""),
  sentAt: text("sent_at").notNull(),
  createdAt: text("created_at").notNull(),
});

export const agentRuns = pgTable("agent_runs", {
  id: text("id").primaryKey(),
  prompt: text("prompt").notNull(),
  sourceFileName: text("source_file_name"),
  mode: text("mode").notNull().default("LOCAL_FALLBACK"),
  status: text("status").notNull().default("RUNNING"),
  planJson: jsonb("plan_json").$type<AgentPlanState>().notNull(),
  summary: text("summary").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const agentSteps = pgTable("agent_steps", {
  id: text("id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => agentRuns.id, { onDelete: "cascade" }),
  stepIndex: integer("step_index").notNull(),
  stepType: text("step_type").notNull(),
  toolName: text("tool_name"),
  title: text("title").notNull(),
  inputJson: jsonb("input_json").$type<Record<string, unknown> | null>(),
  outputJson: jsonb("output_json").$type<Record<string, unknown> | null>(),
  status: text("status").notNull().default("SUCCESS"),
  durationMs: integer("duration_ms").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const approvalGates = pgTable("approval_gates", {
  id: text("id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => agentRuns.id, { onDelete: "cascade" }),
  gateType: text("gate_type").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  severity: text("severity").notNull().default("INFO"),
  payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull(),
  validationIssuesJson: jsonb("validation_issues_json")
    .$type<Array<Record<string, unknown>>>()
    .notNull(),
  status: text("status").notNull().default("PENDING"),
  decisionNotes: text("decision_notes"),
  resolvedPayloadJson: jsonb("resolved_payload_json").$type<Record<string, unknown> | null>(),
  createdAt: text("created_at").notNull(),
  resolvedAt: text("resolved_at"),
});
