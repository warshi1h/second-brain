import {
  EMBEDDING_BATCH_SIZE,
  MAX_CHUNKS_PER_DOCUMENT,
} from "../documents/constants";

export const NOTE_DEFAULT_TITLE = "Untitled Note" as const;

export const NOTE_TITLE_MIN_LENGTH = 1 as const;

export const NOTE_TITLE_MAX_LENGTH = 200 as const;

/** Maximum Markdown note content size matching SQL `octet_length(content) <= 200000` */
export const NOTE_CONTENT_MAX_BYTES = 200_000 as const;

/** Maximum raw HTTP JSON body allowed for note write endpoints (512 KiB) */
export const NOTE_MAX_REQUEST_BODY_BYTES = 524_288 as const;

export const NOTE_MAX_TAGS = 20 as const;

export const NOTE_TAG_MIN_LENGTH = 1 as const;

export const NOTE_TAG_MAX_LENGTH = 32 as const;

export const NOTE_EXCERPT_MAX_CHARS = 240 as const;

export const NOTES_DEFAULT_LIST_LIMIT = 50 as const;

export const NOTES_MIN_LIST_LIMIT = 1 as const;

export const NOTES_MAX_LIST_LIMIT = 100 as const;

export const NOTES_SEARCH_QUERY_MAX_LENGTH = 200 as const;

/** Maximum chunks permitted per note matching SQL `publish_note_chunks` (`c_max_chunks = 500`) */
export const NOTE_MAX_CHUNKS = MAX_CHUNKS_PER_DOCUMENT;

/** Batch size per Gemini `embedContent` request for note indexing (`15`) */
export const NOTE_EMBEDDING_BATCH_SIZE = EMBEDDING_BATCH_SIZE;

/** Total deadline across all batches and retries for a single note indexing operation (ms) */
export const NOTE_EMBEDDING_SLICE_BUDGET_MS = 45_000 as const;

export const NOTE_CHUNKER_VERSION = "note-recursive-v1" as const;
