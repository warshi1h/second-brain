"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { NotesIcon, PlusIcon } from "@/components/ui/icons";
import { DeleteNoteDialog } from "@/features/notes/components/delete-note-dialog";
import { NoteEditor } from "@/features/notes/components/note-editor";
import { NotesSidebar } from "@/features/notes/components/notes-sidebar";
import { useNoteIndexing } from "@/features/notes/hooks/use-note-indexing";
import { useNotesWorkspace } from "@/features/notes/hooks/use-notes-workspace";
import type { NoteRecord, NoteSummary } from "@/types/notes";

interface NotesWorkspaceProps {
  readonly initialNotes: readonly NoteSummary[];
  readonly initialLimit: number;
  readonly initialHasMore: boolean;
  readonly initialSelectedNote: NoteRecord | null;
  readonly initialRequestedNoteId: string | null;
  readonly initialError: string | null;
}

export function NotesWorkspace({
  initialNotes,
  initialLimit,
  initialHasMore,
  initialSelectedNote,
  initialRequestedNoteId,
  initialError,
}: NotesWorkspaceProps) {
  const [showMobileList, setShowMobileList] = useState(
    !initialSelectedNote && initialNotes.length > 0,
  );
  const [pendingDeleteNote, setPendingDeleteNote] =
    useState<NoteRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const applyExternalUpdateRef = useRef<(updated: NoteRecord) => void>(
    () => undefined,
  );
  const authExpiredCallbackRef = useRef<() => void>(() => undefined);

  const indexing = useNoteIndexing({
    onNoteIndexed: useCallback(
      (updatedNote: NoteRecord) => applyExternalUpdateRef.current(updatedNote),
      [],
    ),
    onAuthExpired: useCallback(() => authExpiredCallbackRef.current(), []),
  });

  const {
    notes,
    hasMore,
    isLoadingList,
    isLoadingMore,
    listError,
    searchInput,
    setSearchInput,
    selectedTag,
    setSelectedTag,
    pinnedOnly,
    setPinnedOnly,
    availableTags,
    activeNote,
    isLoadingNote,
    detailError,
    isCreating,
    actionError,
    setActionError,
    isAuthExpired,
    autosave,
    selectNote,
    createNewNote,
    deleteNote,
    refreshList,
    loadMoreNotes,
    clearFilters,
    reloadActiveNote,
    applyExternalNoteUpdate,
  } = useNotesWorkspace({
    initialNotes,
    initialLimit,
    initialHasMore,
    initialSelectedNote,
    initialRequestedNoteId,
    initialError,
    onNoteEligibleForIndexing: indexing.scheduleNoteIndexing,
    onCancelNoteIndexing: indexing.cancelIndexing,
  });

  useEffect(() => {
    applyExternalUpdateRef.current = applyExternalNoteUpdate;
    authExpiredCallbackRef.current = () => {
      setActionError("Your session has expired. Please sign in again.");
    };
  }, [applyExternalNoteUpdate, setActionError]);

  const handleSelectNote = async (noteId: string) => {
    const ok = await selectNote(noteId);
    if (ok) {
      setShowMobileList(false);
    }
  };

  const handleCreateNote = async () => {
    const ok = await createNewNote();
    if (ok) {
      setShowMobileList(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteNote || isDeleting) {
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);

    const res = await deleteNote(pendingDeleteNote.id);
    setIsDeleting(false);

    if (!res.ok) {
      setDeleteError(res.error);
      return;
    }

    setPendingDeleteNote(null);
  };

  return (
    <div className="space-y-4">
      {isAuthExpired ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 sm:text-sm"
        >
          <span>
            Your session has expired. Sign in again to save or load your notes.
          </span>
          <Link
            href="/login"
            className="rounded-md border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            Sign in
          </Link>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="shrink-0 font-medium text-amber-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Mobile Notes Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2.5 lg:hidden">
        <button
          type="button"
          aria-expanded={showMobileList}
          onClick={() => setShowMobileList((prev) => !prev)}
          className="inline-flex items-center gap-2 text-xs font-medium text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <NotesIcon className="h-4 w-4 text-indigo-400" />
          <span>
            {showMobileList
              ? "Hide notes list"
              : `Browse notes (${notes.length}${hasMore ? "+" : ""})`}
          </span>
        </button>

        <button
          type="button"
          disabled={isCreating}
          onClick={() => void handleCreateNote()}
          className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <PlusIcon className="h-3.5 w-3.5" />
          <span>{isCreating ? "Creating..." : "New note"}</span>
        </button>
      </div>

      {listError && !showMobileList ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200 lg:hidden"
        >
          <span>{listError}</span>
          <button
            type="button"
            onClick={refreshList}
            className="shrink-0 font-medium underline underline-offset-2 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
        <div className={showMobileList ? "block" : "hidden lg:block"}>
          <NotesSidebar
            notes={notes}
            activeNoteId={activeNote?.id ?? null}
            isLoadingList={isLoadingList}
            isLoadingMore={isLoadingMore}
            listError={listError}
            hasMore={hasMore}
            searchInput={searchInput}
            selectedTag={selectedTag}
            pinnedOnly={pinnedOnly}
            availableTags={availableTags}
            isCreating={isCreating}
            onSearchChange={setSearchInput}
            onSelectTag={setSelectedTag}
            onTogglePinnedOnly={() => setPinnedOnly((prev) => !prev)}
            onClearFilters={clearFilters}
            onRefresh={refreshList}
            onLoadMore={loadMoreNotes}
            onSelectNote={(noteId) => void handleSelectNote(noteId)}
            onCreateNote={() => void handleCreateNote()}
          />
        </div>

        <NoteEditor
          note={activeNote}
          draft={autosave.draft}
          isLoadingNote={isLoadingNote}
          detailError={detailError}
          saveStatus={autosave.saveStatus}
          saveError={autosave.saveError}
          lastSavedAt={autosave.lastSavedAt}
          isIndexing={
            activeNote ? indexing.indexingNoteIds.includes(activeNote.id) : false
          }
          indexNotice={
            activeNote ? (indexing.indexNoticeByNoteId[activeNote.id] ?? null) : null
          }
          isCreating={isCreating}
          onRetryLoadNote={reloadActiveNote}
          onCreateNote={() => void handleCreateNote()}
          onChangeTitle={(title) =>
            autosave.updateDraftFields((current) => ({ ...current, title }))
          }
          onChangeContent={(content) =>
            autosave.updateDraftFields((current) => ({ ...current, content }))
          }
          onChangeTags={(tags) =>
            autosave.updateDraftFields(
              (current) => ({ ...current, tags: [...tags] }),
              { immediate: true },
            )
          }
          onTogglePin={() =>
            autosave.updateDraftFields(
              (current) => ({ ...current, isPinned: !current.isPinned }),
              { immediate: true },
            )
          }
          onSaveNow={() => void autosave.flushSave()}
          onRetrySave={() => void autosave.retrySave()}
          onReloadConflict={() => void autosave.reloadLatestVersion()}
          onOverwriteConflict={() => void autosave.overwriteWithLocalEdits()}
          onRequestDelete={(targetNote) => {
            setDeleteError(null);
            setPendingDeleteNote(targetNote);
          }}
          onTriggerIndexing={(opts) => {
            if (activeNote) {
              void indexing.triggerIndexing(activeNote.id, {
                expectedContentVersion: activeNote.contentVersion,
                force: opts?.force,
              });
            }
          }}
        />
      </div>

      {pendingDeleteNote ? (
        <DeleteNoteDialog
          noteTitle={pendingDeleteNote.title}
          isDeleting={isDeleting}
          errorMessage={deleteError}
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => {
            if (!isDeleting) {
              setPendingDeleteNote(null);
              setDeleteError(null);
            }
          }}
        />
      ) : null}
    </div>
  );
}
