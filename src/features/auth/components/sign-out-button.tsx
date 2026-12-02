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
        "inline-flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
