"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNoteAutosave } from "@/features/notes/hooks/use-note-autosave";
import {
  createNoteRequest,
  deleteNoteRequest,
  getNoteRequest,
  listNotesRequest,
} from "@/features/notes/lib/notes-client";
import {
  buildCreateDraftPayload,
  collectUniqueNoteTags,
  NOTES_UI_PAGE_SIZE,
  NOTES_UI_SEARCH_DEBOUNCE_MS,
  removeNoteSummary,
  selectNonStaleNoteRecord,
  upsertNoteSummaryFromRecord,
  upsertNoteSummaryIfNotStale,
} from "@/lib/notes/ui";
import type { NoteRecord, NoteSummary } from "@/types/notes";

interface UseNotesWorkspaceOptions {
  readonly initialNotes: readonly NoteSummary[];
  readonly initialLimit: number;
  readonly initialHasMore: boolean;
  readonly initialSelectedNote: NoteRecord | null;
  readonly initialRequestedNoteId: string | null;
  readonly initialError: string | null;
  readonly onNoteEligibleForIndexing?: (note: NoteRecord) => void;
  readonly onCancelNoteIndexing?: (noteId: string) => void;
}

export function useNotesWorkspace({
  initialNotes,
  initialLimit,
  initialHasMore,
  initialSelectedNote,
  initialRequestedNoteId,
  initialError,
  onNoteEligibleForIndexing,
  onCancelNoteIndexing,
}: UseNotesWorkspaceOptions) {
  const [notes, setNotes] = useState<NoteSummary[]>(() => [...initialNotes]);
  const [limit, setLimit] = useState<number>(initialLimit);
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(initialError);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [pinnedOnly, setPinnedOnly] = useState(false);

  const [activeNote, setActiveNote] = useState<NoteRecord | null>(
    initialSelectedNote,
  );
  const [isLoadingNote, setIsLoadingNote] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(() =>
    initialRequestedNoteId && !initialSelectedNote && initialError
      ? initialError
      : null,
  );

  const [isCreating, setIsCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isAuthExpired, setIsAuthExpired] = useState(false);

  const listAbortRef = useRef<AbortController | null>(null);
  const listReqIdRef = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const detailReqIdRef = useRef(0);
  const hasMountedFilterRef = useRef(false);
  const lastRequestedNoteIdRef = useRef<string | null>(
    initialSelectedNote?.id ?? initialRequestedNoteId,
  );

  const syncNoteRoute = useCallback((noteId: string | null) => {
    if (typeof window === "undefined") {
      return;
    }
    const targetUrl = noteId
      ? `/dashboard/notes?note=${encodeURIComponent(noteId)}`
      : "/dashboard/notes";
    const currentSearch = window.location.pathname + window.location.search;
    if (currentSearch !== targetUrl) {
      window.history.replaceState(null, "", targetUrl);
    }
  }, []);

  useEffect(() => {
    return () => {
      listReqIdRef.current += 1;
      detailReqIdRef.current += 1;
      listAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);

  // Debounce search query before querying GET /api/notes
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, NOTES_UI_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchNotesList = useCallback(
    async (params: {
      readonly query: string;
      readonly tag: string | null;
      readonly pinnedOnly: boolean;
      readonly limit: number;
      readonly isLoadMore?: boolean;
    }) => {
      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;
      const reqId = ++listReqIdRef.current;

      if (params.isLoadMore) {
        setIsLoadingMore(true);
      } else {
        setIsLoadingList(true);
      }
      setListError(null);

      try {
        const res = await listNotesRequest(
          {
            query: params.query,
            tag: params.tag,
            pinnedOnly: params.pinnedOnly,
            limit: params.limit,
          },
          controller.signal,
        );

        if (controller.signal.aborted || reqId !== listReqIdRef.current) {
          return;
        }

        if (!res.ok) {
          if (res.status === 401) {
            setIsAuthExpired(true);
          }
          setListError(res.error);
          return;
        }

        setNotes([...res.data.notes]);
        setLimit(res.data.limit);
        setHasMore(res.data.hasMore);
      } catch (caught) {
        if (
          controller.signal.aborted ||
          reqId !== listReqIdRef.current ||
          (caught instanceof DOMException && caught.name === "AbortError")
        ) {
          return;
        }
        setListError(
          caught instanceof Error ? caught.message : "Failed to load notes.",
        );
      } finally {
        if (reqId === listReqIdRef.current) {
          setIsLoadingList(false);
          setIsLoadingMore(false);
        }
        if (listAbortRef.current === controller) {
          listAbortRef.current = null;
        }
      }
    },
    [],
  );

  // Refetch list when filters or search change after initial mount
  useEffect(() => {
    if (!hasMountedFilterRef.current) {
      hasMountedFilterRef.current = true;
      return;
    }

    void fetchNotesList({
      query: debouncedQuery,
      tag: selectedTag,
      pinnedOnly,
      limit: NOTES_UI_PAGE_SIZE,
    });
  }, [debouncedQuery, selectedTag, pinnedOnly, fetchNotesList]);

  const handleNoteSaved = useCallback(
    (updated: NoteRecord, meta: { readonly contentChanged: boolean }) => {
      setNotes((prev) => upsertNoteSummaryFromRecord(prev, updated));
      setActiveNote((current) =>
        current && current.id === updated.id ? updated : current,
      );

      if (meta.contentChanged) {
        onNoteEligibleForIndexing?.(updated);
      }
    },
    [onNoteEligibleForIndexing],
  );

  const handleAuthExpired = useCallback(() => {
    setIsAuthExpired(true);
  }, []);

  const autosave = useNoteAutosave({
    note: activeNote,
    onNoteSaved: handleNoteSaved,
    onAuthExpired: handleAuthExpired,
  });

  const loadNoteById = useCallback(
    async (noteId: string) => {
      lastRequestedNoteIdRef.current = noteId;
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      const reqId = ++detailReqIdRef.current;

      setIsLoadingNote(true);
      setDetailError(null);
      setActionError(null);

      try {
        const res = await getNoteRequest(noteId, controller.signal);
        if (controller.signal.aborted || reqId !== detailReqIdRef.current) {
          return;
        }

        if (!res.ok) {
          if (res.status === 401) {
            setIsAuthExpired(true);
          }
          setDetailError(res.error);
          setActiveNote(null);
          return;
        }

        setActiveNote(res.data);
        setNotes((prev) => upsertNoteSummaryFromRecord(prev, res.data));
        syncNoteRoute(res.data.id);
      } catch (caught) {
        if (
          controller.signal.aborted ||
          reqId !== detailReqIdRef.current ||
          (caught instanceof DOMException && caught.name === "AbortError")
        ) {
          return;
        }
        setDetailError(
          caught instanceof Error ? caught.message : "Failed to load note.",
        );
      } finally {
        if (reqId === detailReqIdRef.current) {
          setIsLoadingNote(false);
        }
        if (detailAbortRef.current === controller) {
          detailAbortRef.current = null;
        }
      }
    },
    [syncNoteRoute],
  );

  const selectNote = useCallback(
    async (noteId: string): Promise<boolean> => {
      if (activeNote?.id === noteId && !detailError) {
        return true;
      }

      if (activeNote) {
        const flushed = await autosave.flushSave();
        if (!flushed) {
          setActionError(
            "Resolve or retry unsaved edits on the current note before switching.",
          );
          return false;
        }
      }

      await loadNoteById(noteId);
      return true;
    },
    [activeNote, autosave, detailError, loadNoteById],
  );

  const createNewNote = useCallback(async (): Promise<boolean> => {
    if (isCreating) {
      return false;
    }

    if (activeNote) {
      const flushed = await autosave.flushSave();
      if (!flushed) {
        setActionError(
          "Resolve or retry unsaved edits before creating a new note.",
        );
        return false;
      }
    }

    setIsCreating(true);
    setActionError(null);
    setDetailError(null);

    const res = await createNoteRequest(buildCreateDraftPayload());
    setIsCreating(false);

    if (!res.ok) {
      if (res.status === 401) {
        setIsAuthExpired(true);
      }
      setActionError(res.error);
      return false;
    }

    setActiveNote(res.data);
    setNotes((prev) => upsertNoteSummaryFromRecord(prev, res.data));
    syncNoteRoute(res.data.id);
    return true;
  }, [activeNote, autosave, isCreating, syncNoteRoute]);

  const deleteNote = useCallback(
    async (
      noteId: string,
    ): Promise<
      { readonly ok: true } | { readonly ok: false; readonly error: string }
    > => {
      onCancelNoteIndexing?.(noteId);
      if (activeNote?.id === noteId) {
        await autosave.cancelPendingSave();
      }
      const res = await deleteNoteRequest(noteId);
      if (!res.ok) {
        if (res.status === 401) {
          setIsAuthExpired(true);
        }
        return { ok: false, error: res.error };
      }

      setNotes((prev) => removeNoteSummary(prev, noteId));
      if (activeNote?.id === noteId) {
        setActiveNote(null);
        setDetailError(null);
        syncNoteRoute(null);
      }
      return { ok: true };
    },
    [activeNote?.id, autosave, onCancelNoteIndexing, syncNoteRoute],
  );

  const refreshList = useCallback(() => {
    void fetchNotesList({
      query: debouncedQuery,
      tag: selectedTag,
      pinnedOnly,
      limit,
    });
  }, [debouncedQuery, fetchNotesList, limit, pinnedOnly, selectedTag]);

  const loadMoreNotes = useCallback(() => {
    if (!hasMore || isLoadingMore) {
      return;
    }
    const nextLimit = Math.min(100, limit + NOTES_UI_PAGE_SIZE);
    void fetchNotesList({
      query: debouncedQuery,
      tag: selectedTag,
      pinnedOnly,
      limit: nextLimit,
      isLoadMore: true,
    });
  }, [
    debouncedQuery,
    fetchNotesList,
    hasMore,
    isLoadingMore,
    limit,
    pinnedOnly,
    selectedTag,
  ]);

  const clearFilters = useCallback(() => {
    setSearchInput("");
    setDebouncedQuery("");
    setSelectedTag(null);
    setPinnedOnly(false);
  }, []);

  const applyExternalNoteUpdate = useCallback((updated: NoteRecord) => {
    setNotes((prev) => upsertNoteSummaryIfNotStale(prev, updated));
    setActiveNote((current) => selectNonStaleNoteRecord(current, updated));
  }, []);

  const availableTags = useMemo(() => {
    const combined = collectUniqueNoteTags(notes);
    if (selectedTag && !combined.includes(selectedTag)) {
      return [selectedTag, ...combined].sort((a, b) => a.localeCompare(b));
    }
    return combined;
  }, [notes, selectedTag]);

  const markAuthExpired = useCallback(() => {
    setIsAuthExpired(true);
  }, []);

  return {
    notes,
    limit,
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
    markAuthExpired,
    autosave,
    selectNote,
    createNewNote,
    deleteNote,
    refreshList,
    loadMoreNotes,
    clearFilters,
    reloadActiveNote: () => {
      const targetId = activeNote?.id ?? lastRequestedNoteIdRef.current;
      if (targetId) {
        void loadNoteById(targetId);
      }
    },
    applyExternalNoteUpdate,
  };
}
