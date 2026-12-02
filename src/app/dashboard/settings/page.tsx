import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { EmptyState } from "@/components/ui/empty-state";
import { createClient } from "@/lib/supabase/server";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <div className="space-y-8">
      <DashboardHeader
        title="Settings"
        description="Manage workspace preferences, connected services, and account configuration."
      />

      <section
        aria-labelledby="account-settings-heading"
        className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-6"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2
              id="account-settings-heading"
              className="text-sm font-semibold text-zinc-100"
            >
              Account
            </h2>
            <p className="text-sm text-zinc-400">
              Signed in as{" "}
              <span className="font-medium text-zinc-200">
                {user?.email ?? "Authenticated user"}
              </span>
            </p>
          </div>

          <SignOutButton className="inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950" />
        </div>
      </section>

      <EmptyState
        icon="settings"
        badge="Coming Soon"
        title="Workspace preferences will live here"
        description="Model defaults, citation preferences, and connected integration controls will be added in future phases."
        actionHref="/dashboard"
        actionLabel="Back to Overview"
      />
    </div>
  );
}
