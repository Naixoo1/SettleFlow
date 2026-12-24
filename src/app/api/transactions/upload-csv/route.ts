import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import { bankTransactions } from "@/db/schema";
import { startAgentRun } from "@/lib/agent/orchestrator";
import {
  checkRateLimit,
  classifyDbError,
  getClientIp,
  getRequestBaseUrl,
  logServerError,
} from "@/lib/http";
import { buildTxFingerprint, parseBankCsv } from "@/lib/validation";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

const MAX_CSV_BYTES = 1024 * 1024;

export async function POST(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  const rl = checkRateLimit(`csv:${getClientIp(req)}`, 20, 60_000);
  if (!rl.allowed) {
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: "Too many CSV uploads. Please wait and retry." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      ),
      ws
    );
  }
  try {
    const db = await ensureDbReady();
    const contentType = req.headers.get("content-type") || "";
    let csvText = "";
    let triggerReconcile = true;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      const raw = form.get("csvText");
      const auto = form.get("reconcile");
      if (auto === "false") triggerReconcile = false;

      if (file instanceof File) {
        csvText = await file.text();
      } else if (typeof raw === "string") {
        csvText = raw;
      }
    } else {
      const body = (await req.json()) as { csvText?: string; reconcile?: boolean };
      csvText = body.csvText || "";
      if (body.reconcile === false) triggerReconcile = false;
    }

    if (!csvText.trim()) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "CSV file or CSV text is required." },
          { status: 400 }
        ),
        ws
      );
    }
    if (Buffer.byteLength(csvText, "utf8") > MAX_CSV_BYTES) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "CSV payload exceeds the 1 MB limit." },
          { status: 400 }
        ),
        ws
      );
    }

    if (triggerReconcile) {
      const runResult = await startAgentRun({
        workspaceId: ws.workspaceId,
        prompt: "Reconcile uploaded bank mutation CSV against open invoices.",
        fileName: "bank_mutation.csv",
        mimeType: "text/csv",
        rawText: csvText,
        baseUrl: getRequestBaseUrl(req),
      });
      return finalizeWorkspaceResponse(
        NextResponse.json({ ok: true, runResult }, { status: 201 }),
        ws
      );
    }

    const parsed = parseBankCsv(csvText);
    if (parsed.rows.length === 0) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: parsed.errors[0] || "No valid transaction rows found." },
          { status: 422 }
        ),
        ws
      );
    }

    const existingRows = await db
      .select()
      .from(bankTransactions)
      .where(eq(bankTransactions.workspaceId, ws.workspaceId));
    const seen = new Set(existingRows.map((r) => buildTxFingerprint(r)));
    let insertedCount = 0;
    let skippedDuplicates = 0;
    const now = new Date().toISOString();

    for (const row of parsed.rows) {
      const fp = buildTxFingerprint(row);
      if (seen.has(fp)) {
        skippedDuplicates += 1;
        continue;
      }
      seen.add(fp);
      insertedCount += 1;
      await db.insert(bankTransactions).values({
        id: crypto.randomUUID(),
        workspaceId: ws.workspaceId,
        externalRef: row.externalRef || "",
        transactionDate: row.transactionDate,
        senderName: row.senderName,
        description: row.description,
        amount: row.amount,
        source: "CSV_UPLOAD",
        reconciliationStatus: "UNMATCHED",
        discrepancyAmount: 0,
        notes: "",
        createdAt: now,
      });
    }

    return finalizeWorkspaceResponse(
      NextResponse.json({
        ok: true,
        insertedCount,
        skippedDuplicates,
        warnings: parsed.errors,
      }),
      ws
    );
  } catch (error) {
    logServerError("api/transactions/upload-csv", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to process CSV upload.") },
        { status: 500 }
      ),
      ws
    );
  }
}
