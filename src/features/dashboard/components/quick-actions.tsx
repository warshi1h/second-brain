import Link from "next/link";
import { AppIcon } from "@/components/ui/icons";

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
          PDFs, Notes &amp; AI chat ready
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          href="/dashboard/library"
          className="group flex items-start justify-between gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-5 text-left transition-colors hover:border-indigo-500/40 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
        >
          <div className="flex items-start gap-3.5">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 transition-colors group-hover:bg-indigo-500/20">
              <AppIcon name="upload" className="h-4 w-4" />
            </span>
            <div className="space-y-1">
              <span className="block text-sm font-medium text-zinc-100">
                Upload Document
              </span>
              <span className="block text-xs leading-relaxed text-zinc-400">
                Upload a PDF to your private library and manage saved files.
              </span>
            </div>
          </div>

          <span className="shrink-0 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
            Open →
          </span>
        </Link>

        <Link
          href="/dashboard/notes"
          className="group flex items-start justify-between gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-5 text-left transition-colors hover:border-indigo-500/40 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
        >
          <div className="flex items-start gap-3.5">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 transition-colors group-hover:bg-indigo-500/20">
              <AppIcon name="notes" className="h-4 w-4" />
            </span>
            <div className="space-y-1">
              <span className="block text-sm font-medium text-zinc-100">
                Write Note
              </span>
              <span className="block text-xs leading-relaxed text-zinc-400">
                Capture Markdown notes with tags, pinning, and live preview.
              </span>
            </div>
          </div>

          <span className="shrink-0 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
            Open →
          </span>
        </Link>

        <Link
          href="/dashboard/chat"
          className="group flex items-start justify-between gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-5 text-left transition-colors hover:border-indigo-500/40 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
        >
          <div className="flex items-start gap-3.5">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 transition-colors group-hover:bg-indigo-500/20">
              <AppIcon name="sparkles" className="h-4 w-4" />
            </span>
            <div className="space-y-1">
              <span className="block text-sm font-medium text-zinc-100">
                Start Conversation
              </span>
              <span className="block text-xs leading-relaxed text-zinc-400">
                Ask questions and synthesize insights across your saved
                knowledge with Gemini.
              </span>
            </div>
          </div>

          <span className="shrink-0 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
            Open →
          </span>
        </Link>
      </div>
    </section>
  );
}
