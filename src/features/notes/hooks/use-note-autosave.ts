"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getNoteRequest, updateNoteRequest } from "@/features/notes/lib/notes-client";
import {
  buildNotePatchPayload,
  draftFromNoteRecord,
  hasNoteContentChanges,
  hasUnsavedNoteChanges,
  NOTE_AUTOSAVE_DEBOUNCE_MS,
  type NoteDraftState,
  type NoteSaveStatus,
} from "@/lib/notes/ui";
import type { NoteRecord } from "@/types/notes";

interface UseNoteAutosaveOptions {
  readonly note: NoteRecord | null;
  readonly onNoteSaved: (
    updated: NoteRecord,
    meta: { readonly contentChanged: boolean },
  ) => void;
  readonly onAuthExpired: () => void;
}

export function useNoteAutosave({
  note,
  onNoteSaved,
  onAuthExpired,
}: UseNoteAutosaveOptions) {
  const [draft, setDraft] = useState<NoteDraftState | null>(() =>
    note ? draftFromNoteRecord(note) : null,
  );
  const [saveStatus, setSaveStatus] = useState<NoteSaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    note?.updatedAt ?? null,
  );

  const serverNoteRef = useRef<NoteRecord | null>(note);
  const draftRef = useRef<NoteDraftState | null>(draft);
  const activeNoteIdRef = useRef<string | null>(note?.id ?? null);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSavePromiseRef = useRef<Promise<boolean> | null>(null);
  const activeSaveAbortRef = useRef<AbortController | null>(null);
  const queuedResaveRef = useRef(false);
  const hasConflictRef = useRef(false);
  const saveSeqRef = useRef(0);

  const clearDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  // Synchronize draft when the selected note ID changes, while preserving in-progress
  // local edits when only background indexing status changes on the same note.
  useEffect(() => {
    const previousNoteId = activeNoteIdRef.current;
    const nextNoteId = note?.id ?? null;

    if (previousNoteId !== nextNoteId) {
      clearDebounceTimer();
      activeSaveAbortRef.current?.abort();
      activeSaveAbortRef.current = null;
      queuedResaveRef.current = false;
      hasConflictRef.current = false;
      saveSeqRef.current += 1;
      activeNoteIdRef.current = nextNoteId;
      serverNoteRef.current = note;

      const nextDraft = note ? draftFromNoteRecord(note) : null;
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      setSaveStatus("idle");
      setSaveError(null);
      setLastSavedAt(note?.updatedAt ?? null);
      return;
    }

    if (note) {
      const currentServer = serverNoteRef.current;
      if (
        !currentServer ||
        note.contentVersion > currentServer.contentVersion ||
        note.embeddingStatus !== currentServer.embeddingStatus ||
        note.indexingState !== currentServer.indexingState ||
        note.chunkCount !== currentServer.chunkCount ||
        note.embeddingError !== currentServer.embeddingError ||
        note.embeddedAt !== currentServer.embeddedAt
      ) {
        serverNoteRef.current = note;
        setLastSavedAt(note.updatedAt);
      }
    } else {
      serverNoteRef.current = null;
    }
  }, [note, clearDebounceTimer]);

  useEffect(() => {
    return () => {
      clearDebounceTimer();
      activeSaveAbortRef.current?.abort();
      saveSeqRef.current += 1;
    };
  }, [clearDebounceTimer]);

  const executeSave = useCallback(
    async (options?: {
      readonly includeExpectedVersion?: boolean;
    }): Promise<boolean> => {
      const targetNote = serverNoteRef.current;
      const currentDraft = draftRef.current;

      if (!targetNote || !currentDraft) {
        return true;
      }

      if (hasConflictRef.current && options?.includeExpectedVersion !== false) {
        return false;
      }

      while (activeSavePromiseRef.current) {
        queuedResaveRef.current = true;
        const settled = await activeSavePromiseRef.current;
        if (!settled) {
          return false;
        }
        if (hasConflictRef.current && options?.includeExpectedVersion !== false) {
          return false;
        }
      }

      const freshTarget = serverNoteRef.current;
      const freshDraft = draftRef.current;
      if (!freshTarget || !freshDraft) {
        return true;
      }

      const patchResult = buildNotePatchPayload(freshDraft, freshTarget, {
        includeExpectedVersion: options?.includeExpectedVersion,
      });

      if (!patchResult.ok) {
        setSaveStatus("error");
        setSaveError(patchResult.error);
        return false;
      }

      if (patchResult.payload === null) {
        setSaveStatus((prev) => (prev === "dirty" ? "saved" : prev));
        setSaveError(null);
        return true;
      }

      const controller = new AbortController();
      activeSaveAbortRef.current = controller;
      const seq = ++saveSeqRef.current;
      const noteIdSnapshot = freshTarget.id;

      setSaveStatus("saving");
      setSaveError(null);

      const runPromise = (async (): Promise<boolean> => {
        let shouldResave = false;
        let success = false;

        try {
          let activePayload = patchResult.payload!;
          let workingServerNote = freshTarget;
          let forceNoVersion = options?.includeExpectedVersion === false;

          while (true) {
            const contentWasEdited = hasNoteContentChanges(
              draftRef.current ?? freshDraft,
              workingServerNote,
            );

            const res = await updateNoteRequest(
              noteIdSnapshot,
              activePayload,
              controller.signal,
            );

            if (
              controller.signal.aborted ||
              seq !== saveSeqRef.current ||
              activeNoteIdRef.current !== noteIdSnapshot
            ) {
              return false;
            }

            if (!res.ok) {
              if (res.status === 401) {
                onAuthExpired();
              }
              if (res.code === "VERSION_CONFLICT") {
                hasConflictRef.current = true;
                queuedResaveRef.current = false;
                setSaveStatus("conflict");
                setSaveError(res.error);
                return false;
              }
              setSaveStatus("error");
              setSaveError(res.error);
              return false;
            }

            workingServerNote = res.data;
            serverNoteRef.current = res.data;
            hasConflictRef.current = false;
            setLastSavedAt(res.data.updatedAt);

            onNoteSaved(res.data, { contentChanged: contentWasEdited });

            const latestDraft = draftRef.current;
            if (!latestDraft) {
              success = true;
              break;
            }

            const followUp = buildNotePatchPayload(latestDraft, workingServerNote, {
              includeExpectedVersion: !forceNoVersion,
            });
            forceNoVersion = false;

            if (!followUp.ok) {
              setSaveStatus("error");
              setSaveError(followUp.error);
              return false;
            }

            if (followUp.payload !== null || queuedResaveRef.current) {
              queuedResaveRef.current = false;
              if (followUp.payload !== null) {
                activePayload = followUp.payload;
                shouldResave = true;
                continue;
              }
            }

            success = true;
            shouldResave = false;
            break;
          }

          if (success && !shouldResave) {
            setSaveStatus("saved");
            setSaveError(null);
          }
          return success;
        } catch (caught) {
          if (
            controller.signal.aborted ||
            (caught instanceof DOMException && caught.name === "AbortError")
          ) {
            return false;
          }
          setSaveStatus("error");
          setSaveError(
            caught instanceof Error
              ? caught.message
              : "Unable to save changes right now.",
          );
          return false;
        } finally {
          if (activeSaveAbortRef.current === controller) {
            activeSaveAbortRef.current = null;
            activeSavePromiseRef.current = null;
          }
        }
      })();

      activeSavePromiseRef.current = runPromise;
      return runPromise;
    },
    [onAuthExpired, onNoteSaved],
  );

  const scheduleSave = useCallback(
    (delayMs: number) => {
      if (hasConflictRef.current) {
        return;
      }

      clearDebounceTimer();
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void executeSave();
      }, delayMs);
    },
    [clearDebounceTimer, executeSave],
  );

  const updateDraftFields = useCallback(
    (
      updater: (current: NoteDraftState) => NoteDraftState,
      options?: { readonly immediate?: boolean },
    ) => {
      const current = draftRef.current;
      const serverNote = serverNoteRef.current;
      if (!current || !serverNote) {
        return;
      }

      const next = updater(current);
      draftRef.current = next;
      setDraft(next);

      if (hasConflictRef.current) {
        return;
      }

      if (!hasUnsavedNoteChanges(next, serverNote)) {
        clearDebounceTimer();
        setSaveStatus((prev) => (prev === "dirty" ? "saved" : prev));
        setSaveError(null);
        return;
      }

      setSaveStatus("dirty");
      setSaveError(null);

      if (options?.immediate) {
        clearDebounceTimer();
        void executeSave();
      } else {
        scheduleSave(NOTE_AUTOSAVE_DEBOUNCE_MS);
      }
    },
    [clearDebounceTimer, executeSave, scheduleSave],
  );

  const flushSave = useCallback(async (): Promise<boolean> => {
    clearDebounceTimer();
    if (hasConflictRef.current) {
      return false;
    }
    return executeSave({ includeExpectedVersion: true });
  }, [clearDebounceTimer, executeSave]);

  const retrySave = useCallback(async (): Promise<boolean> => {
    clearDebounceTimer();
    return executeSave({ includeExpectedVersion: true });
  }, [clearDebounceTimer, executeSave]);

  const reloadLatestVersion = useCallback(async (): Promise<boolean> => {
    const targetId = activeNoteIdRef.current;
    if (!targetId) {
      return false;
    }

    clearDebounceTimer();
    activeSaveAbortRef.current?.abort();
    activeSaveAbortRef.current = null;
    queuedResaveRef.current = false;
    saveSeqRef.current += 1;

    setSaveStatus("saving");
    setSaveError(null);

    const res = await getNoteRequest(targetId);
    if (activeNoteIdRef.current !== targetId) {
      return false;
    }

    if (!res.ok) {
      if (res.status === 401) {
        onAuthExpired();
      }
      setSaveStatus("error");
      setSaveError(res.error);
      return false;
    }

    hasConflictRef.current = false;
    serverNoteRef.current = res.data;
    const freshDraft = draftFromNoteRecord(res.data);
    draftRef.current = freshDraft;
    setDraft(freshDraft);
    setSaveStatus("saved");
    setSaveError(null);
    setLastSavedAt(res.data.updatedAt);
    onNoteSaved(res.data, { contentChanged: false });
    return true;
  }, [clearDebounceTimer, onAuthExpired, onNoteSaved]);

  const overwriteWithLocalEdits = useCallback(async (): Promise<boolean> => {
    clearDebounceTimer();
    hasConflictRef.current = false;
    return executeSave({ includeExpectedVersion: false });
  }, [clearDebounceTimer, executeSave]);

  const cancelPendingSave = useCallback(async (): Promise<void> => {
    clearDebounceTimer();
    queuedResaveRef.current = false;
    saveSeqRef.current += 1;

    const controller = activeSaveAbortRef.current;
    const inflightPromise = activeSavePromiseRef.current;
    if (controller) {
      controller.abort();
      activeSaveAbortRef.current = null;
    }

    if (inflightPromise) {
      try {
        await inflightPromise;
      } catch {
        // Ignore aborted save rejection during cancellation.
      } finally {
        if (activeSavePromiseRef.current === inflightPromise) {
          activeSavePromiseRef.current = null;
        }
      }
    }

    const currentDraft = draftRef.current;
    const currentServer = serverNoteRef.current;
    if (currentDraft && currentServer && !hasConflictRef.current) {
      setSaveStatus(
        hasUnsavedNoteChanges(currentDraft, currentServer) ? "dirty" : "saved",
      );
    }
  }, [clearDebounceTimer]);

  const hasPendingChanges = Boolean(
    draft &&
      note &&
      (hasUnsavedNoteChanges(draft, note) ||
        saveStatus === "saving" ||
        saveStatus === "dirty" ||
        saveStatus === "conflict"),
  );

  // Warn before closing/reloading browser tab while edits are unsaved or conflicting.
  useEffect(() => {
    if (!hasPendingChanges) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasPendingChanges]);

  return {
    draft,
    saveStatus,
    saveError,
    lastSavedAt,
    hasPendingChanges,
    updateDraftFields,
    flushSave,
    retrySave,
    reloadLatestVersion,
    overwriteWithLocalEdits,
    cancelPendingSave,
  };
}
