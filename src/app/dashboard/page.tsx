import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { QuickActions } from "@/features/dashboard/components/quick-actions";
import { RecentDocuments } from "@/features/dashboard/components/recent-documents";
import { StatCard } from "@/features/dashboard/components/stat-card";
import type { DashboardStat } from "@/types/dashboard";

const DEMO_STATS: readonly DashboardStat[] = [
  {
    id: "documents",
    label: "Documents",
    value: 0,
    statusLabel: "Demo state",
    description: "Placeholder count. No database or storage connected.",
    icon: "document",
  },
  {
    id: "conversations",
    label: "Conversations",
    value: 0,
    statusLabel: "Demo state",
    description: "Placeholder count. No AI session history connected.",
    icon: "chat",
  },
] as const;

export default function DashboardOverviewPage() {
  return (
    <div className="space-y-8">
      <DashboardHeader
        title="Welcome back"
        description="Your personal knowledge workspace overview. Capture, organize, and query ideas in one place."
        showSearch
      />

      <section aria-labelledby="overview-stats-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2
            id="overview-stats-heading"
            className="text-sm font-semibold tracking-tight text-zinc-200"
          >
            Workspace Summary
          </h2>
          <span className="text-xs text-zinc-500">Demo values only</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {DEMO_STATS.map((stat) => (
            <StatCard key={stat.id} stat={stat} />
          ))}
        </div>
      </section>

      <QuickActions />

      <RecentDocuments />
    </div>
  );
}
