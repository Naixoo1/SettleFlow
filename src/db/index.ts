import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type AppDb =
  | PostgresJsDatabase<typeof schema>
  | PgliteDatabase<typeof schema>;

type DbDriver = "postgres" | "pglite";

export interface DatabaseUrlDiagnostic {
  url: string | null;
  source: string | null;
  reason: "missing" | "placeholder" | "invalid_protocol" | null;
}

interface DbContainer {
  db: AppDb;
  driver: DbDriver;
  ephemeral: boolean;
  urlSource: string | null;
  urlReason: DatabaseUrlDiagnostic["reason"];
  pglite?: PGlite;
  initPromise?: Promise<void>;
}

const globalForDb = globalThis as unknown as {
  __settleflowDb?: DbContainer;
};

const DB_URL_ENV_KEYS = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
  "SUPABASE_DB_URL",
] as const;

export function inspectDatabaseUrlConfig(
  env: Partial<NodeJS.ProcessEnv> = process.env
): DatabaseUrlDiagnostic {
  let lastReason: DatabaseUrlDiagnostic["reason"] = null;
  for (const key of DB_URL_ENV_KEYS) {
    let raw = env[key]?.trim();
    if (!raw) continue;
    const prefixRe = new RegExp(`^${key}\\s*=\\s*`, "i");
    raw = raw.replace(prefixRe, "").trim();
    if (
      (raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith("'") && raw.endsWith("'"))
    ) {
      raw = raw.slice(1, -1).trim();
    }
    if (!raw) continue;
    if (raw.includes("[YOUR-")) {
      lastReason = "placeholder";
      continue;
    }
    if (!/^postgres(?:ql)?:\/\//i.test(raw)) {
      lastReason = "invalid_protocol";
      continue;
    }
    return { url: raw, source: key, reason: null };
  }
  return { url: null, source: null, reason: lastReason ?? "missing" };
}

export function getConfiguredDatabaseUrl(
  env: Partial<NodeJS.ProcessEnv> = process.env
): string | null {
  return inspectDatabaseUrlConfig(env).url;
}

// shortcut: serverless PGlite falls back to memory:// to avoid EROFS on /var/task; set DATABASE_URL in Vercel for persistent Supabase storage.
export function resolvePgliteDataDir(
  env: Partial<NodeJS.ProcessEnv> = process.env
): string {
  return env.VITEST || env.VERCEL || env.AWS_LAMBDA_FUNCTION_NAME
    ? "memory://"
    : "./.pglite-data";
}

const NON_PG_STARTUP_PARAMS = [
  "pgbouncer",
  "supa",
  "connection_limit",
  "pool_timeout",
  "schema",
  "channel_binding",
  "sslmode",
  "sslrootcert",
] as const;

function repairUnencodedPassword(rawUrl: string): string {
  const schemeEnd = rawUrl.indexOf("://");
  if (schemeEnd < 0) return rawUrl;
  const afterScheme = rawUrl.slice(schemeEnd + 3);
  const atIndex = afterScheme.lastIndexOf("@");
  if (atIndex < 0) return rawUrl;
  const userInfo = afterScheme.slice(0, atIndex);
  const hostAndTail = afterScheme.slice(atIndex + 1);
  const colonIndex = userInfo.indexOf(":");
  if (colonIndex < 0) return rawUrl;
  const user = userInfo.slice(0, colonIndex);
  const pass = userInfo.slice(colonIndex + 1);
  const safePass = pass.replace(/%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-._~%]/g, (ch) =>
    encodeURIComponent(ch)
  );
  return `${rawUrl.slice(0, schemeEnd + 3)}${user}:${safePass}@${hostAndTail}`;
}

export function normalizePostgresUrl(rawUrl: string): {
  url: string;
  ssl: "require" | false;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    parsed = new URL(repairUnencodedPassword(rawUrl));
  }
  const sslmode = parsed.searchParams.get("sslmode")?.toLowerCase();
  for (const param of NON_PG_STARTUP_PARAMS) {
    parsed.searchParams.delete(param);
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
  const ssl: "require" | false = !isLocal && sslmode !== "disable" ? "require" : false;
  return { url: parsed.toString(), ssl };
}

function createPostgresClient(rawUrl: string) {
  const { url, ssl } = normalizePostgresUrl(rawUrl);
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  return postgres(url, {
    prepare: false,
    ssl,
    connect_timeout: 10,
    max: isServerless ? 3 : 10,
  });
}

function createDbContainer(): DbContainer {
  const diag = inspectDatabaseUrlConfig();
  if (diag.url) {
    const client = createPostgresClient(diag.url);
    const db = drizzlePostgres(client, { schema });
    return {
      db,
      driver: "postgres",
      ephemeral: false,
      urlSource: diag.source,
      urlReason: diag.reason,
    };
  }

  const dataDir = resolvePgliteDataDir();
  const pglite = new PGlite(dataDir);
  const db = drizzlePglite(pglite, { schema });
  const ephemeral = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  return {
    db,
    driver: "pglite",
    pglite,
    ephemeral,
    urlSource: diag.source,
    urlReason: diag.reason,
  };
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

export function getDbDriverInfo(): {
  driver: DbDriver;
  ephemeral: boolean;
  urlSource: string | null;
  urlReason: DatabaseUrlDiagnostic["reason"];
} {
  const container = getContainer();
  return {
    driver: container.driver,
    ephemeral: container.ephemeral,
    urlSource: container.urlSource,
    urlReason: container.urlReason,
  };
}

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS business_profiles (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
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
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
    company_name TEXT NOT NULL,
    pic_name TEXT NOT NULL,
    billing_email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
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
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    unit TEXT NOT NULL DEFAULT 'unit',
    unit_price BIGINT NOT NULL,
    line_total BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS milestones (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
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
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
    invoice_number TEXT NOT NULL,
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
    client_access_token TEXT NOT NULL DEFAULT '',
    client_confirmation_status TEXT NOT NULL DEFAULT 'UNCONFIRMED',
    client_confirmed_at TEXT,
    client_note TEXT NOT NULL DEFAULT '',
    sent_at TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bank_transactions (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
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
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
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
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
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
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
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
    workspace_id TEXT NOT NULL DEFAULT 'legacy-default',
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

const MIGRATION_STATEMENTS = [
  `ALTER TABLE business_profiles ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE clients ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE project_items ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE milestones ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE communications ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE agent_steps ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE approval_gates ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy-default'`,
  `ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_invoice_number_key`,
  `ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_invoice_number_unique`,
  `CREATE UNIQUE INDEX IF NOT EXISTS invoices_workspace_number_uidx ON invoices (workspace_id, invoice_number)`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS client_access_token TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS client_confirmation_status TEXT NOT NULL DEFAULT 'UNCONFIRMED'`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS client_confirmed_at TEXT`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS client_note TEXT NOT NULL DEFAULT ''`,
  `CREATE UNIQUE INDEX IF NOT EXISTS invoices_client_token_uidx ON invoices (client_access_token) WHERE client_access_token <> ''`,
  `CREATE UNIQUE INDEX IF NOT EXISTS business_profiles_workspace_uidx ON business_profiles (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS clients_workspace_idx ON clients (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS projects_workspace_idx ON projects (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS project_items_workspace_idx ON project_items (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS milestones_workspace_idx ON milestones (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS invoices_workspace_idx ON invoices (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS bank_transactions_workspace_idx ON bank_transactions (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS communications_workspace_idx ON communications (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS agent_runs_workspace_idx ON agent_runs (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS agent_steps_workspace_idx ON agent_steps (workspace_id)`,
  `CREATE INDEX IF NOT EXISTS approval_gates_workspace_idx ON approval_gates (workspace_id)`,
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
        for (const migration of MIGRATION_STATEMENTS) {
          await container.pglite.exec(migration);
        }
      } else if (process.env.AUTO_RUN_DDL !== "false") {
        const databaseUrl = getConfiguredDatabaseUrl();
        if (!databaseUrl) {
          throw new Error("DATABASE_URL is not configured.");
        }
        const sql = createPostgresClient(databaseUrl);
        try {
          for (const ddl of DDL_STATEMENTS) {
            await sql.unsafe(ddl);
          }
          for (const migration of MIGRATION_STATEMENTS) {
            await sql.unsafe(migration);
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

export async function clearAllWorkspaceData(workspaceId: string): Promise<void> {
  const db = await ensureDbReady();
  await db.delete(approvalGates).where(eq(approvalGates.workspaceId, workspaceId));
  await db.delete(agentSteps).where(eq(agentSteps.workspaceId, workspaceId));
  await db.delete(agentRuns).where(eq(agentRuns.workspaceId, workspaceId));
  await db.delete(communications).where(eq(communications.workspaceId, workspaceId));
  await db.delete(bankTransactions).where(eq(bankTransactions.workspaceId, workspaceId));
  await db.delete(invoices).where(eq(invoices.workspaceId, workspaceId));
  await db.delete(milestones).where(eq(milestones.workspaceId, workspaceId));
  await db.delete(projectItems).where(eq(projectItems.workspaceId, workspaceId));
  await db.delete(projects).where(eq(projects.workspaceId, workspaceId));
  await db.delete(clients).where(eq(clients.workspaceId, workspaceId));
  await db.delete(businessProfiles).where(eq(businessProfiles.workspaceId, workspaceId));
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
