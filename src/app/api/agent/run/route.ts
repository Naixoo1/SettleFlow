import { NextRequest, NextResponse } from "next/server";
import { startAgentRun } from "@/lib/agent/orchestrator";
import type { SourceDocumentFile } from "@/lib/agent/parser";
import {
  checkRateLimit,
  classifyDbError,
  getClientIp,
  getRequestBaseUrl,
  logServerError,
} from "@/lib/http";
import { inferMimeType, isValidRunUuid } from "@/lib/validation";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const maxDuration = 60;

const MAX_FILES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PROMPT_CHARS = 4000;
const MAX_RAW_TEXT_CHARS = 50000;
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
]);

export async function POST(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  const rl = checkRateLimit(`agent:${getClientIp(req)}`, 20, 60_000);
  if (!rl.allowed) {
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: "Too many agent requests. Please wait and retry." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      ),
      ws
    );
  }
  try {
    const contentType = req.headers.get("content-type") || "";
    let prompt = "";
    let rawText = "";
    let clientRunId: string | undefined;
    const files: SourceDocumentFile[] = [];

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      prompt = String(form.get("prompt") || "").trim();
      rawText = String(form.get("rawText") || "");
      const rawRunId = String(form.get("clientRunId") || "").trim();
      if (rawRunId) clientRunId = rawRunId;

      const uploaded = [...form.getAll("files"), ...form.getAll("file")].filter(
        (entry): entry is File => entry instanceof File && entry.size > 0
      );

      if (uploaded.length > MAX_FILES) {
        return finalizeWorkspaceResponse(
          NextResponse.json(
            { error: `Maximum ${MAX_FILES} files per agent run.` },
            { status: 400 }
          ),
          ws
        );
      }

      for (const file of uploaded) {
        if (file.size > MAX_FILE_BYTES) {
          return finalizeWorkspaceResponse(
            NextResponse.json(
              { error: `File "${file.name}" exceeds the 10 MB limit.` },
              { status: 400 }
            ),
            ws
          );
        }
        const mimeType = inferMimeType(file.name, file.type);
        if (!ALLOWED_MIME_TYPES.has(mimeType)) {
          return finalizeWorkspaceResponse(
            NextResponse.json(
              {
                error: `Unsupported file type for "${file.name}". Allowed: PDF, PNG, JPG, WEBP, TXT, CSV.`,
              },
              { status: 400 }
            ),
            ws
          );
        }
        const arr = await file.arrayBuffer();
        files.push({
          fileName: file.name,
          mimeType,
          buffer: Buffer.from(arr),
        });
      }
    } else {
      const body = (await req.json()) as {
        prompt?: string;
        rawText?: string;
        fileName?: string;
        clientRunId?: string;
      };
      prompt = (body.prompt || "").trim();
      rawText = body.rawText || "";
      if (body.clientRunId?.trim()) clientRunId = body.clientRunId.trim();
      if (body.fileName) {
        files.push({
          fileName: body.fileName,
          mimeType: inferMimeType(body.fileName),
          buffer: Buffer.alloc(0),
        });
      }
    }

    if (prompt.length > MAX_PROMPT_CHARS) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: `Prompt exceeds the ${MAX_PROMPT_CHARS} character limit.` },
          { status: 400 }
        ),
        ws
      );
    }
    if (rawText.length > MAX_RAW_TEXT_CHARS) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: `Pasted text exceeds the ${MAX_RAW_TEXT_CHARS} character limit.` },
          { status: 400 }
        ),
        ws
      );
    }
    if (clientRunId && !isValidRunUuid(clientRunId)) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Invalid clientRunId format. Expected UUID." },
          { status: 400 }
        ),
        ws
      );
    }

    const validFiles = files.filter((f) => f.buffer.length > 0);
    if (!prompt && !rawText && validFiles.length === 0) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Provide an instruction prompt, text, or file to run the agent." },
          { status: 400 }
        ),
        ws
      );
    }

    const joinedNames =
      files.length > 0 ? files.map((f) => f.fileName).join(", ") : null;

    const result = await startAgentRun({
      workspaceId: ws.workspaceId,
      runId: clientRunId,
      prompt: prompt || `Process uploaded file(s): ${joinedNames || "document"}`,
      fileName: joinedNames,
      mimeType: validFiles[0]?.mimeType || null,
      fileBuffer: validFiles[0]?.buffer || null,
      files: validFiles,
      rawText,
      baseUrl: getRequestBaseUrl(req),
    });

    return finalizeWorkspaceResponse(
      NextResponse.json(result, { status: 201 }),
      ws
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Duplicate runId")) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Duplicate runId. Retry with a new run." },
          { status: 409 }
        ),
        ws
      );
    }
    logServerError("api/agent/run", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Agent run failed. Please try again.") },
        { status: 500 }
      ),
      ws
    );
  }
}
