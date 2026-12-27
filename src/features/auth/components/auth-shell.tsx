import Link from "next/link";
import { BrandLogo } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";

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
    <div className="relative flex min-h-screen flex-col justify-center bg-[var(--bg-canvas)] px-4 py-12 text-[var(--text-ink)] sm:px-6">
      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
        <ThemeToggle compact />
      </div>

      <div className="mx-auto w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <Link
            href="/"
            aria-label="Second Brain home"
            className="rounded-md px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
          >
            <BrandLogo size="lg" />
          </Link>

          <h1 className="mt-7 font-serif text-3xl font-medium tracking-tight text-[var(--text-ink)]">
            {title}
          </h1>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-[var(--text-muted)]">
            {description}
          </p>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-card)] sm:p-7">
          {children}
        </div>

        <p className="text-center text-sm text-[var(--text-muted)]">
          {footerText}{" "}
          <Link
            href={footerLinkHref}
            className="font-medium text-[var(--accent-cobalt-ink)] underline decoration-[var(--accent-cobalt)]/40 underline-offset-4 transition-colors hover:decoration-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
          >
            {footerLinkLabel}
          </Link>
        </p>

        <div className="text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-xs text-[var(--text-subtle)] transition-colors hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
          >
            <span aria-hidden="true">←</span>
            <span>Back to home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
