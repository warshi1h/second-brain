"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ResendConfirmationPanel } from "@/features/auth/components/resend-confirmation-panel";
import { signInAction } from "@/services/auth/actions";
import { INITIAL_AUTH_ACTION_STATE } from "@/types/auth";

interface LoginFormProps {
  readonly nextPath: string;
  readonly initialErrorMessage?: string;
}

export function LoginForm({
  nextPath,
  initialErrorMessage,
}: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(
    signInAction,
    INITIAL_AUTH_ACTION_STATE,
  );

  const bannerMessage =
    state.status === "error" ? state.message : initialErrorMessage;

  return (
    <div className="space-y-4">
      {bannerMessage ? (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3.5 py-2.5 text-sm text-[var(--status-error-text)]"
        >
          {bannerMessage}
        </div>
      ) : null}

      <form action={formAction} noValidate className="space-y-4">
        <input type="hidden" name="next" value={nextPath} />

        <div className="space-y-1.5">
          <label
            htmlFor="login-email"
            className="block text-sm font-medium text-[var(--text-ink)]"
          >
            Email
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state.email ?? ""}
            aria-invalid={Boolean(state.fieldErrors?.email)}
            aria-describedby={
              state.fieldErrors?.email ? "login-email-error" : undefined
            }
            placeholder="you@example.com"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] transition-colors focus-visible:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]/35"
          />
          {state.fieldErrors?.email ? (
            <p
              id="login-email-error"
              className="text-xs font-medium text-[var(--status-error-text)]"
            >
              {state.fieldErrors.email}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="login-password"
              className="block text-sm font-medium text-[var(--text-ink)]"
            >
              Password
            </label>
            <Link
              href="/forgot-password"
              className="rounded text-xs font-medium text-[var(--accent-cobalt-ink)] transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              Forgot password?
            </Link>
          </div>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            aria-invalid={Boolean(state.fieldErrors?.password)}
            aria-describedby={
              state.fieldErrors?.password ? "login-password-error" : undefined
            }
            placeholder="Enter your password"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] transition-colors focus-visible:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]/35"
          />
          {state.fieldErrors?.password ? (
            <p
              id="login-password-error"
              className="text-xs font-medium text-[var(--status-error-text)]"
            >
              {state.fieldErrors.password}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isPending}
          aria-busy={isPending}
          className="inline-flex w-full items-center justify-center rounded-md bg-[var(--accent-cobalt)] px-4 py-2.5 text-sm font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
        >
          {isPending ? "Signing in..." : "Sign in"}
        </button>
      </form>

      {state.canResendConfirmation && state.email ? (
        <ResendConfirmationPanel email={state.email} />
      ) : null}
    </div>
  );
}
