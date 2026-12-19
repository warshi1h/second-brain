"use client";

import {
  buildNotesApiQueryString,
  extractNoteErrorCode,
  formatNoteApiError,
} from "@/lib/notes/ui";
import type {
  CreateNoteInput,
  NoteErrorCode,
  NoteRecord,
  NoteSummary,
  UpdateNoteInput,
} from "@/types/notes";

export type NoteClientResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: NoteErrorCode;
      readonly error: string;
    };

export interface NoteListPayload {
  readonly notes: readonly NoteSummary[];
  readonly limit: number;
  readonly hasMore: boolean;
}

async function parseJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function buildErrorResult(
  status: number,
  payload: unknown,
  fallbackMessage: string,
): NoteClientResult<never> {
  return {
    ok: false,
    status,
    code:
      extractNoteErrorCode(payload) ??
      (status === 401
        ? "UNAUTHORIZED"
        : status === 404
          ? "NOT_FOUND"
          : status === 409
            ? "VERSION_CONFLICT"
            : status === 413
              ? "PAYLOAD_TOO_LARGE"
              : status === 400
                ? "INVALID_REQUEST"
                : "NOTE_FAILED"),
    error: formatNoteApiError(status, payload, fallbackMessage),
  };
}

export async function listNotesRequest(
  params: {
    readonly query?: string;
    readonly tag?: string | null;
    readonly pinnedOnly?: boolean;
    readonly limit?: number;
  },
  signal?: AbortSignal,
): Promise<NoteClientResult<NoteListPayload>> {
  const qs = buildNotesApiQueryString(params);
  const response = await fetch(`/api/notes${qs}`, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    return buildErrorResult(
      response.status,
      payload,
      "Unable to load notes right now.",
    );
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    !("notes" in payload) ||
    !Array.isArray(payload.notes)
  ) {
    return {
      ok: false,
      status: 500,
      code: "NOTE_FAILED",
      error: "Received an unexpected response while loading notes.",
    };
  }

  const typed = payload as NoteListPayload;
  return { ok: true, data: typed };
}

export async function getNoteRequest(
  noteId: string,
  signal?: AbortSignal,
): Promise<NoteClientResult<NoteRecord>> {
  const response = await fetch(`/api/notes/${encodeURIComponent(noteId)}`, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    return buildErrorResult(
      response.status,
      payload,
      "Unable to load this note.",
    );
  }

  if (!payload || typeof payload !== "object" || !("note" in payload)) {
    return {
      ok: false,
      status: 500,
      code: "NOTE_FAILED",
      error: "Received an unexpected response while loading this note.",
    };
  }

  return { ok: true, data: (payload as { readonly note: NoteRecord }).note };
}

export async function createNoteRequest(
  input: CreateNoteInput = {},
): Promise<NoteClientResult<NoteRecord>> {
  const response = await fetch("/api/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    cache: "no-store",
  });

  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    return buildErrorResult(
      response.status,
      payload,
      "Unable to create a new note right now.",
    );
  }

  if (!payload || typeof payload !== "object" || !("note" in payload)) {
    return {
      ok: false,
      status: 500,
      code: "NOTE_FAILED",
      error: "Received an unexpected response while creating note.",
    };
  }

  return { ok: true, data: (payload as { readonly note: NoteRecord }).note };
}

export async function updateNoteRequest(
  noteId: string,
  input: UpdateNoteInput,
  signal?: AbortSignal,
): Promise<NoteClientResult<NoteRecord>> {
  const response = await fetch(`/api/notes/${encodeURIComponent(noteId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    cache: "no-store",
    signal,
  });

  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    return buildErrorResult(
      response.status,
      payload,
      "Unable to save note changes right now.",
    );
  }

  if (!payload || typeof payload !== "object" || !("note" in payload)) {
    return {
      ok: false,
      status: 500,
      code: "NOTE_FAILED",
      error: "Received an unexpected response while saving note changes.",
    };
  }

  return { ok: true, data: (payload as { readonly note: NoteRecord }).note };
}

export async function deleteNoteRequest(
  noteId: string,
): Promise<NoteClientResult<{ readonly deletedId: string }>> {
  const response = await fetch(`/api/notes/${encodeURIComponent(noteId)}`, {
    method: "DELETE",
    cache: "no-store",
  });

  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    return buildErrorResult(
      response.status,
      payload,
      "Unable to delete this note right now.",
    );
  }

  return {
    ok: true,
    data: { deletedId: noteId },
  };
}
