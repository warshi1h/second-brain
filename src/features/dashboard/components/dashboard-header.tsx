import Link from "next/link";
import { SearchIcon } from "@/components/ui/icons";

interface DashboardHeaderProps {
  readonly title: string;
  readonly description: string;
  readonly showSearch?: boolean;
}

export function DashboardHeader({
  title,
  description,
  showSearch = false,
}: DashboardHeaderProps) {
  return (
    <header className="flex flex-col gap-4 border-b border-[var(--border-hairline)] pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1.5">
        <h1 className="font-serif text-3xl font-medium tracking-tight text-[var(--text-ink)] sm:text-4xl">
          {title}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--text-muted)]">
          {description}
        </p>
      </div>

      {showSearch ? (
        <div className="w-full sm:w-80">
          <Link
            href="/dashboard/library#semantic-search-heading"
            aria-label="Open semantic search in My Library"
            className="group flex w-full items-center justify-between gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-muted)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <SearchIcon className="h-4 w-4 shrink-0 text-[var(--text-subtle)] transition-colors group-hover:text-[var(--accent-cobalt)]" />
              <span className="truncate text-xs sm:text-sm">
                Search PDFs &amp; notes...
              </span>
            </span>
            <span className="shrink-0 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-subtle)] group-hover:text-[var(--accent-cobalt-ink)]">
              Library
            </span>
          </Link>
        </div>
      ) : null}
    </header>
  );
}
