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
    <div className="mt-4 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5">
      <form action={formAction} className="space-y-2.5">
        <input type="hidden" name="email" value={email} />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[var(--text-muted)]">
            Didn&apos;t receive the confirmation email?
          </p>
          <button
            type="submit"
            disabled={isPending || !email}
            aria-busy={isPending}
            className="inline-flex shrink-0 items-center justify-center rounded-md border border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] px-3 py-1.5 text-xs font-medium text-[var(--accent-cobalt-ink)] transition-colors hover:bg-[var(--bg-periwinkle-strong)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            {isPending ? "Sending..." : "Resend email"}
          </button>
        </div>

        {state.message ? (
          <p
            role={state.status === "error" ? "alert" : "status"}
            className={`text-xs font-medium ${
              state.status === "error"
                ? "text-[var(--status-error-text)]"
                : "text-[var(--status-ready-text)]"
            }`}
          >
            {state.message}
          </p>
        ) : null}
      </form>
    </div>
  );
}
