"use client";

import { useActionState } from "react";
import { ResendConfirmationPanel } from "@/features/auth/components/resend-confirmation-panel";
import { signUpAction } from "@/services/auth/actions";
import { INITIAL_AUTH_ACTION_STATE } from "@/types/auth";

export function SignupForm() {
  const [state, formAction, isPending] = useActionState(
    signUpAction,
    INITIAL_AUTH_ACTION_STATE,
  );

  if (state.status === "needs_confirmation" && state.email) {
    return (
      <div className="space-y-4">
        <div
          role="status"
          className="rounded-md border border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] px-4 py-3 text-sm leading-relaxed text-[var(--text-ink)]"
        >
          <p className="font-semibold text-[var(--accent-cobalt-ink)]">
            Confirm your email
          </p>
          <p className="mt-1 text-[var(--text-muted)]">{state.message}</p>
        </div>

        <ResendConfirmationPanel email={state.email} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {state.status === "error" && state.message ? (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3.5 py-2.5 text-sm text-[var(--status-error-text)]"
        >
          {state.message}
        </div>
      ) : null}

      <form action={formAction} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="signup-email"
            className="block text-sm font-medium text-[var(--text-ink)]"
          >
            Email
          </label>
          <input
            id="signup-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state.email ?? ""}
            aria-invalid={Boolean(state.fieldErrors?.email)}
            aria-describedby={
              state.fieldErrors?.email ? "signup-email-error" : undefined
            }
            placeholder="you@example.com"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] transition-colors focus-visible:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]/35"
          />
          {state.fieldErrors?.email ? (
            <p
              id="signup-email-error"
              className="text-xs font-medium text-[var(--status-error-text)]"
            >
              {state.fieldErrors.email}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="signup-password"
            className="block text-sm font-medium text-[var(--text-ink)]"
          >
            Password
          </label>
          <input
            id="signup-password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            aria-invalid={Boolean(state.fieldErrors?.password)}
            aria-describedby={
              state.fieldErrors?.password
                ? "signup-password-error"
                : "signup-password-hint"
            }
            placeholder="At least 8 characters"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] transition-colors focus-visible:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]/35"
          />
          {state.fieldErrors?.password ? (
            <p
              id="signup-password-error"
              className="text-xs font-medium text-[var(--status-error-text)]"
            >
              {state.fieldErrors.password}
            </p>
          ) : (
            <p
              id="signup-password-hint"
              className="font-mono text-[11px] text-[var(--text-subtle)]"
            >
              Must be at least 8 characters.
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="signup-confirm-password"
            className="block text-sm font-medium text-[var(--text-ink)]"
          >
            Confirm password
          </label>
          <input
            id="signup-confirm-password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            aria-invalid={Boolean(state.fieldErrors?.confirmPassword)}
            aria-describedby={
              state.fieldErrors?.confirmPassword
                ? "signup-confirm-password-error"
                : undefined
            }
            placeholder="Re-enter your password"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] transition-colors focus-visible:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]/35"
          />
          {state.fieldErrors?.confirmPassword ? (
            <p
              id="signup-confirm-password-error"
              className="text-xs font-medium text-[var(--status-error-text)]"
            >
              {state.fieldErrors.confirmPassword}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isPending}
          aria-busy={isPending}
          className="inline-flex w-full items-center justify-center rounded-md bg-[var(--accent-cobalt)] px-4 py-2.5 text-sm font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
        >
          {isPending ? "Creating account..." : "Create account"}
        </button>
      </form>
    </div>
  );
}
