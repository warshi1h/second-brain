import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { EmptyState } from "@/components/ui/empty-state";

export default function LibraryPage() {
  return (
    <div className="space-y-8">
      <DashboardHeader
        title="My Library"
        description="Browse, filter, and organize your saved notes, clips, and uploaded documents."
        showSearch
      />

      <EmptyState
        icon="library"
        badge="Coming Soon"
        title="Your knowledge library is empty"
        description="Document storage, tagging, and file uploads will be connected in an upcoming milestone."
        actionHref="/dashboard"
        actionLabel="Back to Overview"
      />
    </div>
  );
}
