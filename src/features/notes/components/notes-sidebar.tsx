"use client";

import {
  CloseIcon,
  NotesIcon,
  PinIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
} from "@/components/ui/icons";
import { getNoteIndexingPresentation } from "@/lib/notes/ui";
import type { NoteSummary } from "@/types/notes";

interface NotesSidebarProps {
  readonly notes: readonly NoteSummary[];
  readonly activeNoteId: string | null;
  readonly isLoadingList: boolean;
  readonly isLoadingMore: boolean;
  readonly listError: string | null;
  readonly hasMore: boolean;
  readonly searchInput: string;
  readonly selectedTag: string | null;
  readonly pinnedOnly: boolean;
  readonly availableTags: readonly string[];
  readonly isCreating: boolean;
  readonly onSearchChange: (value: string) => void;
  readonly onSelectTag: (tag: string | null) => void;
  readonly onTogglePinnedOnly: () => void;
  readonly onClearFilters: () => void;
  readonly onRefresh: () => void;
  readonly onLoadMore: () => void;
  readonly onSelectNote: (noteId: string) => void;
  readonly onCreateNote: () => void;
}

const NOTE_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});

export function NotesSidebar({
  notes,
  activeNoteId,
  isLoadingList,
  isLoadingMore,
  listError,
  hasMore,
  searchInput,
  selectedTag,
  pinnedOnly,
  availableTags,
  isCreating,
  onSearchChange,
  onSelectTag,
  onTogglePinnedOnly,
  onClearFilters,
  onRefresh,
  onLoadMore,
  onSelectNote,
  onCreateNote,
}: NotesSidebarProps) {
  const hasActiveFilters =
    searchInput.trim().length > 0 || selectedTag !== null || pinnedOnly;

  return (
    <aside
      aria-label="Notes list"
      className="flex flex-col rounded-xl border border-zinc-800/80 bg-zinc-900/50"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-3.5 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Notes
          </h2>
          <span className="rounded-full border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
            {notes.length}
            {hasMore ? "+" : ""}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isLoadingList}
            onClick={onRefresh}
            aria-label="Refresh notes list"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <RefreshIcon className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={isCreating}
            onClick={onCreateNote}
            className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-300 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>{isCreating ? "Creating..." : "New note"}</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Controls */}
      <div className="space-y-2.5 border-b border-zinc-800/70 p-3">
        <div className="relative">
          <label htmlFor="notes-sidebar-search" className="sr-only">
            Search notes by title or content
          </label>
          <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-zinc-500">
            <SearchIcon className="h-3.5 w-3.5" />
          </span>
          <input
            id="notes-sidebar-search"
            type="search"
            value={searchInput}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search notes..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-7 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
          {searchInput.length > 0 ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear note search"
              className="absolute inset-y-0 right-1.5 flex items-center px-1 text-zinc-500 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <CloseIcon className="h-3 w-3" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={pinnedOnly}
            onClick={onTogglePinnedOnly}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
              pinnedOnly
                ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
            }`}
          >
            <PinIcon className="h-3 w-3" />
            <span>Pinned</span>
          </button>

          <label htmlFor="notes-sidebar-tag-filter" className="min-w-0 flex-1">
            <span className="sr-only">Filter notes by tag</span>
            <select
              id="notes-sidebar-tag-filter"
              name="tagFilter"
              aria-label="Filter notes by tag"
              value={selectedTag ?? ""}
              onChange={(event) =>
                onSelectTag(
                  event.target.value.length > 0 ? event.target.value : null,
                )
              }
              className="w-full truncate rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 focus:border-indigo-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <option value="">All tags</option>
              {availableTags.map((tag) => (
                <option key={tag} value={tag}>
                  #{tag}
                </option>
              ))}
            </select>
          </label>

          {hasActiveFilters ? (
            <button
              type="button"
              onClick={onClearFilters}
              className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {listError ? (
        <div
          role="alert"
          className="m-3 flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          <span>{listError}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 font-medium underline underline-offset-2 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className="max-h-80 overflow-y-auto p-2 lg:max-h-[38rem]">
        {isLoadingList && notes.length === 0 ? (
          <div className="space-y-2 p-1" role="status" aria-busy="true">
            <div className="h-20 animate-pulse rounded-lg bg-zinc-800/50" />
            <div className="h-20 animate-pulse rounded-lg bg-zinc-800/50" />
            <div className="h-20 animate-pulse rounded-lg bg-zinc-800/50" />
          </div>
        ) : notes.length === 0 ? (
          <div className="flex flex-col items-center px-3 py-8 text-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-500">
              <NotesIcon className="h-4 w-4" />
            </span>
            <p className="mt-2.5 text-xs font-medium text-zinc-300">
              {hasActiveFilters ? "No matching notes" : "No notes yet"}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
              {hasActiveFilters
                ? "Try clearing your search or tag/pinned filters."
                : "Create your first Markdown note to start capturing ideas."}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={onClearFilters}
                className="mt-3 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-1.5">
            <ul className="space-y-1.5">
              {notes.map((note) => {
                const isActive = note.id === activeNoteId;
                const indexing = getNoteIndexingPresentation(
                  note.indexingState,
                  note.embeddingError,
                  note.chunkCount,
                );

                return (
                  <li key={note.id}>
                    <button
                      type="button"
                      onClick={() => onSelectNote(note.id)}
                      aria-current={isActive ? "true" : undefined}
                      className={`w-full rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                        isActive
                          ? "border-indigo-500/40 bg-indigo-500/10"
                          : "border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700 hover:bg-zinc-900/70"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`truncate text-xs font-semibold ${
                            isActive ? "text-indigo-200" : "text-zinc-100"
                          }`}
                        >
                          {note.title}
                        </p>
                        {note.isPinned ? (
                          <PinIcon
                            aria-label="Pinned note"
                            className="mt-0.5 h-3 w-3 shrink-0 text-amber-400"
                          />
                        ) : null}
                      </div>

                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                        {note.excerpt.length > 0
                          ? note.excerpt
                          : "Empty draft note"}
                      </p>

                      {note.tags.length > 0 ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          {note.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300"
                            >
                              #{tag}
                            </span>
                          ))}
                          {note.tags.length > 3 ? (
                            <span className="text-[10px] text-zinc-500">
                              +{note.tags.length - 3}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="mt-2 flex items-center justify-between gap-2 text-[10px]">
                        <span
                          className={`rounded-full border px-1.5 py-0.5 font-medium ${indexing.toneClass}`}
                        >
                          {indexing.label}
                        </span>
                        <span className="text-zinc-500">
                          {NOTE_TIME_FORMATTER.format(new Date(note.updatedAt))}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            {hasMore ? (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={isLoadingMore}
                  onClick={onLoadMore}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  {isLoadingMore ? "Loading more..." : "Load more notes"}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
}
