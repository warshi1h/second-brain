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
      className="flex flex-col rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-3">
        <div className="flex items-center gap-2">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            Notes
          </h2>
          <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted)]">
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
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--accent-cobalt)] hover:text-[var(--text-ink)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            <RefreshIcon className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={isCreating}
            onClick={onCreateNote}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-[var(--accent-cobalt)] px-2.5 py-1 text-xs font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            <PlusIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{isCreating ? "Creating..." : "New note"}</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Controls */}
      <div className="space-y-2.5 border-b border-[var(--border-hairline)] p-3">
        <div className="relative">
          <label htmlFor="notes-sidebar-search" className="sr-only">
            Search notes by title or content
          </label>
          <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[var(--text-subtle)]">
            <SearchIcon className="h-3.5 w-3.5" />
          </span>
          <input
            id="notes-sidebar-search"
            type="search"
            value={searchInput}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search notes..."
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent-cobalt)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cobalt)]/25"
          />
          {searchInput.length > 0 ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear note search"
              className="absolute inset-y-0 right-1.5 flex items-center px-1 text-[var(--text-subtle)] hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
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
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] ${
              pinnedOnly
                ? "border-[var(--accent-citrus-border)] bg-[var(--accent-citrus)] text-[#17243A]"
                : "border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--accent-cobalt)] hover:text-[var(--text-ink)]"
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
              className="w-full truncate rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-ink)] focus:border-[var(--accent-cobalt)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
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
              className="text-[11px] font-medium text-[var(--accent-cobalt-ink)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {listError ? (
        <div
          role="alert"
          className="m-3 flex items-center justify-between gap-2 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
        >
          <span>{listError}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className="max-h-80 overflow-y-auto p-2.5 lg:max-h-[39rem]">
        {isLoadingList && notes.length === 0 ? (
          <div className="space-y-2 p-1" role="status" aria-busy="true">
            <div className="h-20 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            <div className="h-20 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            <div className="h-20 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
          </div>
        ) : notes.length === 0 ? (
          <div className="flex flex-col items-center px-3 py-8 text-center">
            <span className="flex h-9 w-9 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-subtle)]">
              <NotesIcon className="h-4 w-4" />
            </span>
            <p className="mt-2.5 font-serif text-sm font-medium text-[var(--text-ink)]">
              {hasActiveFilters ? "No matching notes" : "No notes yet"}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
              {hasActiveFilters
                ? "Try clearing your search or tag/pinned filters."
                : "Create your first Markdown note to start capturing ideas."}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={onClearFilters}
                className="mt-3 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1 text-[11px] font-medium text-[var(--text-ink)] hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-1.5">
            <ul className="divide-y divide-[var(--border-hairline)]">
              {notes.map((note) => {
                const isActive = note.id === activeNoteId;
                const indexing = getNoteIndexingPresentation(
                  note.indexingState,
                  note.embeddingError,
                  note.chunkCount,
                );

                return (
                  <li key={note.id} className="py-1 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() => onSelectNote(note.id)}
                      aria-current={isActive ? "true" : undefined}
                      className={`relative w-full rounded px-2.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] ${
                        isActive
                          ? "bg-[var(--bg-periwinkle)]"
                          : "hover:bg-[var(--bg-surface-muted)]/55"
                      }`}
                    >
                      {isActive ? (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-[var(--accent-cobalt)]"
                        />
                      ) : null}
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`truncate font-serif text-sm font-medium ${
                            isActive
                              ? "text-[var(--accent-cobalt-ink)]"
                              : "text-[var(--text-ink)]"
                          }`}
                        >
                          {note.title}
                        </p>
                        {note.isPinned ? (
                          <PinIcon
                            aria-label="Pinned note"
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-vermilion)]"
                          />
                        ) : null}
                      </div>

                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {note.excerpt.length > 0
                          ? note.excerpt
                          : "Empty draft note"}
                      </p>

                      {note.tags.length > 0 ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          {note.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                            >
                              #{tag}
                            </span>
                          ))}
                          {note.tags.length > 3 ? (
                            <span className="font-mono text-[10px] text-[var(--text-subtle)]">
                              +{note.tags.length - 3}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[10px]">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-medium ${indexing.toneClass}`}
                        >
                          {indexing.label}
                        </span>
                        <span className="text-[var(--text-subtle)]">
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
                  className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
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
