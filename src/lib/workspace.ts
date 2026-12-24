import type { NextRequest, NextResponse } from "next/server";

export const WORKSPACE_COOKIE_NAME = "settleflow_workspace";
export const WORKSPACE_HEADER_NAME = "x-settleflow-workspace";
export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
} as const;

export interface ResolvedWorkspace {
  workspaceId: string;
  isNew: boolean;
}

const WORKSPACE_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidWorkspaceId(value?: string | null): value is string {
  return typeof value === "string" && WORKSPACE_UUID_REGEX.test(value);
}

export function generateClientAccessToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function resolveWorkspaceFromRequest(
  req?: NextRequest
): ResolvedWorkspace {
  const cookieValue = req?.cookies.get(WORKSPACE_COOKIE_NAME)?.value;
  if (isValidWorkspaceId(cookieValue)) {
    return { workspaceId: cookieValue, isNew: false };
  }

  const headerValue = req?.headers.get(WORKSPACE_HEADER_NAME);
  if (isValidWorkspaceId(headerValue)) {
    return { workspaceId: headerValue, isNew: false };
  }

  return { workspaceId: crypto.randomUUID(), isNew: true };
}

export function attachWorkspaceCookie(
  res: NextResponse,
  workspaceId: string
): NextResponse {
  res.cookies.set(WORKSPACE_COOKIE_NAME, workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}

export function finalizeWorkspaceResponse(
  res: NextResponse,
  ws: ResolvedWorkspace
): NextResponse {
  res.headers.set("Cache-Control", NO_STORE_HEADERS["Cache-Control"]);
  if (ws.isNew) {
    attachWorkspaceCookie(res, ws.workspaceId);
  }
  return res;
}
