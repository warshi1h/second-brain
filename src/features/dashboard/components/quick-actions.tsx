import Link from "next/link";
import { AppIcon } from "@/components/ui/icons";

const ACTION_ENTRIES = [
  {
    index: "01",
    href: "/dashboard/library",
    icon: "upload",
    title: "Upload Document",
    description:
      "Archive a PDF in private storage, extract pages, and index chunks.",
    dotClass: "bg-[var(--accent-cobalt)]",
  },
  {
    index: "02",
    href: "/dashboard/notes",
    icon: "notes",
    title: "Write Note",
    description:
      "Draft Markdown notes with tags, pinning, KaTeX preview, and autosave.",
    dotClass: "bg-[var(--accent-citrus-border)]",
  },
  {
    index: "03",
    href: "/dashboard/chat",
    icon: "sparkles",
    title: "Start Conversation",
    description:
      "Ask questions and synthesize insights across your sources with citations.",
    dotClass: "bg-[var(--accent-vermilion)]",
  },
] as const;

export function QuickActions() {
  return (
    <section
      aria-labelledby="quick-actions-heading"
      className="min-w-0 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="quick-actions-heading"
          className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-subtle)]"
        >
          Quick Actions
        </h2>
        <span className="font-mono text-[11px] text-[var(--text-subtle)]">
          Studio tools
        </span>
      </div>

      {/* Integrated into the paper canvas with clean hairlines instead of a boxed card */}
      <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
        {ACTION_ENTRIES.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="group flex items-start justify-between gap-3 rounded-sm px-2 py-4 text-left transition-colors hover:bg-[var(--bg-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            <div className="flex min-w-0 items-start gap-3">
              <span
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded text-[var(--text-muted)] transition-colors group-hover:bg-[var(--bg-periwinkle)] group-hover:text-[var(--accent-cobalt)]"
              >
                <AppIcon name={item.icon} className="h-4 w-4" />
              </span>

              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`inline-block h-1.5 w-1.5 rounded-full ${item.dotClass}`}
                  />
                  <span className="font-mono text-[10px] text-[var(--text-subtle)]">
                    {item.index}
                  </span>
                  <span className="text-sm font-semibold text-[var(--text-ink)] group-hover:text-[var(--accent-cobalt-ink)]">
                    {item.title}
                  </span>
                </div>
                <span className="block text-xs leading-relaxed text-[var(--text-muted)]">
                  {item.description}
                </span>
              </div>
            </div>

            <span
              aria-hidden="true"
              className="mt-1 shrink-0 font-mono text-xs font-medium text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent-cobalt-ink)]"
            >
              →
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
