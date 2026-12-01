import type { QuickActionItem } from "@/types/dashboard";
import { DashboardIcon } from "@/components/dashboard/icons";

const QUICK_ACTIONS: readonly QuickActionItem[] = [
  {
    id: "upload-document",
    title: "Upload Document",
    description:
      "Import markdown notes, PDFs, or reference files into your personal library.",
    statusLabel: "Coming soon",
    icon: "upload",
  },
  {
    id: "start-conversation",
    title: "Start Conversation",
    description:
      "Ask questions and synthesize insights across your saved knowledge with Gemini.",
    statusLabel: "Coming soon",
    icon: "sparkles",
  },
] as const;

export function QuickActions() {
  return (
    <section aria-labelledby="quick-actions-heading" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2
          id="quick-actions-heading"
          className="text-sm font-semibold tracking-tight text-zinc-200"
        >
          Quick Actions
        </h2>
        <span className="text-xs text-zinc-500">
          Enabled once backend integrations are added
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {QUICK_ACTIONS.map((action) => (
          <button
            key={action.id}
            type="button"
            disabled
            aria-disabled="true"
            className="group flex cursor-not-allowed items-start justify-between gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-5 text-left opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            <div className="flex items-start gap-3.5">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/20 bg-indigo-500/10 text-indigo-400/80">
                <DashboardIcon name={action.icon} className="h-4 w-4" />
              </span>
              <div className="space-y-1">
                <span className="block text-sm font-medium text-zinc-200">
                  {action.title}
                </span>
                <span className="block text-xs leading-relaxed text-zinc-500">
                  {action.description}
                </span>
              </div>
            </div>

            <span className="shrink-0 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
              {action.statusLabel}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
