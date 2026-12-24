import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type AppDb =
  | PostgresJsDatabase<typeof schema>
  | PgliteDatabase<typeof schema>;

type DbDriver = "postgres" | "pglite";

interface DbContainer {
  db: AppDb;
  driver: DbDriver;
  ephemeral: boolean;
  pglite?: PGlite;
  initPromise?: Promise<void>;
}

const globalForDb = globalThis as unknown as {
  __settleflowDb?: DbContainer;
};

function getConfiguredDatabaseUrl(): string | null {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw || raw.includes("[YOUR-")) {
    return null;
  }
  return raw;
}

// shortcut: serverless PGlite falls back to memory:// to avoid EROFS on /var/task; set DATABASE_URL in Vercel for persistent Supabase storage.
export function resolvePgliteDataDir(
  env: Partial<NodeJS.ProcessEnv> = process.env
): string {
  return env.VITEST || env.VERCEL || env.AWS_LAMBDA_FUNCTION_NAME
    ? "memory://"
    : "./.pglite-data";
}

function createDbContainer(): DbContainer {
  const databaseUrl = getConfiguredDatabaseUrl();
  if (databaseUrl) {
    const client = postgres(databaseUrl, { prepare: false });
    const db = drizzlePostgres(client, { schema });
    return { db, driver: "postgres", ephemeral: false };
  }

  const dataDir = resolvePgliteDataDir();
  const pglite = new PGlite(dataDir);
  const db = drizzlePglite(pglite, { schema });
  return { db, driver: "pglite", pglite, ephemeral: dataDir === "memory://" };
}

function getContainer(): DbContainer {
  if (!globalForDb.__settleflowDb) {
    globalForDb.__settleflowDb = createDbContainer();
  }
  return globalForDb.__settleflowDb;
}

export function getDb(): AppDb {
  return getContainer().db;
}

export function getDbDriverInfo(): { driver: DbDriver; ephemeral: boolean } {
  const container = getContainer();
  return { driver: container.driver, ephemeral: container.ephemeral };
}

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS business_profiles (
    id TEXT PRIMARY KEY,
    business_name TEXT NOT NULL,
    email TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    bank_account_number TEXT NOT NULL,
    bank_account_holder TEXT NOT NULL,
    invoice_prefix TEXT NOT NULL DEFAULT 'INV',
    next_invoice_seq INTEGER NOT NULL DEFAULT 1,
    tax_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    tax_rate_percent INTEGER NOT NULL DEFAULT 11,
    address TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    company_name TEXT NOT NULL,
    pic_name TEXT NOT NULL,
    billing_email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    source_doc_name TEXT,
    subtotal_amount BIGINT NOT NULL,
    discount_amount BIGINT NOT NULL DEFAULT 0,
    tax_rate_percent INTEGER NOT NULL DEFAULT 11,
    tax_amount BIGINT NOT NULL DEFAULT 0,
    total_amount BIGINT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS project_items (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    unit TEXT NOT NULL DEFAULT 'unit',
    unit_price BIGINT NOT NULL,
    line_total BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS milestones (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    percentage INTEGER NOT NULL,
    amount BIGINT NOT NULL,
    due_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    sort_order INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    invoice_number TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    milestone_id TEXT REFERENCES milestones(id) ON DELETE SET NULL,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    subtotal_amount BIGINT NOT NULL,
    tax_amount BIGINT NOT NULL DEFAULT 0,
    total_amount BIGINT NOT NULL,
    paid_amount BIGINT NOT NULL DEFAULT 0,
    due_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'SENT',
    payment_link_url TEXT NOT NULL DEFAULT '',
    payment_provider TEXT NOT NULL DEFAULT 'SIMULATOR',
    payment_external_id TEXT NOT NULL DEFAULT '',
    sent_at TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bank_transactions (
    id TEXT PRIMARY KEY,
    external_ref TEXT NOT NULL DEFAULT '',
    transaction_date TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    amount BIGINT NOT NULL,
    source TEXT NOT NULL DEFAULT 'CSV_UPLOAD',
    matched_invoice_id TEXT REFERENCES invoices(id) ON DELETE SET NULL,
    reconciliation_status TEXT NOT NULL DEFAULT 'UNMATCHED',
    discrepancy_amount BIGINT NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS communications (
    id TEXT PRIMARY KEY,
    invoice_id TEXT REFERENCES invoices(id) ON DELETE SET NULL,
    client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    tier TEXT NOT NULL DEFAULT 'INVOICE_SEND',
    delivery_channel TEXT NOT NULL DEFAULT 'IN_APP_SANDBOX',
    status TEXT NOT NULL DEFAULT 'SENT',
    payment_link_url TEXT NOT NULL DEFAULT '',
    sent_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agent_runs (
    id TEXT PRIMARY KEY,
    prompt TEXT NOT NULL,
    source_file_name TEXT,
    mode TEXT NOT NULL DEFAULT 'LOCAL_FALLBACK',
    status TEXT NOT NULL DEFAULT 'RUNNING',
    plan_json JSONB NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agent_steps (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
    step_index INTEGER NOT NULL,
    step_type TEXT NOT NULL,
    tool_name TEXT,
    title TEXT NOT NULL,
    input_json JSONB,
    output_json JSONB,
    status TEXT NOT NULL DEFAULT 'SUCCESS',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS approval_gates (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
    gate_type TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'INFO',
    payload_json JSONB NOT NULL,
    validation_issues_json JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    decision_notes TEXT,
    resolved_payload_json JSONB,
    created_at TEXT NOT NULL,
    resolved_at TEXT
  )`,
];

export async function ensureDbReady(): Promise<AppDb> {
  const container = getContainer();
  if (!container.initPromise) {
    container.initPromise = (async () => {
      if (container.driver === "pglite" && container.pglite) {
        await container.pglite.waitReady;
        for (const ddl of DDL_STATEMENTS) {
          await container.pglite.exec(ddl);
        }
      } else if (process.env.AUTO_RUN_DDL !== "false") {
        const databaseUrl = getConfiguredDatabaseUrl();
        if (!databaseUrl) {
          throw new Error("DATABASE_URL is not configured.");
        }
        const sql = postgres(databaseUrl, { prepare: false });
        try {
          for (const ddl of DDL_STATEMENTS) {
            await sql.unsafe(ddl);
          }
        } finally {
          await sql.end({ timeout: 5 });
        }
      }
    })().catch((err) => {
      container.initPromise = undefined;
      throw err;
    });
  }
  await container.initPromise;
  return container.db;
}

export async function clearAllWorkspaceData(): Promise<void> {
  const db = await ensureDbReady();
  await db.delete(approvalGates);
  await db.delete(agentSteps);
  await db.delete(agentRuns);
  await db.delete(communications);
  await db.delete(bankTransactions);
  await db.delete(invoices);
  await db.delete(milestones);
  await db.delete(projectItems);
  await db.delete(projects);
  await db.delete(clients);
  await db.delete(businessProfiles);
}

const {
  approvalGates,
  agentSteps,
  agentRuns,
  communications,
  bankTransactions,
  invoices,
  milestones,
  projectItems,
  projects,
  clients,
  businessProfiles,
} = schema;
