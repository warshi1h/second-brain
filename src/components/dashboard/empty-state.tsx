import Link from "next/link";
import type { DashboardIconName } from "@/types/dashboard";
import { DashboardIcon } from "@/components/dashboard/icons";

interface EmptyStateProps {
  readonly icon: DashboardIconName;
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
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-500/25 bg-indigo-500/10 text-indigo-400">
        <DashboardIcon name={icon} className="h-5 w-5" />
      </div>

      {badge ? (
        <span className="mt-4 inline-flex items-center rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
          {badge}
        </span>
      ) : null}

      <h3 className="mt-3 text-sm font-semibold text-zinc-100">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-zinc-400">
        {description}
      </p>

      {actionHref && actionLabel ? (
        <div className="mt-5">
          <Link
            href={actionHref}
            className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            {actionLabel}
          </Link>
        </div>
      ) : null}
    </div>
  );
}
