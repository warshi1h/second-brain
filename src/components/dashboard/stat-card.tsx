import type { DashboardStat } from "@/types/dashboard";
import { DashboardIcon } from "@/components/dashboard/icons";

interface StatCardProps {
  readonly stat: DashboardStat;
}

export function StatCard({ stat }: StatCardProps) {
  return (
    <article className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-5 transition-colors hover:border-zinc-700/80">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-medium text-zinc-400">{stat.label}</h2>
            <span className="inline-flex items-center rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
              {stat.statusLabel}
            </span>
          </div>
          <p className="text-3xl font-semibold tracking-tight text-zinc-50">
            {stat.value}
          </p>
        </div>

        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-indigo-400">
          <DashboardIcon name={stat.icon} className="h-5 w-5" />
        </span>
      </div>

      <p className="mt-3 text-xs text-zinc-500">{stat.description}</p>
    </article>
  );
}
