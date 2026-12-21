"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelNoteIndexingRequest,
  embedNoteRequest,
} from "@/features/notes/lib/embed-client";
import { NOTE_INDEX_DEBOUNCE_MS } from "@/lib/notes/ui";
import type { NoteRecord } from "@/types/notes";

interface UseNoteIndexingOptions {
  readonly onNoteIndexed: (note: NoteRecord) => void;
  readonly onAuthExpired: () => void;
}

export function useNoteIndexing({
  onNoteIndexed,
  onAuthExpired,
}: UseNoteIndexingOptions) {
  const [indexingNoteIds, setIndexingNoteIds] = useState<readonly string[]>(
    [],
  );
  const [indexNoticeByNoteId, setIndexNoticeByNoteId] = useState<
    Readonly<Record<string, string>>
  >({});

  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const reqSeqByNoteRef = useRef<Map<string, number>>(new Map());
  const inFlightVersionRef = useRef<Map<string, number>>(new Map());

  const clearNoteTimer = useCallback((noteId: string) => {
    const existing = timersRef.current.get(noteId);
    if (existing !== undefined) {
      clearTimeout(existing);
      timersRef.current.delete(noteId);
    }
  }, []);

  const cancelIndexing = useCallback(
    (noteId: string) => {
      clearNoteTimer(noteId);
      const nextSeq = (reqSeqByNoteRef.current.get(noteId) ?? 0) + 1;
      reqSeqByNoteRef.current.set(noteId, nextSeq);
      inFlightVersionRef.current.delete(noteId);
      cancelNoteIndexingRequest(noteId);
      setIndexingNoteIds((prev) => prev.filter((id) => id !== noteId));
    },
    [clearNoteTimer],
  );

  useEffect(() => {
    const timers = timersRef.current;
    const seqs = reqSeqByNoteRef.current;
    return () => {
      for (const [noteId, timer] of timers.entries()) {
        clearTimeout(timer);
        cancelNoteIndexingRequest(noteId);
        seqs.set(noteId, (seqs.get(noteId) ?? 0) + 1);
      }
      timers.clear();
    };
  }, []);

  const triggerIndexing = useCallback(
    async (
      noteId: string,
      options?: {
        readonly expectedContentVersion?: number;
        readonly force?: boolean;
      },
    ): Promise<void> => {
      clearNoteTimer(noteId);

      // Deduplicate identical in-flight non-forced requests for the same version.
      if (
        !options?.force &&
        options?.expectedContentVersion !== undefined &&
        inFlightVersionRef.current.get(noteId) === options.expectedContentVersion
      ) {
        return;
      }

      const seq = (reqSeqByNoteRef.current.get(noteId) ?? 0) + 1;
      reqSeqByNoteRef.current.set(noteId, seq);
      if (options?.expectedContentVersion !== undefined) {
        inFlightVersionRef.current.set(noteId, options.expectedContentVersion);
      } else {
        inFlightVersionRef.current.delete(noteId);
      }

      setIndexingNoteIds((prev) =>
        prev.includes(noteId) ? prev : [...prev, noteId],
      );
      setIndexNoticeByNoteId((prev) => {
        if (!(noteId in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[noteId];
        return next;
      });

      const res = await embedNoteRequest(noteId, options);
      if (seq !== reqSeqByNoteRef.current.get(noteId)) {
        return;
      }

      inFlightVersionRef.current.delete(noteId);
      setIndexingNoteIds((prev) => prev.filter((id) => id !== noteId));

      if (res.ok) {
        onNoteIndexed(res.note);
        return;
      }

      if (res.aborted) {
        return;
      }

      if (res.status === 401) {
        onAuthExpired();
      }

      if (res.code === "VERSION_CONFLICT" || res.code === "EMPTY_NOTE") {
        // Newer saves will schedule fresh indexing or mark the note as an empty draft.
        return;
      }

      setIndexNoticeByNoteId((prev) => ({
        ...prev,
        [noteId]: res.error,
      }));
    },
    [clearNoteTimer, onAuthExpired, onNoteIndexed],
  );

  const scheduleNoteIndexing = useCallback(
    (note: NoteRecord) => {
      if (note.indexingState === "empty" || note.content.trim().length === 0) {
        cancelIndexing(note.id);
        return;
      }

      const inFlightVersion = inFlightVersionRef.current.get(note.id);
      if (
        inFlightVersion !== undefined &&
        inFlightVersion < note.contentVersion
      ) {
        cancelIndexing(note.id);
      }

      if (note.embeddingStatus === "ready") {
        return;
      }

      clearNoteTimer(note.id);
      const timer = setTimeout(() => {
        timersRef.current.delete(note.id);
        void triggerIndexing(note.id, {
          expectedContentVersion: note.contentVersion,
        });
      }, NOTE_INDEX_DEBOUNCE_MS);
      timersRef.current.set(note.id, timer);
    },
    [cancelIndexing, clearNoteTimer, triggerIndexing],
  );

  return {
    indexingNoteIds,
    indexNoticeByNoteId,
    scheduleNoteIndexing,
    triggerIndexing,
    cancelIndexing,
  };
}
