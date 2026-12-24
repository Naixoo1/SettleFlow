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

export function classifyDbErrorDetail(
  error: unknown,
  fallback = "Service temporarily unavailable. Please try again."
): { code: DbErrorCode; message: string } {
  const raw = error instanceof Error ? error.message : String(error || "");
  const errCode =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code || "")
      : "";
  const combined = `${raw} ${errCode}`;

  if (/password authentication failed|28P01|28000/i.test(combined)) {
    return {
      code: "DB_AUTH_FAILED",
      message: "Database authentication failed. Please contact the workspace administrator.",
    };
  }
  if (/Tenant or user not found|XX000/i.test(combined)) {
    return {
      code: "DB_POOLER_REJECTED",
      message: "Database configuration error. Please contact the workspace administrator.",
    };
  }
  if (/unrecognized configuration parameter|unsupported startup parameter|42704|08P01/i.test(combined)) {
    return {
      code: "DB_STARTUP_PARAM",
      message: "Database connection parameter error. Please contact the workspace administrator.",
    };
  }
  if (/ERR_INVALID_URL|Invalid URL/i.test(combined)) {
    return {
      code: "DB_INVALID_URL",
      message: "Database connection URL format is invalid. Please contact the workspace administrator.",
    };
  }
  if (/SELF_SIGNED_CERT|UNABLE_TO_VERIFY|CERT_|TLS|SSL/i.test(combined)) {
    return {
      code: "DB_TLS_ERROR",
      message: "Database secure connection failed. Please contact the workspace administrator.",
    };
  }
  if (/CONNECT_TIMEOUT|ETIMEDOUT/i.test(combined)) {
    return {
      code: "DB_TIMEOUT",
      message: "Database connection timed out. Please try again shortly.",
    };
  }
  if (/ENETUNREACH|EHOSTUNREACH/i.test(combined)) {
    return {
      code: "DB_NETWORK_UNREACHABLE",
      message: "Database host is unreachable from this network. Use a pooled IPv4 connection string.",
    };
  }
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|getaddrinfo/i.test(combined)) {
    return {
      code: "DB_UNREACHABLE",
      message: "Database connection is currently unavailable. Please try again shortly.",
    };
  }
  if (/57P03|starting up/i.test(combined)) {
    return {
      code: "DB_STARTING_UP",
      message: "Database is starting up. Wait a moment and retry.",
    };
  }
  if (/EROFS|read-only file system|ENOENT|EACCES|EPERM/i.test(combined)) {
    return {
      code: "DB_STORAGE_UNAVAILABLE",
      message: "Workspace storage is temporarily unavailable. Please try again shortly.",
    };
  }
  return { code: "DB_UNKNOWN", message: fallback };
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
      ...(meta ? { meta } : {}),
    })
  );
}
