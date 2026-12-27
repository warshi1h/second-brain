import type { DashboardStat } from "@/types/dashboard";

interface StatCardProps {
  readonly stat: DashboardStat;
}

const ACCENT_DOT_BY_STAT: Record<string, string> = {
  documents: "bg-[var(--accent-cobalt)]",
  notes: "bg-[var(--accent-citrus-border)]",
  conversations: "bg-[var(--accent-vermilion)]",
};

export function StatCard({ stat }: StatCardProps) {
  const dotClass =
    ACCENT_DOT_BY_STAT[stat.id] ?? "bg-[var(--accent-cobalt)]";

  return (
    <article className="flex flex-col justify-between py-5 sm:px-6 sm:first:pl-0 sm:last:pr-0">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 rounded-full ${dotClass}`}
          />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {stat.label}
          </h2>
          <span className="font-mono text-[10px] text-[var(--text-subtle)]">
            · {stat.statusLabel}
          </span>
        </div>

        <p className="font-serif text-4xl font-medium tracking-tight tabular-nums text-[var(--text-ink)]">
          {stat.value}
        </p>
      </div>

      <p className="mt-2.5 text-xs text-[var(--text-subtle)]">
        {stat.description}
      </p>
    </article>
  );
}
