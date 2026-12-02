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
          className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-sm leading-relaxed text-indigo-100"
        >
          <p className="font-medium text-indigo-300">Confirm your email</p>
          <p className="mt-1 text-zinc-300">{state.message}</p>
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
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200"
        >
          {state.message}
        </div>
      ) : null}

      <form action={formAction} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="signup-email"
            className="block text-sm font-medium text-zinc-200"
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
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus-visible:border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          />
          {state.fieldErrors?.email ? (
            <p id="signup-email-error" className="text-xs text-rose-400">
              {state.fieldErrors.email}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="signup-password"
            className="block text-sm font-medium text-zinc-200"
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
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus-visible:border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          />
          {state.fieldErrors?.password ? (
            <p id="signup-password-error" className="text-xs text-rose-400">
              {state.fieldErrors.password}
            </p>
          ) : (
            <p id="signup-password-hint" className="text-xs text-zinc-500">
              Must be at least 8 characters.
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="signup-confirm-password"
            className="block text-sm font-medium text-zinc-200"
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
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus-visible:border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          />
          {state.fieldErrors?.confirmPassword ? (
            <p
              id="signup-confirm-password-error"
              className="text-xs text-rose-400"
            >
              {state.fieldErrors.confirmPassword}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isPending}
          aria-busy={isPending}
          className="inline-flex w-full items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
        >
          {isPending ? "Creating account..." : "Create account"}
        </button>
      </form>
    </div>
  );
}
