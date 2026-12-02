import Link from "next/link";
import { BrainIcon } from "@/components/ui/icons";

interface AuthShellProps {
  readonly title: string;
  readonly description: string;
  readonly footerText: string;
  readonly footerLinkLabel: string;
  readonly footerLinkHref: string;
  readonly children: React.ReactNode;
}

export function AuthShell({
  title,
  description,
  footerText,
  footerLinkLabel,
  footerLinkHref,
  children,
}: AuthShellProps) {
  return (
    <div className="flex min-h-screen flex-col justify-center bg-zinc-950 px-4 py-12 text-zinc-100 sm:px-6">
      <div className="mx-auto w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <Link
            href="/"
            className="group inline-flex items-center gap-2.5 rounded-lg px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 transition-colors group-hover:border-indigo-400/50 group-hover:bg-indigo-500/15">
              <BrainIcon className="h-5 w-5" />
            </span>
            <span className="text-base font-semibold tracking-tight text-zinc-100">
              Second Brain
            </span>
          </Link>

          <h1 className="mt-6 text-2xl font-semibold tracking-tight text-zinc-50">
            {title}
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">{description}</p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-6 shadow-xl sm:p-7">
          {children}
        </div>

        <p className="text-center text-sm text-zinc-400">
          {footerText}{" "}
          <Link
            href={footerLinkHref}
            className="font-medium text-indigo-400 transition-colors hover:text-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            {footerLinkLabel}
          </Link>
        </p>

        <div className="text-center">
          <Link
            href="/"
            className="rounded-md px-2 py-1 text-xs text-zinc-500 transition-colors hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            ← Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
