"use client";

import { useFormStatus } from "react-dom";
import { LogOutIcon } from "@/components/ui/icons";
import { signOutAction } from "@/services/auth/actions";

interface SignOutSubmitProps {
  readonly className?: string;
}

function SignOutSubmitButton({ className }: SignOutSubmitProps) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      aria-label={pending ? "Signing out" : "Sign out of Second Brain"}
      className={
        className ??
        "inline-flex w-full items-center justify-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-muted)] px-3 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] hover:text-[var(--accent-cobalt-ink)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
      }
    >
      <LogOutIcon className="h-3.5 w-3.5 shrink-0" />
      <span>{pending ? "Signing out..." : "Sign out"}</span>
    </button>
  );
}

export function SignOutButton({ className }: SignOutSubmitProps) {
  return (
    <form action={signOutAction}>
      <SignOutSubmitButton className={className} />
    </form>
  );
}
