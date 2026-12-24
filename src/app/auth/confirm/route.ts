import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import {
  RECOVERY_COOKIE_MAX_AGE_SECONDS,
  RECOVERY_SESSION_COOKIE_NAME,
} from "@/lib/auth/recovery";
import { sanitizeNextPath } from "@/lib/auth/redirect";
import { getSupabaseEnv } from "@/lib/supabase/env";

const VALID_EMAIL_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

function isValidEmailOtpType(value: string | null): value is EmailOtpType {
  return value !== null && VALID_EMAIL_OTP_TYPES.has(value as EmailOtpType);
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const rawType = searchParams.get("type");
  const code = searchParams.get("code");
  const isRecoveryFlow = rawType === "recovery";
  const nextPath = isRecoveryFlow
    ? "/reset-password"
    : sanitizeNextPath(searchParams.get("next"), "/dashboard");

  const errorUrl = isRecoveryFlow
    ? new URL("/reset-password?error=recovery_expired", request.url)
    : new URL("/login?error=confirmation_failed", request.url);

  const env = getSupabaseEnv();
  if (!env) {
    const unconfiguredUrl = new URL("/login?error=unconfigured", request.url);
    return NextResponse.redirect(unconfiguredUrl);
  }

  const pendingCookies: Array<{
    name: string;
    value: string;
    options: CookieOptions;
  }> = [];

  const supabase = createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach((cookie) => pendingCookies.push(cookie));
      },
    },
  });

  let verified = false;

  if (tokenHash && isValidEmailOtpType(rawType)) {
    const { error } = await supabase.auth.verifyOtp({
      type: rawType,
      token_hash: tokenHash,
    });
    verified = !error;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    verified = !error;
  }

  if (!verified) {
    return NextResponse.redirect(errorUrl);
  }

  const successUrl = new URL(nextPath, request.url);
  const response = NextResponse.redirect(successUrl);
  pendingCookies.forEach(({ name, value, options }) => {
    response.cookies.set(name, value, options);
  });

  if (isRecoveryFlow) {
    response.cookies.set(RECOVERY_SESSION_COOKIE_NAME, "1", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: RECOVERY_COOKIE_MAX_AGE_SECONDS,
      secure: process.env.NODE_ENV === "production",
    });
  }

  return response;
}
