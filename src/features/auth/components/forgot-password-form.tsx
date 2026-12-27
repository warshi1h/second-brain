"use client";

import { useActionState } from "react";
import { requestPasswordRecoveryAction } from "@/services/auth/actions";
import { INITIAL_AUTH_ACTION_STATE } from "@/types/auth";

export function ForgotPasswordForm() {
  const [state, formAction, isPending] = useActionState(
    requestPasswordRecoveryAction,
    INITIAL_AUTH_ACTION_STATE,
  );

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

      {state.status === "success" && state.message ? (
        <div
          role="status"
          className="rounded-md border border-[var(--status-ready-border)] bg-[var(--status-ready-bg)] px-3.5 py-3 text-sm leading-relaxed text-[var(--status-ready-text)]"
        >
          <p className="font-semibold">Check your inbox</p>
          <p className="mt-1 opacity-90">{state.message}</p>
        </div>
      ) : null}

      <form action={formAction} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="forgot-password-email"
            className="block text-sm font-medium text-[var(--text-ink)]"
          >
            Email
          </label>
          <input
            id="forgot-password-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state.email ?? ""}
            aria-invalid={Boolean(state.fieldErrors?.email)}
            aria-describedby={
              state.fieldErrors?.email
                ? "forgot-password-email-error"
                : "forgot-password-email-hint"
            }
            placeholder="you@example.com"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] transition-colors focus-visible:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]/35"
          />
          {state.fieldErrors?.email ? (
            <p
              id="forgot-password-email-error"
              className="text-xs font-medium text-[var(--status-error-text)]"
            >
              {state.fieldErrors.email}
            </p>
          ) : (
            <p
              id="forgot-password-email-hint"
              className="font-mono text-[11px] text-[var(--text-subtle)]"
            >
              We will send a secure link to choose a new password.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isPending}
          aria-busy={isPending}
          className="inline-flex w-full items-center justify-center rounded-md bg-[var(--accent-cobalt)] px-4 py-2.5 text-sm font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
        >
          {isPending ? "Sending reset link..." : "Send reset link"}
        </button>
      </form>
    </div>
  );
}
