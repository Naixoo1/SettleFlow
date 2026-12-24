import crypto from "crypto";
import { NextRequest } from "next/server";

export function getRequestBaseUrl(req: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  const proto = req.headers.get("x-forwarded-proto") || "http";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (host) return `${proto}://${host}`;
  return req.nextUrl.origin;
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "local";
}

// shortcut: in-memory per-instance limiter; upgrade to Upstash Redis for multi-instance production rate limiting.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  nowMs: number = Date.now()
): { allowed: boolean; retryAfterSec: number } {
  if (rateBuckets.size > 500) {
    for (const [k, v] of rateBuckets) {
      if (v.resetAt <= nowMs) rateBuckets.delete(k);
    }
  }
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= nowMs) {
    rateBuckets.set(key, { count: 1, resetAt: nowMs + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAdminAccess(req: NextRequest): boolean {
  const token = process.env.ADMIN_ACCESS_TOKEN?.trim();
  if (!token) return true;
  const headerToken = req.headers.get("x-admin-token")?.trim();
  if (headerToken && safeEqual(headerToken, token)) return true;
  const auth = req.headers.get("authorization")?.trim() || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return safeEqual(auth.slice(7).trim(), token);
  }
  return false;
}

export function verifyPaymentWebhook(
  req: NextRequest,
  body: Record<string, unknown>
): { ok: boolean; error?: string } {
  const provider = String(body.provider || "").toUpperCase();
  const midtransKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  const xenditToken = process.env.XENDIT_WEBHOOK_TOKEN?.trim();
  const allowSim = process.env.ALLOW_PAYMENT_SIMULATOR !== "false";

  if (provider === "SIMULATOR" && !allowSim) {
    return { ok: false, error: "Payment simulator is disabled in this environment." };
  }

  const looksMidtrans =
    provider === "MIDTRANS" ||
    typeof body.signature_key === "string" ||
    (Boolean(body.order_id) && Boolean(body.status_code));
  if (looksMidtrans && midtransKey) {
    const orderId = String(body.order_id || "");
    const statusCode = String(body.status_code || "");
    const grossAmount = String(body.gross_amount ?? "");
    const provided = String(body.signature_key || "");
    const expected = crypto
      .createHash("sha512")
      .update(`${orderId}${statusCode}${grossAmount}${midtransKey}`)
      .digest("hex");
    if (!provided || !safeEqual(provided.toLowerCase(), expected.toLowerCase())) {
      return { ok: false, error: "Invalid Midtrans webhook signature." };
    }
    return { ok: true };
  }

  const headerXenditToken = req.headers.get("x-callback-token")?.trim();
  if ((provider === "XENDIT" || headerXenditToken) && xenditToken) {
    if (!headerXenditToken || !safeEqual(headerXenditToken, xenditToken)) {
      return { ok: false, error: "Invalid Xendit webhook callback token." };
    }
    return { ok: true };
  }

  return { ok: true };
}

export type DbErrorCode =
  | "DB_AUTH_FAILED"
  | "DB_POOLER_REJECTED"
  | "DB_STARTUP_PARAM"
  | "DB_INVALID_URL"
  | "DB_TLS_ERROR"
  | "DB_TIMEOUT"
  | "DB_NETWORK_UNREACHABLE"
  | "DB_UNREACHABLE"
  | "DB_STARTING_UP"
  | "DB_STORAGE_UNAVAILABLE"
  | "DB_UNKNOWN";

function collectErrorSignals(error: unknown): {
  combined: string;
  safeCode: string | null;
  causeSummary: string;
} {
  const parts: string[] = [];
  const causeParts: string[] = [];
  let safeCode: string | null = null;
  const visited = new Set<unknown>();

  const walk = (node: unknown, depth: number) => {
    if (!node || depth > 5 || visited.has(node)) return;
    visited.add(node);

    if (typeof node === "object") {
      const rec = node as {
        message?: unknown;
        code?: unknown;
        errno?: unknown;
        name?: unknown;
        cause?: unknown;
        errors?: unknown;
      };
      const nameStr = typeof rec.name === "string" ? rec.name : "";
      const msgStr = typeof rec.message === "string" ? rec.message : "";
      const codeStr =
        typeof rec.code === "string" || typeof rec.code === "number"
          ? String(rec.code).trim()
          : "";
      const errnoStr =
        typeof rec.errno === "string" || typeof rec.errno === "number"
          ? String(rec.errno).trim()
          : "";

      if (nameStr) parts.push(nameStr);
      if (msgStr) parts.push(msgStr);
      if (codeStr) parts.push(codeStr);
      if (errnoStr) parts.push(errnoStr);

      if (codeStr && /^[A-Z0-9_]{2,32}$/i.test(codeStr)) {
        safeCode = codeStr.toUpperCase();
      } else if (errnoStr && /^[A-Z0-9_]{2,32}$/i.test(errnoStr) && !/^\d+$/.test(errnoStr)) {
        safeCode = errnoStr.toUpperCase();
      }

      if (depth > 0 && (msgStr || codeStr)) {
        const redactedMsg = msgStr.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-db-url]");
        causeParts.push(codeStr ? `[${codeStr}] ${redactedMsg}` : redactedMsg);
      }

      if (rec.cause) walk(rec.cause, depth + 1);
      if (Array.isArray(rec.errors)) {
        for (const inner of rec.errors.slice(0, 5)) {
          walk(inner, depth + 1);
        }
      }
    } else if (typeof node === "string") {
      parts.push(node);
      if (depth > 0) {
        causeParts.push(node.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-db-url]"));
      }
    }
  };

  walk(error, 0);
  return {
    combined: parts.join(" "),
    safeCode,
    causeSummary: causeParts.join(" | ").slice(0, 500),
  };
}

export function classifyDbErrorDetail(
  error: unknown,
  fallback = "Service temporarily unavailable. Please try again."
): { code: DbErrorCode; message: string; causeCode: string | null } {
  const { combined, safeCode } = collectErrorSignals(error);

  if (/password authentication failed|28P01|28000/i.test(combined)) {
    return {
      code: "DB_AUTH_FAILED",
      message: "Database authentication failed. Please contact the workspace administrator.",
      causeCode: safeCode,
    };
  }
  if (/Tenant or user not found|XX000/i.test(combined)) {
    return {
      code: "DB_POOLER_REJECTED",
      message: "Database configuration error. Please contact the workspace administrator.",
      causeCode: safeCode,
    };
  }
  if (/unrecognized configuration parameter|unsupported startup parameter|42704|08P01/i.test(combined)) {
    return {
      code: "DB_STARTUP_PARAM",
      message: "Database connection parameter error. Please contact the workspace administrator.",
      causeCode: safeCode,
    };
  }
  if (/ERR_INVALID_URL|Invalid URL/i.test(combined)) {
    return {
      code: "DB_INVALID_URL",
      message: "Database connection URL format is invalid. Please contact the workspace administrator.",
      causeCode: safeCode,
    };
  }
  if (/SELF_SIGNED_CERT|UNABLE_TO_VERIFY|CERT_|TLS|SSL/i.test(combined)) {
    return {
      code: "DB_TLS_ERROR",
      message: "Database secure connection failed. Please contact the workspace administrator.",
      causeCode: safeCode,
    };
  }
  if (/CONNECT_TIMEOUT|ETIMEDOUT/i.test(combined)) {
    return {
      code: "DB_TIMEOUT",
      message: "Database connection timed out. Please try again shortly.",
      causeCode: safeCode,
    };
  }
  if (/ENETUNREACH|EHOSTUNREACH/i.test(combined)) {
    return {
      code: "DB_NETWORK_UNREACHABLE",
      message: "Database host is unreachable from this network. Use a pooled IPv4 connection string.",
      causeCode: safeCode,
    };
  }
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|getaddrinfo|AggregateError/i.test(combined)) {
    return {
      code: "DB_UNREACHABLE",
      message: "Database connection is currently unavailable. Please try again shortly.",
      causeCode: safeCode,
    };
  }
  if (/57P03|starting up/i.test(combined)) {
    return {
      code: "DB_STARTING_UP",
      message: "Database is starting up. Wait a moment and retry.",
      causeCode: safeCode,
    };
  }
  if (/EROFS|read-only file system|ENOENT|EACCES|EPERM/i.test(combined)) {
    return {
      code: "DB_STORAGE_UNAVAILABLE",
      message: "Workspace storage is temporarily unavailable. Please try again shortly.",
      causeCode: safeCode,
    };
  }
  return { code: "DB_UNKNOWN", message: fallback, causeCode: safeCode };
}

export function classifyDbError(
  error: unknown,
  fallback = "Service temporarily unavailable. Please try again."
): string {
  return classifyDbErrorDetail(error, fallback).message;
}

export function logServerError(
  scope: string,
  error: unknown,
  meta?: Record<string, unknown>
): void {
  const { safeCode, causeSummary } = collectErrorSignals(error);
  const message =
    error instanceof Error
      ? error.message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-db-url]")
      : String(error);
  console.error(
    JSON.stringify({
      level: "error",
      ts: new Date().toISOString(),
      scope,
      message,
      ...(safeCode ? { code: safeCode } : {}),
      ...(causeSummary ? { cause: causeSummary } : {}),
      ...(meta ? { meta } : {}),
    })
  );
}
