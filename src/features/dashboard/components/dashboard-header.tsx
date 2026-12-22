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
    <header className="flex flex-col gap-4 border-b border-zinc-800/80 pb-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">
          {title}
        </h1>
        <p className="text-sm text-zinc-400">{description}</p>
      </div>

      {showSearch ? (
        <div className="w-full sm:w-80">
          <Link
            href="/dashboard/library#semantic-search-heading"
            aria-label="Open semantic search in My Library"
            className="group flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-400 transition-colors hover:border-indigo-500/40 hover:bg-zinc-900 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <SearchIcon className="h-4 w-4 shrink-0 text-zinc-500 transition-colors group-hover:text-indigo-400" />
              <span className="truncate">Search PDFs &amp; notes...</span>
            </span>
            <span className="shrink-0 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400 group-hover:border-indigo-500/30 group-hover:text-indigo-300">
              Library
            </span>
          </Link>
        </div>
      ) : null}
    </header>
  );
}
