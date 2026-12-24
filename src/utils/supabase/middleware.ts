import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import {
  attachWorkspaceCookie,
  isValidWorkspaceId,
  WORKSPACE_COOKIE_NAME,
  WORKSPACE_HEADER_NAME,
} from "@/lib/workspace";

export async function updateSession(request: NextRequest) {
  const cookieWorkspaceId = request.cookies.get(WORKSPACE_COOKIE_NAME)?.value;
  const isNewWorkspace = !isValidWorkspaceId(cookieWorkspaceId);
  const workspaceId = isNewWorkspace ? crypto.randomUUID() : cookieWorkspaceId;

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(WORKSPACE_HEADER_NAME, workspaceId);
  if (isNewWorkspace) {
    request.cookies.set(WORKSPACE_COOKIE_NAME, workspaceId);
  }

  const applyWorkspaceCookie = (res: NextResponse) =>
    isNewWorkspace ? attachWorkspaceCookie(res, workspaceId) : res;

  let supabaseResponse = applyWorkspaceCookie(
    NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    })
  );

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!supabaseUrl || !supabaseKey) {
    return supabaseResponse;
  }

  const hasSupabaseSessionCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-"));

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = applyWorkspaceCookie(
          NextResponse.next({
            request: {
              headers: requestHeaders,
            },
          })
        );
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  if (hasSupabaseSessionCookie) {
    try {
      await supabase.auth.getUser();
    } catch {
      // Never block offline or unauthenticated workspace requests
    }
  }

  return supabaseResponse;
}

export const createClient = updateSession;
