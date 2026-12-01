import { SearchIcon } from "@/components/dashboard/icons";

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
          <label htmlFor="workspace-search" className="sr-only">
            Search workspace (visual preview only)
          </label>
          <div className="relative flex items-center">
            <SearchIcon className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-500" />
            <input
              id="workspace-search"
              type="search"
              disabled
              readOnly
              value=""
              placeholder="Search notes & chats..."
              aria-describedby="workspace-search-hint"
              className="w-full cursor-not-allowed rounded-lg border border-zinc-800 bg-zinc-900/70 py-2 pl-9 pr-24 text-sm text-zinc-400 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
            />
            <span
              id="workspace-search-hint"
              className="pointer-events-none absolute right-2 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500"
            >
              Preview
            </span>
          </div>
        </div>
      ) : null}
    </header>
  );
}
