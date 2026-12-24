"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  mapRecoveryAuthError,
  RECOVERY_SESSION_COOKIE_NAME,
} from "@/lib/auth/recovery";
import { sanitizeNextPath } from "@/lib/auth/redirect";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { AuthActionState } from "@/types/auth";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

async function getSafeOrigin(): Promise<string | null> {
  const headerStore = await headers();
  const originHeader = headerStore.get("origin");

  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
      return null;
    }
  }

  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  if (!host || /[\s/\\]/.test(host)) {
    return null;
  }

  const forwardedProto = headerStore.get("x-forwarded-proto");
  const primaryProto = forwardedProto?.split(",")[0]?.trim().toLowerCase();
  const protocol = primaryProto === "https" ? "https" : "http";

  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return null;
  }
}

function isRateLimitError(message: string, status?: number, code?: string): boolean {
  const normalized = message.toLowerCase();
  return (
    status === 429 ||
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    normalized.includes("rate limit") ||
    normalized.includes("too many") ||
    normalized.includes("seconds")
  );
}

function mapSignInError(message: string, status?: number, code?: string): {
  message: string;
  canResendConfirmation?: boolean;
} {
  const normalized = message.toLowerCase();

  if (
    code === "email_not_confirmed" ||
    normalized.includes("email not confirmed")
  ) {
    return {
      message:
        "Please confirm your email address before signing in. You can resend the confirmation email below.",
      canResendConfirmation: true,
    };
  }

  if (isRateLimitError(message, status, code)) {
    return {
      message:
        "Too many sign-in attempts. Please wait a moment and try again.",
    };
  }

  if (
    code === "invalid_credentials" ||
    normalized.includes("invalid login credentials")
  ) {
    return {
      message: "Invalid email or password.",
    };
  }

  return {
    message: "Unable to sign in right now. Please check your details and try again.",
  };
}

function mapSignUpError(message: string, status?: number, code?: string): string {
  const normalized = message.toLowerCase();

  if (isRateLimitError(message, status, code)) {
    return "Too many sign-up attempts or confirmation emails sent. Please wait a minute before trying again.";
  }

  if (
    code === "user_already_exists" ||
    normalized.includes("already registered")
  ) {
    return "An account with this email already exists. Try signing in instead.";
  }

  if (
    code === "weak_password" ||
    normalized.includes("password")
  ) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters and meet security requirements.`;
  }

  return "Unable to create your account right now. Please try again.";
}

export async function signInAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  if (!getSupabaseEnv()) {
    return {
      status: "error",
      message:
        "Authentication is not configured. Please check your Supabase environment variables.",
    };
  }

  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");
  const rawNext = formData.get("next");

  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  const password = typeof rawPassword === "string" ? rawPassword : "";
  const nextPath = sanitizeNextPath(
    typeof rawNext === "string" ? rawNext : null,
    "/dashboard",
  );

  const emailError = !EMAIL_PATTERN.test(email)
    ? "Enter a valid email address."
    : undefined;
  const passwordError =
    password.length === 0 ? "Enter your password." : undefined;

  if (emailError || passwordError) {
    return {
      status: "error",
      email,
      message: "Please fix the highlighted fields.",
      fieldErrors: {
        email: emailError,
        password: passwordError,
      },
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    const mapped = mapSignInError(error.message, error.status, error.code);
    return {
      status: "error",
      email,
      message: mapped.message,
      canResendConfirmation: mapped.canResendConfirmation,
    };
  }

  try {
    const cookieStore = await cookies();
    cookieStore.delete(RECOVERY_SESSION_COOKIE_NAME);
  } catch {
    // Ignore when cookies cannot be modified outside request context.
  }

  revalidatePath("/", "layout");
  redirect(nextPath);
}

export async function signUpAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  if (!getSupabaseEnv()) {
    return {
      status: "error",
      message:
        "Authentication is not configured. Please check your Supabase environment variables.",
    };
  }

  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");
  const rawConfirmPassword = formData.get("confirmPassword");

  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  const password = typeof rawPassword === "string" ? rawPassword : "";
  const confirmPassword =
    typeof rawConfirmPassword === "string" ? rawConfirmPassword : "";

  const emailError = !EMAIL_PATTERN.test(email)
    ? "Enter a valid email address."
    : undefined;
  const passwordError =
    password.length < MIN_PASSWORD_LENGTH
      ? `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
      : undefined;
  const confirmPasswordError =
    password !== confirmPassword ? "Passwords do not match." : undefined;

  if (emailError || passwordError || confirmPasswordError) {
    return {
      status: "error",
      email,
      message: "Please fix the highlighted fields.",
      fieldErrors: {
        email: emailError,
        password: passwordError,
        confirmPassword: confirmPasswordError,
      },
    };
  }

  const origin = await getSafeOrigin();
  const emailRedirectTo = origin
    ? `${origin}/auth/confirm?next=/dashboard`
    : undefined;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: emailRedirectTo ? { emailRedirectTo } : undefined,
  });

  if (error) {
    return {
      status: "error",
      email,
      message: mapSignUpError(error.message, error.status, error.code),
    };
  }

  // Supabase returns an empty identities array when email enumeration protection is active
  // for an already-registered user.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return {
      status: "needs_confirmation",
      email,
      canResendConfirmation: true,
      message:
        "If this email is eligible, a confirmation link has been sent. If you already have an account, try signing in.",
    };
  }

  if (data.session) {
    revalidatePath("/", "layout");
    redirect("/dashboard");
  }

  return {
    status: "needs_confirmation",
    email,
    canResendConfirmation: true,
    message:
      "Account created. Check your inbox (and spam folder) for a confirmation link to activate your workspace.",
  };
}

export async function resendConfirmationAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  if (!getSupabaseEnv()) {
    return {
      status: "error",
      message:
        "Authentication is not configured. Please check your Supabase environment variables.",
    };
  }

  const rawEmail = formData.get("email");
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";

  if (!EMAIL_PATTERN.test(email)) {
    return {
      status: "error",
      email,
      canResendConfirmation: true,
      message: "Enter a valid email address before requesting a new link.",
    };
  }

  const origin = await getSafeOrigin();
  const emailRedirectTo = origin
    ? `${origin}/auth/confirm?next=/dashboard`
    : undefined;

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: emailRedirectTo ? { emailRedirectTo } : undefined,
  });

  if (error) {
    if (isRateLimitError(error.message, error.status, error.code)) {
      return {
        status: "error",
        email,
        canResendConfirmation: true,
        message:
          "Email rate limit reached. Please wait ~60 seconds before requesting another confirmation email.",
      };
    }

    return {
      status: "error",
      email,
      canResendConfirmation: true,
      message:
        "Could not resend the confirmation email right now. Please try again shortly.",
    };
  }

  return {
    status: "success",
    email,
    canResendConfirmation: true,
    message:
      "Confirmation email sent. Please check your inbox and spam folder.",
  };
}

export async function requestPasswordRecoveryAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  if (!getSupabaseEnv()) {
    return {
      status: "error",
      message:
        "Authentication is not configured. Please check your Supabase environment variables.",
    };
  }

  const rawEmail = formData.get("email");
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";

  if (!EMAIL_PATTERN.test(email)) {
    return {
      status: "error",
      email,
      message: "Please fix the highlighted fields.",
      fieldErrors: {
        email: "Enter a valid email address.",
      },
    };
  }

  const origin = await getSafeOrigin();
  const redirectTo = origin ? `${origin}/reset-password` : undefined;

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(
    email,
    redirectTo ? { redirectTo } : undefined,
  );

  if (error) {
    if (isRateLimitError(error.message, error.status, error.code)) {
      return {
        status: "error",
        email,
        message: mapRecoveryAuthError(error).message,
      };
    }

    if (typeof error.status === "number" && error.status >= 500) {
      return {
        status: "error",
        email,
        message:
          "Unable to process your reset request right now. Please try again shortly.",
      };
    }
  }

  // Always return a neutral confirmation message so account existence is never leaked.
  return {
    status: "success",
    email,
    message:
      "If an account exists for that email address, a password reset link has been sent. Check your inbox and spam folder.",
  };
}

export async function completeRecoverySignOutAction(): Promise<void> {
  if (getSupabaseEnv()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }

  try {
    const cookieStore = await cookies();
    cookieStore.delete(RECOVERY_SESSION_COOKIE_NAME);
  } catch {
    // Ignore when cookies cannot be cleared outside a mutable request.
  }

  revalidatePath("/", "layout");
}

export async function signOutAction(): Promise<void> {
  if (getSupabaseEnv()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }

  try {
    const cookieStore = await cookies();
    cookieStore.delete(RECOVERY_SESSION_COOKIE_NAME);
  } catch {
    // Ignore outside request context.
  }

  revalidatePath("/", "layout");
  redirect("/login");
}
