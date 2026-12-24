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
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200"
        >
          {bannerMessage}
        </div>
      ) : null}

      <form action={formAction} noValidate className="space-y-4">
        <input type="hidden" name="next" value={nextPath} />

        <div className="space-y-1.5">
          <label
            htmlFor="login-email"
            className="block text-sm font-medium text-zinc-200"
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
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus-visible:border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          />
          {state.fieldErrors?.email ? (
            <p id="login-email-error" className="text-xs text-rose-400">
              {state.fieldErrors.email}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="login-password"
              className="block text-sm font-medium text-zinc-200"
            >
              Password
            </label>
            <Link
              href="/forgot-password"
              className="rounded text-xs font-medium text-indigo-400 transition-colors hover:text-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus-visible:border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          />
          {state.fieldErrors?.password ? (
            <p id="login-password-error" className="text-xs text-rose-400">
              {state.fieldErrors.password}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isPending}
          aria-busy={isPending}
          className="inline-flex w-full items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
