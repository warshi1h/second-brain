"use client";

import { useActionState } from "react";
import { resendConfirmationAction } from "@/services/auth/actions";
import { INITIAL_AUTH_ACTION_STATE } from "@/types/auth";

interface ResendConfirmationPanelProps {
  readonly email: string;
}

export function ResendConfirmationPanel({
  email,
}: ResendConfirmationPanelProps) {
  const [state, formAction, isPending] = useActionState(
    resendConfirmationAction,
    INITIAL_AUTH_ACTION_STATE,
  );

  return (
    <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3.5">
      <form action={formAction} className="space-y-2.5">
        <input type="hidden" name="email" value={email} />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-zinc-400">
            Didn&apos;t receive the confirmation email?
          </p>
          <button
            type="submit"
            disabled={isPending || !email}
            aria-busy={isPending}
            className="inline-flex shrink-0 items-center justify-center rounded-md border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-300 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            {isPending ? "Sending..." : "Resend email"}
          </button>
        </div>

        {state.message ? (
          <p
            role={state.status === "error" ? "alert" : "status"}
            className={`text-xs ${
              state.status === "error" ? "text-rose-400" : "text-emerald-400"
            }`}
          >
            {state.message}
          </p>
        ) : null}
      </form>
    </div>
  );
}
