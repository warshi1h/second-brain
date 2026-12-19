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
          ? "1 PDF stored in your private library."
          : `${documentCount} PDFs stored in your private library.`,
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
          ? "1 saved AI conversation."
          : `${conversationCount} saved AI conversations.`,
      icon: "chat",
    },
  ];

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
          <span className="text-xs text-zinc-500">
            Live documents · Live notes · Live chat history
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stats.map((stat) => (
            <StatCard key={stat.id} stat={stat} />
          ))}
        </div>
      </section>

      <QuickActions />

      <RecentDocuments documents={recentDocuments} />
    </div>
  );
}
