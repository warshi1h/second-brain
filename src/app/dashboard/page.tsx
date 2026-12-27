import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { QuickActions } from "@/features/dashboard/components/quick-actions";
import { RecentDocuments } from "@/features/dashboard/components/recent-documents";
import { StatCard } from "@/features/dashboard/components/stat-card";
import { getUserConversationCount } from "@/services/ai/conversations";
import { getUserDashboardDocumentSummary } from "@/services/documents/queries";
import { getUserNoteCount } from "@/services/notes/queries";
import type { DashboardStat } from "@/types/dashboard";

export default async function DashboardOverviewPage() {
  const [{ documentCount, recentDocuments }, noteCountResult, conversationCount] =
    await Promise.all([
      getUserDashboardDocumentSummary(),
      getUserNoteCount(),
      getUserConversationCount(),
    ]);

  const noteCount = noteCountResult.ok ? noteCountResult.data : 0;

  const stats: readonly DashboardStat[] = [
    {
      id: "documents",
      label: "Documents",
      value: documentCount,
      statusLabel: "Private library",
      description:
        documentCount === 1
          ? "1 PDF archived in private storage."
          : `${documentCount} PDFs archived in private storage.`,
      icon: "document",
    },
    {
      id: "notes",
      label: "Notes",
      value: noteCount,
      statusLabel: "Markdown notes",
      description:
        noteCount === 1
          ? "1 personal Markdown note saved."
          : `${noteCount} personal Markdown notes saved.`,
      icon: "notes",
    },
    {
      id: "conversations",
      label: "Conversations",
      value: conversationCount,
      statusLabel: "Chat history",
      description:
        conversationCount === 1
          ? "1 grounded AI thread saved."
          : `${conversationCount} grounded AI threads saved.`,
      icon: "chat",
    },
  ];

  return (
    <div className="space-y-10">
      <DashboardHeader
        title="Welcome back"
        description="Your personal research studio. Capture notes, preserve private PDFs, and query across your archive."
        showSearch
      />

      {/* Light, un-boxed ruled summary ledger */}
      <section aria-labelledby="overview-stats-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="overview-stats-heading"
            className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-subtle)]"
          >
            Workspace Summary
          </h2>
          <span className="font-mono text-[11px] text-[var(--text-subtle)]">
            Live documents · Live notes · Live chat history
          </span>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {stats.map((stat) => (
            <StatCard key={stat.id} stat={stat} />
          ))}
        </div>
      </section>

      {/* Primary Recent Documents ledger + integrated Quick Actions studio links */}
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:items-start">
        <RecentDocuments documents={recentDocuments} />
        <QuickActions />
      </div>
    </div>
  );
}
