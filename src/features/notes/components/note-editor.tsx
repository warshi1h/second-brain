"use client";

import { useState } from "react";
import {
  NotesIcon,
  PinIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from "@/components/ui/icons";
import { MarkdownRenderer } from "@/components/ui/markdown-renderer";
import { LocalTimestamp } from "@/components/ui/local-timestamp";
import { NoteTagsInput } from "@/features/notes/components/note-tags-input";
import {
  NOTE_CONTENT_MAX_BYTES,
  NOTE_TITLE_MAX_LENGTH,
} from "@/lib/notes/constants";
import {
  getNoteIndexingPresentation,
  type NoteDraftState,
  type NoteEditorMode,
  type NoteSaveStatus,
} from "@/lib/notes/ui";
import { utf8ByteLength } from "@/lib/notes/validation";
import type { NoteRecord } from "@/types/notes";

interface NoteEditorProps {
  readonly note: NoteRecord | null;
  readonly draft: NoteDraftState | null;
  readonly isLoadingNote: boolean;
  readonly detailError: string | null;
  readonly saveStatus: NoteSaveStatus;
  readonly saveError: string | null;
  readonly lastSavedAt: string | null;
  readonly isIndexing: boolean;
  readonly indexNotice: string | null;
  readonly isCreating: boolean;
  readonly onRetryLoadNote: () => void;
  readonly onCreateNote: () => void;
  readonly onChangeTitle: (title: string) => void;
  readonly onChangeContent: (content: string) => void;
  readonly onChangeTags: (tags: readonly string[]) => void;
  readonly onTogglePin: () => void;
  readonly onSaveNow: () => void;
  readonly onRetrySave: () => void;
  readonly onReloadConflict: () => void;
  readonly onOverwriteConflict: () => void;
  readonly onRequestDelete: (note: NoteRecord) => void;
  readonly onTriggerIndexing: (options?: { readonly force?: boolean }) => void;
}

const SAVED_STATUS_IDLE_FALLBACK = "Saved";

export function NoteEditor({
  note,
  draft,
  isLoadingNote,
  detailError,
  saveStatus,
  saveError,
  lastSavedAt,
  isIndexing,
  indexNotice,
  isCreating,
  onRetryLoadNote,
  onCreateNote,
  onChangeTitle,
  onChangeContent,
  onChangeTags,
  onTogglePin,
  onSaveNow,
  onRetrySave,
  onReloadConflict,
  onOverwriteConflict,
  onRequestDelete,
  onTriggerIndexing,
}: NoteEditorProps) {
  const [editorMode, setEditorMode] = useState<NoteEditorMode>("split");

  if (isLoadingNote) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="flex min-h-[28rem] flex-col gap-4 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5"
      >
        <div className="h-9 w-2/3 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
        <div className="h-6 w-1/3 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
        <div className="flex-1 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
      </div>
    );
  }

  if (detailError) {
    return (
      <div
        role="alert"
        className="flex min-h-[22rem] flex-col items-center justify-center rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-6 text-center"
      >
        <p className="text-sm font-medium text-[var(--status-error-text)]">
          {detailError}
        </p>
        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={onRetryLoadNote}
            className="rounded-md border border-[var(--status-error-border)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--status-error-text)] hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-vermilion)]"
          >
            Retry
          </button>
          <button
            type="button"
            disabled={isCreating}
            onClick={onCreateNote}
            className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] hover:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            New note
          </button>
        </div>
      </div>
    );
  }

  if (!note || !draft) {
    return (
      <div className="flex min-h-[28rem] flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
        <NotesIcon className="h-6 w-6 text-[var(--accent-cobalt)]" />
        <h3 className="mt-4 font-serif text-lg font-medium text-[var(--text-ink)]">
          Select or create a Markdown note
        </h3>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
          Write structured notes with live KaTeX math and syntax-highlighted
          code preview, tag them, and index them alongside your PDFs.
        </p>
        <button
          type="button"
          disabled={isCreating}
          onClick={onCreateNote}
          className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-cobalt)] px-4 py-2 text-xs font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
        >
          <PlusIcon className="h-4 w-4" />
          <span>{isCreating ? "Creating..." : "Create a new note"}</span>
        </button>
      </div>
    );
  }

  const effectiveIndexingState = isIndexing ? "processing" : note.indexingState;
  const indexingInfo = getNoteIndexingPresentation(
    effectiveIndexingState,
    note.embeddingError,
    note.chunkCount,
  );
  const contentBytes = utf8ByteLength(draft.content);
  const isOverContentLimit = contentBytes > NOTE_CONTENT_MAX_BYTES;
  const isConflict = saveStatus === "conflict";

  return (
    <section
      aria-label="Note editor"
      className="flex min-h-[36rem] min-w-0 flex-col overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      {/* Top Studio Header */}
      <div className="space-y-3 border-b border-[var(--border-hairline)] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <label htmlFor="note-editor-title" className="sr-only">
              Note title
            </label>
            <input
              id="note-editor-title"
              type="text"
              value={draft.title}
              maxLength={NOTE_TITLE_MAX_LENGTH}
              onChange={(event) => onChangeTitle(event.target.value)}
              placeholder="Untitled Note"
              className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 font-serif text-xl font-medium tracking-tight text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] hover:border-[var(--border-hairline)] focus:border-[var(--accent-cobalt)] focus:bg-[var(--bg-canvas)] focus:px-2.5 focus:outline-none focus:ring-2 focus:ring-[var(--accent-cobalt)]/25 sm:text-2xl"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={draft.isPinned}
              onClick={onTogglePin}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] ${
                draft.isPinned
                  ? "border-[var(--accent-citrus-border)] bg-[var(--accent-citrus)] text-[#17243A]"
                  : "border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--accent-cobalt)] hover:text-[var(--text-ink)]"
              }`}
            >
              <PinIcon className="h-3.5 w-3.5" />
              <span>{draft.isPinned ? "Pinned" : "Pin"}</span>
            </button>

            <button
              type="button"
              disabled={isConflict}
              aria-busy={saveStatus === "saving"}
              onClick={onSaveNow}
              className="rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              Save now
            </button>

            <button
              type="button"
              onClick={() => onRequestDelete(note)}
              aria-label={`Delete ${note.title}`}
              className="inline-flex items-center gap-1 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--status-error-text)] transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-vermilion)]"
            >
              <TrashIcon className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>

        {/* Status Bar: Save State, Version, & Indexing Status */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span
              role="status"
              aria-live="polite"
              className={`font-mono font-medium ${
                saveStatus === "saving"
                  ? "text-[var(--accent-cobalt-ink)]"
                  : saveStatus === "saved" || saveStatus === "idle"
                    ? "text-[var(--status-ready-text)]"
                    : saveStatus === "dirty"
                      ? "text-[var(--status-warn-text)]"
                      : "text-[var(--status-error-text)]"
              }`}
            >
              {saveStatus === "saving"
                ? "Saving..."
                : saveStatus === "dirty"
                  ? "Unsaved changes"
                  : saveStatus === "conflict"
                    ? "Version conflict detected"
                    : saveStatus === "error"
                      ? "Save failed"
                      : lastSavedAt ? (
                        <>
                          Saved ·{" "}
                          <LocalTimestamp
                            value={lastSavedAt}
                            preset="timeWithSeconds"
                          />
                        </>
                      ) : (
                        SAVED_STATUS_IDLE_FALLBACK
                      )}
            </span>

            <span aria-hidden="true" className="text-[var(--border-strong)]">
              ·
            </span>
            <span className="font-mono text-[var(--text-subtle)]">
              v{note.contentVersion}
            </span>

            <span aria-hidden="true" className="text-[var(--border-strong)]">
              ·
            </span>
            <span
              title={indexingInfo.description}
              className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${indexingInfo.toneClass}`}
            >
              {indexingInfo.label}
            </span>

            {(indexingInfo.canRetry || indexingInfo.canReindex) &&
            !isIndexing &&
            draft.content.trim().length > 0 ? (
              <button
                type="button"
                disabled={saveStatus === "saving" || saveStatus === "dirty"}
                onClick={() =>
                  onTriggerIndexing({
                    force: note.embeddingStatus === "ready",
                  })
                }
                className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:text-[var(--accent-cobalt-ink)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
              >
                <RefreshIcon className="h-2.5 w-2.5" />
                <span>
                  {indexingInfo.canRetry ? "Retry index" : "Re-index"}
                </span>
              </button>
            ) : null}
          </div>

          <div
            role="group"
            aria-label="Editor view mode"
            className="inline-flex rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-0.5"
          >
            {(
              [
                { mode: "write", label: "Write" },
                { mode: "split", label: "Split" },
                { mode: "preview", label: "Preview" },
              ] as const
            ).map((tab) => {
              const active = editorMode === tab.mode;
              return (
                <button
                  key={tab.mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setEditorMode(tab.mode)}
                  className={`rounded-sm px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] ${
                    active
                      ? "bg-[var(--bg-periwinkle)] text-[var(--accent-cobalt-ink)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tags */}
        <NoteTagsInput
          tags={draft.tags}
          disabled={isConflict}
          onChangeTags={onChangeTags}
        />

        {/* Optimistic Concurrency Conflict Banner */}
        {isConflict ? (
          <div
            role="alert"
            className="flex flex-col gap-2.5 rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] p-3 text-xs text-[var(--status-warn-text)] sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="font-semibold">
                This note was modified elsewhere since you loaded it.
              </p>
              <p className="mt-0.5 opacity-90">
                Choose to load the newer saved version or overwrite it with your
                current edits.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onReloadConflict}
                className="rounded border border-[var(--status-warn-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--status-warn-text)] hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
              >
                Reload latest
              </button>
              <button
                type="button"
                onClick={onOverwriteConflict}
                className="rounded bg-[var(--accent-vermilion)] px-2.5 py-1 text-xs font-semibold text-[#17243A] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-vermilion)]"
              >
                Overwrite with mine
              </button>
            </div>
          </div>
        ) : null}

        {/* Save / Indexing Error Feedback */}
        {saveStatus === "error" && saveError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
          >
            <span>{saveError}</span>
            <button
              type="button"
              onClick={onRetrySave}
              className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              Retry save
            </button>
          </div>
        ) : null}

        {indexNotice ? (
          <p
            role="status"
            className="font-mono text-[11px] text-[var(--status-warn-text)]"
          >
            {indexNotice}
          </p>
        ) : note.embeddingStatus === "failed" && note.embeddingError ? (
          <p className="font-mono text-[11px] text-[var(--status-error-text)]">
            {note.embeddingError}
          </p>
        ) : null}
      </div>

      {/* Write / Split / Preview Body */}
      <div
        className={`grid flex-1 gap-0 ${
          editorMode === "split"
            ? "xl:grid-cols-2 xl:divide-x xl:divide-[var(--border-hairline)]"
            : "grid-cols-1"
        }`}
      >
        {editorMode !== "preview" ? (
          <div className="flex min-h-[24rem] min-w-0 flex-col p-4 sm:p-5">
            <label htmlFor="note-markdown-editor" className="sr-only">
              Note Markdown content
            </label>
            <textarea
              id="note-markdown-editor"
              value={draft.content}
              onChange={(event) => onChangeContent(event.target.value)}
              placeholder="# Start writing in Markdown...

Use headings, **bold**, lists, tables, `code blocks`, and KaTeX math like $E = mc^2$."
              className="min-h-[22rem] w-full flex-1 resize-y rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent-cobalt)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cobalt)]/20 sm:text-sm"
            />
            <div className="mt-2.5 flex items-center justify-between font-mono text-[11px]">
              <span className="text-[var(--text-subtle)]">
                Markdown &amp; KaTeX supported
              </span>
              <span
                className={
                  isOverContentLimit
                    ? "font-semibold text-[var(--status-error-text)]"
                    : "text-[var(--text-subtle)]"
                }
              >
                {contentBytes.toLocaleString("en-US")} /{" "}
                {NOTE_CONTENT_MAX_BYTES.toLocaleString("en-US")} bytes
              </span>
            </div>
          </div>
        ) : null}

        {editorMode !== "write" ? (
          <div className="min-h-[24rem] min-w-0 overflow-y-auto bg-[var(--bg-surface)] p-5 sm:p-6">
            {editorMode === "split" ? (
              <p className="mb-3 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--text-subtle)]">
                Live Preview
              </p>
            ) : null}

            {draft.content.trim().length === 0 ? (
              <p className="text-xs italic text-[var(--text-subtle)]">
                Nothing to preview yet. Write Markdown content to see formatted
                headings, tables, math, and syntax-highlighted code.
              </p>
            ) : (
              <div className="mx-auto max-w-[65ch]">
                <MarkdownRenderer content={draft.content} />
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
