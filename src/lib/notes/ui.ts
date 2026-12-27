import type {
  CreateNoteInput,
  NoteErrorCode,
  NoteIndexingState,
  NoteRecord,
  NoteSummary,
  UpdateNoteInput,
} from "../../types/notes";
import { NOTE_EXCERPT_MAX_CHARS, NOTES_DEFAULT_LIST_LIMIT } from "./constants";
import { buildNoteExcerpt } from "./rpc";
import { validateNoteTitle } from "./validation";

export const NOTE_AUTOSAVE_DEBOUNCE_MS = 800 as const;
export const NOTE_INDEX_DEBOUNCE_MS = 1_400 as const;
export const NOTES_UI_SEARCH_DEBOUNCE_MS = 300 as const;
export const NOTES_UI_PAGE_SIZE = 25 as const;

export type NoteSaveStatus =
  | "idle"
  | "dirty"
  | "saving"
  | "saved"
  | "conflict"
  | "error";

export type NoteEditorMode = "write" | "split" | "preview";

export interface NoteDraftState {
  readonly title: string;
  readonly content: string;
  readonly tags: readonly string[];
  readonly isPinned: boolean;
}

export interface NoteIndexingPresentation {
  readonly label: string;
  readonly toneClass: string;
  readonly description: string;
  readonly canRetry: boolean;
  readonly canReindex: boolean;
}

export function draftFromNoteRecord(record: NoteRecord): NoteDraftState {
  return {
    title: record.title,
    content: record.content,
    tags: [...record.tags],
    isPinned: record.isPinned,
  };
}

export function toNoteSummaryFromRecord(record: NoteRecord): NoteSummary {
  return {
    id: record.id,
    userId: record.userId,
    documentId: record.documentId,
    title: record.title,
    excerpt: buildNoteExcerpt(record.content, NOTE_EXCERPT_MAX_CHARS),
    contentLength: record.content.length,
    tags: [...record.tags],
    isPinned: record.isPinned,
    contentVersion: record.contentVersion,
    contentHash: record.contentHash,
    embeddingStatus: record.embeddingStatus,
    indexingState: record.indexingState,
    embeddingError: record.embeddingError,
    chunkCount: record.chunkCount,
    embeddedAt: record.embeddedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * Mirrors backend list ordering: `is_pinned DESC, updated_at DESC, id DESC`.
 */
export function sortNotesByPinnedAndUpdated(
  notes: readonly NoteSummary[],
): NoteSummary[] {
  return [...notes].sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }
    const updatedDiff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    if (Number.isFinite(updatedDiff) && updatedDiff !== 0) {
      return updatedDiff;
    }
    return b.id.localeCompare(a.id);
  });
}

export function upsertNoteSummaryFromRecord(
  notes: readonly NoteSummary[],
  record: NoteRecord,
): NoteSummary[] {
  const summary = toNoteSummaryFromRecord(record);
  const filtered = notes.filter((item) => item.id !== record.id);
  return sortNotesByPinnedAndUpdated([summary, ...filtered]);
}

export function removeNoteSummary(
  notes: readonly NoteSummary[],
  noteId: string,
): NoteSummary[] {
  return notes.filter((item) => item.id !== noteId);
}

export function collectUniqueNoteTags(notes: readonly NoteSummary[]): string[] {
  const tags = new Set<string>();
  for (const note of notes) {
    for (const tag of note.tags) {
      if (tag.trim().length > 0) {
        tags.add(tag);
      }
    }
  }
  return Array.from(tags).sort((a, b) => a.localeCompare(b));
}

export function buildNotesApiQueryString(params: {
  readonly query?: string;
  readonly tag?: string | null;
  readonly pinnedOnly?: boolean;
  readonly limit?: number;
}): string {
  const search = new URLSearchParams();
  const trimmedQuery = params.query?.trim() ?? "";
  if (trimmedQuery.length > 0) {
    search.set("query", trimmedQuery);
  }

  const trimmedTag = params.tag?.trim().toLowerCase() ?? "";
  if (trimmedTag.length > 0) {
    search.set("tag", trimmedTag);
  }

  if (params.pinnedOnly) {
    search.set("pinned", "true");
  }

  if (
    typeof params.limit === "number" &&
    Number.isInteger(params.limit) &&
    params.limit !== NOTES_DEFAULT_LIST_LIMIT
  ) {
    search.set("limit", String(params.limit));
  }

  const serialized = search.toString();
  return serialized.length > 0 ? `?${serialized}` : "";
}

function areTagListsEqual(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function hasNoteContentChanges(
  draft: NoteDraftState,
  serverNote: NoteRecord,
): boolean {
  return (
    draft.title.trim() !== serverNote.title ||
    draft.content !== serverNote.content
  );
}

export function hasNoteMetadataChanges(
  draft: NoteDraftState,
  serverNote: NoteRecord,
): boolean {
  return (
    draft.isPinned !== serverNote.isPinned ||
    !areTagListsEqual(draft.tags, serverNote.tags)
  );
}

export function hasUnsavedNoteChanges(
  draft: NoteDraftState,
  serverNote: NoteRecord,
): boolean {
  return (
    hasNoteContentChanges(draft, serverNote) ||
    hasNoteMetadataChanges(draft, serverNote)
  );
}

/**
 * Computes a minimal `PATCH /api/notes/[id]` payload preserving exact Markdown
 * content, returning `null` when nothing changed, or `{ error }` if draft title
 * is invalid locally.
 */
export function buildNotePatchPayload(
  draft: NoteDraftState,
  serverNote: NoteRecord,
  options?: { readonly includeExpectedVersion?: boolean },
):
  | { readonly ok: true; readonly payload: UpdateNoteInput | null }
  | { readonly ok: false; readonly error: string } {
  const titleChanged = draft.title.trim() !== serverNote.title;
  const contentChanged = draft.content !== serverNote.content;
  const tagsChanged = !areTagListsEqual(draft.tags, serverNote.tags);
  const pinnedChanged = draft.isPinned !== serverNote.isPinned;

  if (!titleChanged && !contentChanged && !tagsChanged && !pinnedChanged) {
    return { ok: true, payload: null };
  }

  let nextTitle: string | undefined;
  if (titleChanged) {
    const titleValidation = validateNoteTitle(draft.title, {
      allowDefaultOnNullish: false,
    });
    if (!titleValidation.ok) {
      return { ok: false, error: titleValidation.error };
    }
    nextTitle = titleValidation.data;
  }

  const payload: UpdateNoteInput = {
    ...(nextTitle !== undefined ? { title: nextTitle } : {}),
    ...(contentChanged ? { content: draft.content } : {}),
    ...(tagsChanged ? { tags: [...draft.tags] } : {}),
    ...(pinnedChanged ? { isPinned: draft.isPinned } : {}),
    ...(options?.includeExpectedVersion === false
      ? {}
      : { expectedContentVersion: serverNote.contentVersion }),
  };

  return { ok: true, payload };
}

export function buildCreateDraftPayload(
  overrides?: CreateNoteInput,
): CreateNoteInput {
  return {
    title: overrides?.title ?? "Untitled Note",
    content: overrides?.content ?? "",
    tags: overrides?.tags ?? [],
    isPinned: overrides?.isPinned ?? false,
  };
}

export function getNoteIndexingPresentation(
  indexingState: NoteIndexingState,
  embeddingError?: string | null,
  chunkCount?: number | null,
): NoteIndexingPresentation {
  switch (indexingState) {
    case "empty":
      return {
        label: "Empty draft",
        toneClass:
          "border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]",
        description: "Add text to index this note for semantic search and AI chat.",
        canRetry: false,
        canReindex: false,
      };
    case "processing":
      return {
        label: "Indexing...",
        toneClass:
          "border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] text-[var(--accent-cobalt-ink)]",
        description: "Generating 768-dimensional embeddings for this note.",
        canRetry: false,
        canReindex: false,
      };
    case "ready":
      return {
        label:
          typeof chunkCount === "number" && chunkCount > 0
            ? `Indexed (${chunkCount} ${chunkCount === 1 ? "chunk" : "chunks"})`
            : "Indexed",
        toneClass:
          "border-[var(--accent-citrus-border)] bg-[var(--accent-citrus)] text-[#17243A]",
        description: "Searchable across semantic search and AI Assistant.",
        canRetry: false,
        canReindex: true,
      };
    case "failed":
      return {
        label: "Index failed",
        toneClass:
          "border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)]",
        description:
          embeddingError?.trim() ||
          "Embedding generation failed. Retry indexing when ready.",
        canRetry: true,
        canReindex: true,
      };
    case "pending":
    default:
      return {
        label: "Pending index",
        toneClass:
          "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
        description: "Waiting to generate vector embeddings for this note.",
        canRetry: true,
        canReindex: true,
      };
  }
}

export function extractNoteErrorCode(payload: unknown): NoteErrorCode | null {
  if (
    payload &&
    typeof payload === "object" &&
    "code" in payload &&
    typeof payload.code === "string"
  ) {
    return payload.code as NoteErrorCode;
  }
  return null;
}

export function formatNoteApiError(
  status: number,
  payload: unknown,
  fallbackMessage: string,
): string {
  if (status === 401) {
    return "Your session has expired. Please sign in again to continue.";
  }

  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof payload.error === "string" &&
    payload.error.trim().length > 0
  ) {
    return payload.error.trim();
  }

  return fallbackMessage;
}

/**
 * Prevents asynchronous callbacks (e.g. background indexing completion) from
 * replacing a newer saved note version with an older response.
 */
export function selectNonStaleNoteRecord(
  current: NoteRecord | null,
  incoming: NoteRecord,
): NoteRecord | null {
  if (!current || current.id !== incoming.id) {
    return current;
  }

  if (incoming.contentVersion < current.contentVersion) {
    return current;
  }

  return incoming;
}

export function upsertNoteSummaryIfNotStale(
  notes: readonly NoteSummary[],
  incoming: NoteRecord,
): NoteSummary[] {
  const existing = notes.find((item) => item.id === incoming.id);
  if (existing && incoming.contentVersion < existing.contentVersion) {
    return [...notes];
  }
  return upsertNoteSummaryFromRecord(notes, incoming);
}
