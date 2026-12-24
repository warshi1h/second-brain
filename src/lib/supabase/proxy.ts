import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { sanitizeNextPath } from "@/lib/auth/redirect";
import { isRecoverySessionPending } from "@/lib/auth/recovery";
import { getSupabaseEnv } from "@/lib/supabase/env";

function redirectWithCookies(
  target: URL,
  sourceResponse: NextResponse,
): NextResponse {
  const redirectResponse = NextResponse.redirect(target);
  sourceResponse.cookies.getAll().forEach((cookie) => {
    redirectResponse.cookies.set(cookie);
  });
  return redirectResponse;
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const pathname = request.nextUrl.pathname;
  const isServerAction =
    request.method === "POST" && request.headers.has("next-action");
  const isDashboardRoute =
    pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  const isAuthRoute = pathname === "/login" || pathname === "/signup";
  const hasSessionExpiredNotice =
    request.nextUrl.searchParams.get("error") === "session_expired";

  const env = getSupabaseEnv();
  if (!env) {
    if (!isServerAction && isDashboardRoute) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("error", "unconfigured");
      return NextResponse.redirect(loginUrl);
    }
    return supabaseResponse;
  }

  const supabase = createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
      },
    },
  });

  const { data, error } = await supabase.auth.getClaims();
  const isAuthenticated = !error && Boolean(data?.claims);
  const isRecoveryPending =
    isAuthenticated &&
    isRecoverySessionPending(request.cookies.getAll(), data?.claims);

  if (!isServerAction && isDashboardRoute) {
    if (!isAuthenticated) {
      const loginUrl = new URL("/login", request.url);
      const nextTarget = sanitizeNextPath(
        `${pathname}${request.nextUrl.search}`,
        "/dashboard",
      );
      loginUrl.searchParams.set("next", nextTarget);
      return redirectWithCookies(loginUrl, supabaseResponse);
    }

    // Recovery sessions are strictly scoped to password reset and must not
    // grant direct access to the dashboard workspace.
    if (isRecoveryPending) {
      const resetUrl = new URL("/reset-password", request.url);
      return redirectWithCookies(resetUrl, supabaseResponse);
    }
  }

  if (
    !isServerAction &&
    isAuthenticated &&
    !isRecoveryPending &&
    isAuthRoute &&
    !hasSessionExpiredNotice
  ) {
    const safeNext = sanitizeNextPath(
      request.nextUrl.searchParams.get("next"),
      "/dashboard",
    );
    const dashboardUrl = new URL(safeNext, request.url);
    return redirectWithCookies(dashboardUrl, supabaseResponse);
  }

  return supabaseResponse;
}
