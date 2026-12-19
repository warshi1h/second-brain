"use client";

import { extractNoteErrorCode, formatNoteApiError } from "@/lib/notes/ui";
import type { NoteErrorCode, NoteRecord } from "@/types/notes";

export type EmbedNoteClientResult =
  | {
      readonly ok: true;
      readonly note: NoteRecord;
      readonly totalChunks: number;
    }
  | {
      readonly ok: false;
      readonly aborted?: boolean;
      readonly status: number;
      readonly code: NoteErrorCode;
      readonly error: string;
    };

const activeControllers = new Map<string, AbortController>();

export function cancelNoteIndexingRequest(noteId: string): void {
  const existing = activeControllers.get(noteId);
  if (existing) {
    existing.abort();
    activeControllers.delete(noteId);
  }
}

export async function embedNoteRequest(
  noteId: string,
  options?: {
    readonly expectedContentVersion?: number;
    readonly force?: boolean;
  },
): Promise<EmbedNoteClientResult> {
  // Cancel any stale in-flight indexing HTTP request from this tab for the same note.
  cancelNoteIndexingRequest(noteId);
  const controller = new AbortController();
  activeControllers.set(noteId, controller);

  try {
    const response = await fetch(
      `/api/notes/${encodeURIComponent(noteId)}/embed`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(options?.expectedContentVersion !== undefined
            ? { expectedContentVersion: options.expectedContentVersion }
            : {}),
          ...(options?.force ? { force: true } : {}),
        }),
        cache: "no-store",
        signal: controller.signal,
      },
    );

    const payload = (await response.json().catch(() => null)) as
      | {
          readonly note?: NoteRecord;
          readonly embedding?: { readonly totalChunks?: number };
          readonly error?: string;
          readonly code?: NoteErrorCode;
        }
      | null;

    if (controller.signal.aborted) {
      return {
        ok: false,
        aborted: true,
        status: 499,
        code: "NOTE_FAILED",
        error: "Note indexing request cancelled.",
      };
    }

    if (!response.ok || !payload?.note) {
      const code =
        extractNoteErrorCode(payload) ??
        (response.status === 401
          ? "UNAUTHORIZED"
          : response.status === 409
            ? "VERSION_CONFLICT"
            : "NOTE_FAILED");
      return {
        ok: false,
        status: response.status,
        code,
        error: formatNoteApiError(
          response.status,
          payload,
          "Unable to index note right now.",
        ),
      };
    }

    return {
      ok: true,
      note: payload.note,
      totalChunks: payload.embedding?.totalChunks ?? payload.note.chunkCount ?? 0,
    };
  } catch (caught) {
    if (
      controller.signal.aborted ||
      (caught instanceof DOMException && caught.name === "AbortError")
    ) {
      return {
        ok: false,
        aborted: true,
        status: 499,
        code: "NOTE_FAILED",
        error: "Note indexing request cancelled.",
      };
    }

    return {
      ok: false,
      status: 500,
      code: "NOTE_FAILED",
      error:
        caught instanceof Error
          ? caught.message
          : "Unable to index note right now.",
    };
  } finally {
    if (activeControllers.get(noteId) === controller) {
      activeControllers.delete(noteId);
    }
  }
}
