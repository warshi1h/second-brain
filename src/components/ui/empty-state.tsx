import Link from "next/link";
import { AppIcon } from "@/components/ui/icons";
import type { AppIconName } from "@/types/ui";

interface EmptyStateProps {
  readonly icon: AppIconName;
  readonly title: string;
  readonly description: string;
  readonly badge?: string;
  readonly actionHref?: string;
  readonly actionLabel?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  badge,
  actionHref,
  actionLabel,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-11 text-center">
      <AppIcon name={icon} className="h-5 w-5 text-[var(--accent-cobalt)]" />

      {badge ? (
        <span className="mt-3 inline-flex items-center rounded bg-[var(--bg-surface-muted)] px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
          {badge}
        </span>
      ) : null}

      <h3 className="mt-3 font-serif text-lg font-medium tracking-tight text-[var(--text-ink)]">
        {title}
      </h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[var(--text-muted)]">
        {description}
      </p>

      {actionHref && actionLabel ? (
        <div className="mt-5">
          <Link
            href={actionHref}
            className="inline-flex items-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] hover:text-[var(--accent-cobalt-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
          >
            {actionLabel}
          </Link>
        </div>
      ) : null}
    </div>
  );
}
