"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  mapRecoveryAuthError,
  mapRecoveryUrlErrorMessage,
  MIN_RECOVERY_PASSWORD_LENGTH,
  parseRecoveryHashFragment,
  RECOVERY_COOKIE_MAX_AGE_SECONDS,
  RECOVERY_SESSION_COOKIE_NAME,
  validateRecoveryPasswordPair,
} from "@/lib/auth/recovery";
import { createClient } from "@/lib/supabase/client";
import { completeRecoverySignOutAction } from "@/services/auth/actions";

interface ResetPasswordFormProps {
  readonly hasServerRecoverySession: boolean;
  readonly initialCode: string | null;
  readonly initialErrorCode: string | null;
}

type RecoveryPhase =
  | "verifying"
  | "ready"
  | "submitting"
  | "updated"
  | "invalid";

function writeClientRecoveryMarkerCookie(): void {
  const secureAttr =
    window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${RECOVERY_SESSION_COOKIE_NAME}=1; Path=/; Max-Age=${RECOVERY_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureAttr}`;
}

function clearClientRecoveryMarkerCookie(): void {
  document.cookie = `${RECOVERY_SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export function ResetPasswordForm({
  hasServerRecoverySession,
  initialCode,
  initialErrorCode,
}: ResetPasswordFormProps) {
  const [phase, setPhase] = useState<RecoveryPhase>(() => {
    if (initialErrorCode) {
      return "invalid";
    }
    if (hasServerRecoverySession) {
      return "ready";
    }
    return "verifying";
  });

  const [bannerError, setBannerError] = useState<string | null>(() =>
    initialErrorCode ? mapRecoveryUrlErrorMessage(initialErrorCode) : null,
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    readonly password?: string;
    readonly confirmPassword?: string;
  }>({});

  useEffect(() => {
    let cancelled = false;

    const initializeRecoverySession = async () => {
      const currentHash = window.location.hash;
      const parsedHash = parseRecoveryHashFragment(currentHash);

      // Scrub sensitive recovery tokens / query codes from browser history immediately.
      if (currentHash.length > 0 || window.location.search.length > 0) {
        window.history.replaceState(null, "", "/reset-password");
      }

      if (initialErrorCode) {
        clearClientRecoveryMarkerCookie();
        return;
      }

      if (parsedHash.kind === "error" || parsedHash.kind === "invalid") {
        clearClientRecoveryMarkerCookie();
        if (!cancelled) {
          setBannerError(parsedHash.safeMessage);
          setPhase("invalid");
        }
        return;
      }

      let supabase;
      try {
        supabase = createClient();
      } catch {
        if (!cancelled) {
          setBannerError(
            "Authentication is not configured. Check your Supabase environment variables.",
          );
          setPhase("invalid");
        }
        return;
      }

      if (parsedHash.kind === "tokens") {
        writeClientRecoveryMarkerCookie();
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: parsedHash.accessToken,
          refresh_token: parsedHash.refreshToken,
        });

        if (sessionError) {
          await supabase.auth.signOut().catch(() => undefined);
          clearClientRecoveryMarkerCookie();
          void completeRecoverySignOutAction().catch(() => undefined);
          if (!cancelled) {
            setBannerError(mapRecoveryAuthError(sessionError).message);
            setPhase("invalid");
          }
          return;
        }

        const { data: userData, error: userError } =
          await supabase.auth.getUser();
        if (userError || !userData.user) {
          await supabase.auth.signOut().catch(() => undefined);
          clearClientRecoveryMarkerCookie();
          void completeRecoverySignOutAction().catch(() => undefined);
          if (!cancelled) {
            setBannerError(
              mapRecoveryAuthError(userError ?? { message: "expired" }).message,
            );
            setPhase("invalid");
          }
          return;
        }

        if (!cancelled) {
          setBannerError(null);
          setPhase("ready");
        }
        return;
      }

      if (initialCode) {
        writeClientRecoveryMarkerCookie();
        const { error: codeError } =
          await supabase.auth.exchangeCodeForSession(initialCode);

        if (codeError) {
          await supabase.auth.signOut().catch(() => undefined);
          clearClientRecoveryMarkerCookie();
          if (!cancelled) {
            setBannerError(
              "Your password reset link is invalid, expired, or was opened in a different browser. Request a new reset link below.",
            );
            setPhase("invalid");
          }
          return;
        }

        const { data: userData, error: userError } =
          await supabase.auth.getUser();
        if (userError || !userData.user) {
          await supabase.auth.signOut().catch(() => undefined);
          clearClientRecoveryMarkerCookie();
          if (!cancelled) {
            setBannerError(
              mapRecoveryAuthError(userError ?? { message: "expired" }).message,
            );
            setPhase("invalid");
          }
          return;
        }

        if (!cancelled) {
          setBannerError(null);
          setPhase("ready");
        }
        return;
      }

      if (hasServerRecoverySession) {
        const { data: userData, error: userError } =
          await supabase.auth.getUser();
        if (userError || !userData.user) {
          clearClientRecoveryMarkerCookie();
          void completeRecoverySignOutAction().catch(() => undefined);
          if (!cancelled) {
            setBannerError(
              "Your password recovery session has expired. Request a new reset link below.",
            );
            setPhase("invalid");
          }
          return;
        }

        if (!cancelled) {
          setBannerError(null);
          setPhase("ready");
        }
        return;
      }

      // Neither URL recovery tokens nor a verified server recovery session exists.
      if (!cancelled) {
        setBannerError(
          "No active password recovery link was detected. Request a new reset email to continue.",
        );
        setPhase("invalid");
      }
    };

    void initializeRecoverySession();

    return () => {
      cancelled = true;
    };
  }, [hasServerRecoverySession, initialCode, initialErrorCode]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase !== "ready") {
      return;
    }

    const validation = validateRecoveryPasswordPair(password, confirmPassword);
    if (!validation.ok) {
      setFieldErrors(validation.fieldErrors);
      setBannerError(validation.message);
      return;
    }

    setFieldErrors({});
    setBannerError(null);
    setPhase("submitting");

    try {
      const supabase = createClient();
      const { data: userCheck, error: userCheckError } =
        await supabase.auth.getUser();

      if (userCheckError || !userCheck.user) {
        await supabase.auth.signOut().catch(() => undefined);
        clearClientRecoveryMarkerCookie();
        await completeRecoverySignOutAction().catch(() => undefined);
        setBannerError(
          "Your password recovery session has expired. Request a new reset link below.",
        );
        setPhase("invalid");
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: validation.password,
      });

      if (updateError) {
        const mapped = mapRecoveryAuthError(updateError);
        if (mapped.sessionInvalid) {
          await supabase.auth.signOut().catch(() => undefined);
          clearClientRecoveryMarkerCookie();
          await completeRecoverySignOutAction().catch(() => undefined);
          setPhase("invalid");
        } else {
          setPhase("ready");
        }
        setBannerError(mapped.message);
        return;
      }

      // Terminate the single-use recovery session cleanly so the user signs in
      // normally with their new password instead of continuing on a recovery token.
      await supabase.auth.signOut().catch(() => undefined);
      clearClientRecoveryMarkerCookie();
      await completeRecoverySignOutAction().catch(() => undefined);

      setPassword("");
      setConfirmPassword("");
      setPhase("updated");
    } catch {
      setPhase("ready");
      setBannerError(
        "Unable to update your password right now. Please try again shortly.",
      );
    }
  };

  if (phase === "verifying") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="space-y-2 py-4 text-center text-sm text-[var(--text-muted)]"
      >
        <p className="font-medium text-[var(--text-ink)]">
          Verifying your password reset link...
        </p>
        <p className="font-mono text-xs text-[var(--text-subtle)]">
          Validating your one-time recovery token securely.
        </p>
      </div>
    );
  }

  if (phase === "invalid") {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3.5 py-3 text-sm leading-relaxed text-[var(--status-error-text)]"
        >
          {bannerError ??
            "This password recovery link is invalid or has expired. Request a new reset link."}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Link
            href="/forgot-password"
            className="inline-flex flex-1 items-center justify-center rounded-md bg-[var(--accent-cobalt)] px-4 py-2.5 text-sm font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
          >
            Request new reset link
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2.5 text-sm font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
          >
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  if (phase === "updated") {
    return (
      <div className="space-y-4">
        <div
          role="status"
          className="rounded-md border border-[var(--status-ready-border)] bg-[var(--status-ready-bg)] px-4 py-3 text-sm leading-relaxed text-[var(--status-ready-text)]"
        >
          <p className="font-semibold">Password updated</p>
          <p className="mt-1 opacity-90">
            Your password has been changed successfully. Sign in with your new
            password to access your workspace.
          </p>
        </div>

        <Link
          href="/login"
          className="inline-flex w-full items-center justify-center rounded-md bg-[var(--accent-cobalt)] px-4 py-2.5 text-sm font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
        >
          Sign in with new password
        </Link>
      </div>
    );
  }

  const isSubmitting = phase === "submitting";

  return (
    <div className="space-y-4">
      {bannerError ? (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3.5 py-2.5 text-sm text-[var(--status-error-text)]"
        >
          {bannerError}
        </div>
      ) : null}

      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="reset-password-new"
            className="block text-sm font-medium text-[var(--text-ink)]"
          >
            New password
          </label>
          <input
            id="reset-password-new"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_RECOVERY_PASSWORD_LENGTH}
            disabled={isSubmitting}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (fieldErrors.password) {
                setFieldErrors((prev) => ({ ...prev, password: undefined }));
              }
            }}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={
              fieldErrors.password
                ? "reset-password-new-error"
                : "reset-password-new-hint"
            }
            placeholder="At least 8 characters"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] transition-colors focus-visible:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]/35 disabled:cursor-not-allowed disabled:opacity-60"
          />
          {fieldErrors.password ? (
            <p
              id="reset-password-new-error"
              className="text-xs font-medium text-[var(--status-error-text)]"
            >
              {fieldErrors.password}
            </p>
          ) : (
            <p
              id="reset-password-new-hint"
              className="font-mono text-[11px] text-[var(--text-subtle)]"
            >
              Must be at least {MIN_RECOVERY_PASSWORD_LENGTH} characters.
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="reset-password-confirm"
            className="block text-sm font-medium text-[var(--text-ink)]"
          >
            Confirm new password
          </label>
          <input
            id="reset-password-confirm"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_RECOVERY_PASSWORD_LENGTH}
            disabled={isSubmitting}
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              if (fieldErrors.confirmPassword) {
                setFieldErrors((prev) => ({
                  ...prev,
                  confirmPassword: undefined,
                }));
              }
            }}
            aria-invalid={Boolean(fieldErrors.confirmPassword)}
            aria-describedby={
              fieldErrors.confirmPassword
                ? "reset-password-confirm-error"
                : undefined
            }
            placeholder="Re-enter your new password"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] transition-colors focus-visible:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]/35 disabled:cursor-not-allowed disabled:opacity-60"
          />
          {fieldErrors.confirmPassword ? (
            <p
              id="reset-password-confirm-error"
              className="text-xs font-medium text-[var(--status-error-text)]"
            >
              {fieldErrors.confirmPassword}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          aria-busy={isSubmitting}
          className="inline-flex w-full items-center justify-center rounded-md bg-[var(--accent-cobalt)] px-4 py-2.5 text-sm font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
        >
          {isSubmitting ? "Updating password..." : "Update password"}
        </button>
      </form>
    </div>
  );
}
