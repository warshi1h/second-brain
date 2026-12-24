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
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200"
        >
          {state.message}
        </div>
      ) : null}

      {state.status === "success" && state.message ? (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-sm leading-relaxed text-emerald-100"
        >
          <p className="font-medium text-emerald-300">Check your inbox</p>
          <p className="mt-1 text-zinc-300">{state.message}</p>
        </div>
      ) : null}

      <form action={formAction} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="forgot-password-email"
            className="block text-sm font-medium text-zinc-200"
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
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus-visible:border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          />
          {state.fieldErrors?.email ? (
            <p id="forgot-password-email-error" className="text-xs text-rose-400">
              {state.fieldErrors.email}
            </p>
          ) : (
            <p id="forgot-password-email-hint" className="text-xs text-zinc-500">
              We will send a secure link to choose a new password.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isPending}
          aria-busy={isPending}
          className="inline-flex w-full items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
        >
          {isPending ? "Sending reset link..." : "Send reset link"}
        </button>
      </form>
    </div>
  );
}
