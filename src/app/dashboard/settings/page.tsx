import { EmptyState } from "@/components/ui/empty-state";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { createClient } from "@/lib/supabase/server";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <div className="space-y-9">
      <DashboardHeader
        title="Settings"
        description="Manage workspace preferences, connected services, and account configuration."
      />

      <section
        aria-labelledby="account-settings-heading"
        className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
      >
        <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <h2
              id="account-settings-heading"
              className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-subtle)]"
            >
              Account
            </h2>
            <p className="text-sm text-[var(--text-muted)]">
              Signed in as{" "}
              <span className="font-mono text-xs font-medium text-[var(--text-ink)]">
                {user?.email ?? "Authenticated user"}
              </span>
            </p>
          </div>

          <SignOutButton className="inline-flex items-center justify-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] hover:text-[var(--accent-cobalt-ink)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]" />
        </div>

        <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-[var(--text-ink)]">
              Workspace Appearance
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Warm Paper light mode is default; switch anytime to Midnight Ink dark mode.
            </p>
          </div>
          <ThemeToggle />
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
