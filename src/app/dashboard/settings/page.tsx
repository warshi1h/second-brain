import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { EmptyState } from "@/components/dashboard/empty-state";

export default function SettingsPage() {
  return (
    <div className="space-y-8">
      <DashboardHeader
        title="Settings"
        description="Manage workspace preferences, connected services, and account configuration."
      />

      <EmptyState
        icon="settings"
        badge="Coming Soon"
        title="Workspace settings will live here"
        description="Account profile, authentication, and model configuration controls will be added in future phases."
        actionHref="/dashboard"
        actionLabel="Back to Overview"
      />
    </div>
  );
}
