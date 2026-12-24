import type { AMREntry } from "@supabase/supabase-js";
import type { AuthFieldErrors } from "@/types/auth";

export const RECOVERY_SESSION_COOKIE_NAME = "sb_recovery_only" as const;
export const RECOVERY_COOKIE_MAX_AGE_SECONDS = 900 as const;
export const MIN_RECOVERY_PASSWORD_LENGTH = 8 as const;
export const MAX_RECOVERY_PASSWORD_LENGTH = 256 as const;

export type ParsedRecoveryHash =
  | {
      readonly kind: "tokens";
      readonly accessToken: string;
      readonly refreshToken: string;
    }
  | {
      readonly kind: "error";
      readonly code: string;
      readonly safeMessage: string;
    }
  | {
      readonly kind: "invalid";
      readonly safeMessage: string;
    }
  | {
      readonly kind: "none";
    };

export type PasswordPairValidationResult =
  | {
      readonly ok: true;
      readonly password: string;
    }
  | {
      readonly ok: false;
      readonly message: string;
      readonly fieldErrors: Pick<
        AuthFieldErrors,
        "password" | "confirmPassword"
      >;
    };

export function validateRecoveryPasswordPair(
  rawPassword: unknown,
  rawConfirmPassword: unknown,
): PasswordPairValidationResult {
  const password = typeof rawPassword === "string" ? rawPassword : "";
  const confirmPassword =
    typeof rawConfirmPassword === "string" ? rawConfirmPassword : "";

  let passwordError: string | undefined;
  if (password.length < MIN_RECOVERY_PASSWORD_LENGTH) {
    passwordError = `Password must be at least ${MIN_RECOVERY_PASSWORD_LENGTH} characters.`;
  } else if (password.length > MAX_RECOVERY_PASSWORD_LENGTH) {
    passwordError = `Password must not exceed ${MAX_RECOVERY_PASSWORD_LENGTH} characters.`;
  } else if (password.includes("\u0000")) {
    passwordError = "Password contains an invalid character.";
  }

  const confirmPasswordError =
    password !== confirmPassword ? "Passwords do not match." : undefined;

  if (passwordError || confirmPasswordError) {
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors: {
        password: passwordError,
        confirmPassword: confirmPasswordError,
      },
    };
  }

  return {
    ok: true,
    password,
  };
}

export function mapRecoveryUrlErrorMessage(
  errorCode: string | null | undefined,
  errorParam?: string | null,
): string {
  const normalizedCode = (errorCode ?? "").trim().toLowerCase();
  const normalizedError = (errorParam ?? "").trim().toLowerCase();

  if (
    normalizedCode === "otp_expired" ||
    normalizedCode === "recovery_expired" ||
    normalizedError === "recovery_expired"
  ) {
    return "Your password reset link has expired or has already been used. Request a new reset link below.";
  }

  if (normalizedCode === "access_denied" || normalizedError === "access_denied") {
    return "Password recovery access was denied or the reset link is no longer valid. Request a new reset link.";
  }

  return "This password recovery link is invalid or expired. Request a new reset link to continue.";
}

/**
 * Inspects a URL hash fragment (`#access_token=...&type=recovery` or `#error=...`)
 * strictly in memory without logging or exposing tokens.
 */
export function parseRecoveryHashFragment(rawHash: string): ParsedRecoveryHash {
  const trimmed = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  if (trimmed.trim().length === 0) {
    return { kind: "none" };
  }

  const params = new URLSearchParams(trimmed);
  const type = params.get("type")?.trim().toLowerCase() ?? "";
  const accessToken = params.get("access_token")?.trim() ?? "";
  const refreshToken = params.get("refresh_token")?.trim() ?? "";
  const error = params.get("error")?.trim() ?? "";
  const errorCode = params.get("error_code")?.trim() ?? "";

  if (error || errorCode) {
    if (
      type === "recovery" ||
      errorCode.toLowerCase() === "otp_expired" ||
      error.toLowerCase() === "access_denied"
    ) {
      return {
        kind: "error",
        code: errorCode || error,
        safeMessage: mapRecoveryUrlErrorMessage(errorCode, error),
      };
    }
    return { kind: "none" };
  }

  if (type === "recovery") {
    if (accessToken.length > 0 && refreshToken.length > 0) {
      return {
        kind: "tokens",
        accessToken,
        refreshToken,
      };
    }
    return {
      kind: "invalid",
      safeMessage:
        "This password recovery link is incomplete or invalid. Request a new reset email.",
    };
  }

  return { kind: "none" };
}

/**
 * When Supabase redirects a recovery email fragment to `/` (the configured Site URL),
 * returns the safe relative `/reset-password#...` destination keeping tokens solely in
 * the URL hash fragment (never in query parameters).
 */
export function extractRecoveryRedirectFromHash(rawHash: string): string | null {
  const parsed = parseRecoveryHashFragment(rawHash);
  if (parsed.kind === "none") {
    return null;
  }

  const normalizedHash = rawHash.startsWith("#") ? rawHash : `#${rawHash}`;
  return `/reset-password${normalizedHash}`;
}

export function hasRecoverySessionCookie(
  cookiesList: readonly { readonly name: string; readonly value: string }[],
): boolean {
  return cookiesList.some(
    (cookie) =>
      cookie.name === RECOVERY_SESSION_COOKIE_NAME && cookie.value === "1",
  );
}

export function hasRecoveryAmrClaim(
  claims: { readonly amr?: AMREntry[] | string[] | unknown } | null | undefined,
): boolean {
  const amr = claims?.amr;
  if (!Array.isArray(amr)) {
    return false;
  }

  return amr.some((entry) => {
    if (typeof entry === "string") {
      return entry.toLowerCase() === "recovery";
    }
    if (
      entry &&
      typeof entry === "object" &&
      "method" in entry &&
      typeof (entry as { readonly method?: unknown }).method === "string"
    ) {
      return (entry as { readonly method: string }).method.toLowerCase() === "recovery";
    }
    return false;
  });
}

export function isRecoverySessionPending(
  cookiesList: readonly { readonly name: string; readonly value: string }[],
  claims?: { readonly amr?: AMREntry[] | string[] | unknown } | null,
): boolean {
  return hasRecoverySessionCookie(cookiesList) || hasRecoveryAmrClaim(claims);
}

export function mapRecoveryAuthError(error: {
  readonly message?: string;
  readonly status?: number;
  readonly code?: string;
}): {
  readonly message: string;
  readonly sessionInvalid?: boolean;
} {
  const normalized = (error.message ?? "").toLowerCase();
  const code = (error.code ?? "").toLowerCase();

  if (
    error.status === 429 ||
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    normalized.includes("rate limit") ||
    normalized.includes("too many")
  ) {
    return {
      message:
        "Too many password reset requests. Please wait a minute before trying again.",
    };
  }

  if (
    code === "same_password" ||
    normalized.includes("different from the old password") ||
    normalized.includes("same password")
  ) {
    return {
      message: "Choose a new password that differs from your current password.",
    };
  }

  if (code === "weak_password" || normalized.includes("weak password")) {
    return {
      message: `Password must be at least ${MIN_RECOVERY_PASSWORD_LENGTH} characters and meet security requirements.`,
    };
  }

  if (
    code === "otp_expired" ||
    code === "bad_jwt" ||
    code === "session_not_found" ||
    error.status === 401 ||
    error.status === 403 ||
    normalized.includes("expired") ||
    normalized.includes("invalid token") ||
    normalized.includes("auth session missing")
  ) {
    return {
      message:
        "Your password reset link has expired or has already been used. Request a new reset link to continue.",
      sessionInvalid: true,
    };
  }

  return {
    message:
      "Could not update your password right now. Request a new reset link or try again shortly.",
  };
}
