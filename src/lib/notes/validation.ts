import type { EmbeddingStatus } from "../../types/documents";
import type {
  CreateNoteInput,
  EmbedNoteInput,
  ListNotesInput,
  NoteIndexingState,
  UpdateNoteInput,
  ValidatedCreateNoteInput,
  ValidatedEmbedNoteInput,
  ValidatedListNotesParams,
  ValidatedUpdateNoteInput,
} from "../../types/notes";
import { UUID_REGEX } from "../documents/constants";
import type { ValidationResult } from "../documents/validation";
import {
  NOTE_CONTENT_MAX_BYTES,
  NOTE_DEFAULT_TITLE,
  NOTE_EMBEDDING_BATCH_SIZE,
  NOTE_MAX_TAGS,
  NOTE_TAG_MAX_LENGTH,
  NOTE_TAG_MIN_LENGTH,
  NOTE_TITLE_MAX_LENGTH,
  NOTE_TITLE_MIN_LENGTH,
  NOTES_DEFAULT_LIST_LIMIT,
  NOTES_MAX_LIST_LIMIT,
  NOTES_MIN_LIST_LIMIT,
  NOTES_SEARCH_QUERY_MAX_LENGTH,
} from "./constants";

const TEXT_ENCODER = new TextEncoder();
const POSITIVE_INTEGER_REGEX = /^\d+$/;
const MAX_RAW_TAGS_ARRAY_LENGTH = 100;
const MAX_RAW_LIST_QUERY_STRING_LENGTH = 1_000;
const MAX_RAW_LIST_TAG_STRING_LENGTH = 256;
const ALLOWED_LIST_NOTES_QUERY_KEYS = [
  "query",
  "tag",
  "pinned",
  "limit",
] as const;
const ALLOWED_LIST_NOTES_QUERY_KEY_SET = new Set<string>(
  ALLOWED_LIST_NOTES_QUERY_KEYS,
);

export function containsNulByte(value: string): boolean {
  return value.includes("\u0000");
}

/**
 * Counts Unicode code points to match PostgreSQL `char_length()`.
 */
export function countUnicodeChars(value: string): number {
  return Array.from(value).length;
}

/**
 * Computes UTF-8 byte length to match PostgreSQL `octet_length()`.
 */
export function utf8ByteLength(value: string): number {
  return TEXT_ENCODER.encode(value).length;
}

/**
 * Escapes `ILIKE` wildcards (`%`, `_`, `\`) as well as PostgREST `.or()`
 * syntax and wildcard tokens (`*`, `(`, `)`, `,`, `.`, `:`, `"`).
 */
export function escapePostgrestIlikePattern(raw: string): string {
  return raw.replace(/[\\%_*(),.:"]/g, (ch) => `\\${ch}`);
}

/**
 * Builds a quoted PostgREST `.or()` filter across note `title` and `content`
 * so user input cannot alter filter logic.
 */
export function buildNotesSearchOrFilter(rawQuery: string): string {
  const escaped = escapePostgrestIlikePattern(rawQuery);
  return `title.ilike."%${escaped}%",content.ilike."%${escaped}%"`;
}

export function validateNoteId(rawId: unknown): ValidationResult<string> {
  if (typeof rawId !== "string") {
    return { ok: false, error: "Invalid note identifier." };
  }

  const trimmed = rawId.trim();
  if (!UUID_REGEX.test(trimmed)) {
    return { ok: false, error: "Invalid note identifier." };
  }

  return { ok: true, data: trimmed.toLowerCase() };
}

export function deriveNoteIndexingState(
  content: string,
  embeddingStatus: EmbeddingStatus,
): NoteIndexingState {
  if (content.trim().length === 0) {
    return "empty";
  }
  return embeddingStatus;
}

export function validateNoteTitle(
  rawTitle: unknown,
  options: { readonly allowDefaultOnNullish: boolean },
): ValidationResult<string> {
  if (
    options.allowDefaultOnNullish &&
    (rawTitle === undefined || rawTitle === null)
  ) {
    return { ok: true, data: NOTE_DEFAULT_TITLE };
  }

  if (typeof rawTitle !== "string") {
    return { ok: false, error: "Note title must be a string." };
  }

  if (containsNulByte(rawTitle)) {
    return { ok: false, error: "Note title contains an invalid character." };
  }

  const trimmed = rawTitle.trim();
  const charCount = countUnicodeChars(trimmed);

  if (charCount < NOTE_TITLE_MIN_LENGTH || charCount > NOTE_TITLE_MAX_LENGTH) {
    return {
      ok: false,
      error: `Note title must be between ${NOTE_TITLE_MIN_LENGTH} and ${NOTE_TITLE_MAX_LENGTH} characters.`,
    };
  }

  return { ok: true, data: trimmed };
}

/**
 * Validates Markdown note content without altering indentation, tables, code
 * blocks, or meaningful line breaks. Empty strings are allowed for drafts.
 */
export function validateNoteContent(
  rawContent: unknown,
  options: { readonly allowDefaultEmpty: boolean },
): ValidationResult<string> {
  if (
    options.allowDefaultEmpty &&
    (rawContent === undefined || rawContent === null)
  ) {
    return { ok: true, data: "" };
  }

  if (typeof rawContent !== "string") {
    return { ok: false, error: "Note content must be a string." };
  }

  if (containsNulByte(rawContent)) {
    return { ok: false, error: "Note content contains an invalid character." };
  }

  if (utf8ByteLength(rawContent) > NOTE_CONTENT_MAX_BYTES) {
    return {
      ok: false,
      error: `Note content must not exceed ${NOTE_CONTENT_MAX_BYTES} bytes.`,
    };
  }

  return { ok: true, data: rawContent };
}

export function validateNoteTags(
  rawTags: unknown,
  options: { readonly allowDefaultEmpty: boolean },
): ValidationResult<readonly string[]> {
  if (
    options.allowDefaultEmpty &&
    (rawTags === undefined || rawTags === null)
  ) {
    return { ok: true, data: [] };
  }

  if (!Array.isArray(rawTags)) {
    return { ok: false, error: "Note tags must be an array of strings." };
  }

  if (rawTags.length > MAX_RAW_TAGS_ARRAY_LENGTH) {
    return {
      ok: false,
      error: `A note cannot have more than ${NOTE_MAX_TAGS} tags.`,
    };
  }

  const deduped: string[] = [];
  const seen = new Set<string>();

  for (const rawTag of rawTags) {
    if (typeof rawTag !== "string") {
      return { ok: false, error: "Each note tag must be a string." };
    }

    if (containsNulByte(rawTag)) {
      return { ok: false, error: "Note tag contains an invalid character." };
    }

    const normalized = rawTag.trim().toLowerCase();
    if (normalized.length === 0) {
      continue;
    }

    const charCount = countUnicodeChars(normalized);
    if (charCount < NOTE_TAG_MIN_LENGTH || charCount > NOTE_TAG_MAX_LENGTH) {
      return {
        ok: false,
        error: `Each note tag must be between ${NOTE_TAG_MIN_LENGTH} and ${NOTE_TAG_MAX_LENGTH} characters.`,
      };
    }

    if (!seen.has(normalized)) {
      seen.add(normalized);
      deduped.push(normalized);
    }
  }

  if (deduped.length > NOTE_MAX_TAGS) {
    return {
      ok: false,
      error: `A note cannot have more than ${NOTE_MAX_TAGS} tags.`,
    };
  }

  return { ok: true, data: deduped };
}

export function validateExpectedContentVersion(
  rawVersion: unknown,
): ValidationResult<number | null> {
  if (rawVersion === undefined || rawVersion === null) {
    return { ok: true, data: null };
  }

  if (
    typeof rawVersion !== "number" ||
    !Number.isSafeInteger(rawVersion) ||
    rawVersion < 1
  ) {
    return {
      ok: false,
      error: "Expected content version must be a positive integer.",
    };
  }

  return { ok: true, data: rawVersion };
}

function isPlainInputObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateCreateNoteInput(
  input: CreateNoteInput,
): ValidationResult<ValidatedCreateNoteInput> {
  if (!isPlainInputObject(input)) {
    return { ok: false, error: "Note payload must be a JSON object." };
  }

  const titleResult = validateNoteTitle(input.title, {
    allowDefaultOnNullish: true,
  });
  if (!titleResult.ok) {
    return titleResult;
  }

  const contentResult = validateNoteContent(input.content, {
    allowDefaultEmpty: true,
  });
  if (!contentResult.ok) {
    return contentResult;
  }

  const tagsResult = validateNoteTags(input.tags, {
    allowDefaultEmpty: true,
  });
  if (!tagsResult.ok) {
    return tagsResult;
  }

  let isPinned = false;
  if (input.isPinned !== undefined && input.isPinned !== null) {
    if (typeof input.isPinned !== "boolean") {
      return { ok: false, error: "Pinned flag must be a boolean." };
    }
    isPinned = input.isPinned;
  }

  return {
    ok: true,
    data: {
      title: titleResult.data,
      content: contentResult.data,
      tags: tagsResult.data,
      isPinned,
    },
  };
}

export function validateUpdateNoteInput(
  input: UpdateNoteInput,
): ValidationResult<ValidatedUpdateNoteInput> {
  if (!isPlainInputObject(input)) {
    return { ok: false, error: "Note update payload must be a JSON object." };
  }

  const hasTitle = input.title !== undefined;
  const hasContent = input.content !== undefined;
  const hasTags = input.tags !== undefined;
  const hasPinned = input.isPinned !== undefined;

  if (!hasTitle && !hasContent && !hasTags && !hasPinned) {
    return {
      ok: false,
      error: "At least one note field must be provided to update.",
    };
  }

  let title: string | null = null;
  if (hasTitle) {
    const titleResult = validateNoteTitle(input.title, {
      allowDefaultOnNullish: false,
    });
    if (!titleResult.ok) {
      return titleResult;
    }
    title = titleResult.data;
  }

  let content: string | null = null;
  if (hasContent) {
    const contentResult = validateNoteContent(input.content, {
      allowDefaultEmpty: false,
    });
    if (!contentResult.ok) {
      return contentResult;
    }
    content = contentResult.data;
  }

  let tags: readonly string[] | null = null;
  if (hasTags) {
    const tagsResult = validateNoteTags(input.tags, {
      allowDefaultEmpty: false,
    });
    if (!tagsResult.ok) {
      return tagsResult;
    }
    tags = tagsResult.data;
  }

  let isPinned: boolean | null = null;
  if (hasPinned) {
    if (typeof input.isPinned !== "boolean") {
      return { ok: false, error: "Pinned flag must be a boolean." };
    }
    isPinned = input.isPinned;
  }

  const versionResult = validateExpectedContentVersion(
    input.expectedContentVersion,
  );
  if (!versionResult.ok) {
    return versionResult;
  }

  return {
    ok: true,
    data: {
      title,
      content,
      tags,
      isPinned,
      expectedContentVersion: versionResult.data,
    },
  };
}

export function validateListNotesInput(
  input: ListNotesInput,
): ValidationResult<ValidatedListNotesParams> {
  if (!isPlainInputObject(input)) {
    return { ok: false, error: "Note query options must be an object." };
  }

  let query: string | null = null;
  if (input.query !== undefined && input.query !== null) {
    if (typeof input.query !== "string") {
      return { ok: false, error: "Search query must be a string." };
    }
    if (containsNulByte(input.query)) {
      return {
        ok: false,
        error: "Search query contains an invalid character.",
      };
    }
    if (input.query.length > MAX_RAW_LIST_QUERY_STRING_LENGTH) {
      return {
        ok: false,
        error: `Search query must not exceed ${NOTES_SEARCH_QUERY_MAX_LENGTH} characters.`,
      };
    }
    const trimmed = input.query.trim();
    if (countUnicodeChars(trimmed) > NOTES_SEARCH_QUERY_MAX_LENGTH) {
      return {
        ok: false,
        error: `Search query must not exceed ${NOTES_SEARCH_QUERY_MAX_LENGTH} characters.`,
      };
    }
    query = trimmed.length > 0 ? trimmed : null;
  }

  let tag: string | null = null;
  if (input.tag !== undefined && input.tag !== null) {
    if (typeof input.tag !== "string") {
      return { ok: false, error: "Tag filter must be a string." };
    }
    if (containsNulByte(input.tag)) {
      return { ok: false, error: "Tag filter contains an invalid character." };
    }
    if (input.tag.length > MAX_RAW_LIST_TAG_STRING_LENGTH) {
      return {
        ok: false,
        error: `Tag filter must not exceed ${NOTE_TAG_MAX_LENGTH} characters.`,
      };
    }
    const normalizedTag = input.tag.trim().toLowerCase();
    if (normalizedTag.length > 0) {
      if (countUnicodeChars(normalizedTag) > NOTE_TAG_MAX_LENGTH) {
        return {
          ok: false,
          error: `Tag filter must not exceed ${NOTE_TAG_MAX_LENGTH} characters.`,
        };
      }
      tag = normalizedTag;
    }
  }

  let pinned: boolean | null = null;
  if (input.pinned !== undefined && input.pinned !== null) {
    if (typeof input.pinned === "boolean") {
      pinned = input.pinned;
    } else if (typeof input.pinned === "string") {
      const normalized = input.pinned.trim().toLowerCase();
      if (normalized === "true") {
        pinned = true;
      } else if (normalized === "false") {
        pinned = false;
      } else if (normalized.length > 0) {
        return { ok: false, error: 'Pinned filter must be "true" or "false".' };
      }
    } else {
      return { ok: false, error: 'Pinned filter must be "true" or "false".' };
    }
  }

  let limit: number = NOTES_DEFAULT_LIST_LIMIT;
  if (input.limit !== undefined && input.limit !== null) {
    let parsedLimit: number;
    if (typeof input.limit === "number") {
      parsedLimit = input.limit;
    } else if (typeof input.limit === "string") {
      const trimmed = input.limit.trim();
      if (trimmed.length === 0) {
        parsedLimit = NOTES_DEFAULT_LIST_LIMIT;
      } else if (!POSITIVE_INTEGER_REGEX.test(trimmed)) {
        return {
          ok: false,
          error: `Note limit must be an integer between ${NOTES_MIN_LIST_LIMIT} and ${NOTES_MAX_LIST_LIMIT}.`,
        };
      } else {
        parsedLimit = Number.parseInt(trimmed, 10);
      }
    } else {
      return {
        ok: false,
        error: `Note limit must be an integer between ${NOTES_MIN_LIST_LIMIT} and ${NOTES_MAX_LIST_LIMIT}.`,
      };
    }

    if (
      !Number.isSafeInteger(parsedLimit) ||
      parsedLimit < NOTES_MIN_LIST_LIMIT ||
      parsedLimit > NOTES_MAX_LIST_LIMIT
    ) {
      return {
        ok: false,
        error: `Note limit must be an integer between ${NOTES_MIN_LIST_LIMIT} and ${NOTES_MAX_LIST_LIMIT}.`,
      };
    }
    limit = parsedLimit;
  }

  return {
    ok: true,
    data: {
      query,
      tag,
      pinned,
      limit,
    },
  };
}

export function validateNoteEmbeddingBatchSize(
  rawBatchSize: unknown,
): ValidationResult<number> {
  if (rawBatchSize === undefined) {
    return { ok: true, data: NOTE_EMBEDDING_BATCH_SIZE };
  }

  if (
    typeof rawBatchSize !== "number" ||
    !Number.isSafeInteger(rawBatchSize) ||
    rawBatchSize < 1
  ) {
    return {
      ok: false,
      error: "Embedding batch size must be a positive integer.",
    };
  }

  return { ok: true, data: rawBatchSize };
}

export function validateEmbedNoteInput(
  input: EmbedNoteInput,
): ValidationResult<ValidatedEmbedNoteInput> {
  if (!isPlainInputObject(input)) {
    return { ok: false, error: "Note embed options must be a JSON object." };
  }

  const versionResult = validateExpectedContentVersion(
    input.expectedContentVersion,
  );
  if (!versionResult.ok) {
    return versionResult;
  }

  let force = false;
  if (input.force !== undefined && input.force !== null) {
    if (typeof input.force !== "boolean") {
      return { ok: false, error: "Force flag must be a boolean." };
    }
    force = input.force;
  }

  return {
    ok: true,
    data: {
      expectedContentVersion: versionResult.data,
      force,
    },
  };
}

/**
 * Extracts and validates URL query parameter structure (`query`, `tag`, `pinned`, `limit`),
 * rejecting unsupported or duplicate parameters before `validateListNotesInput()`.
 */
export function parseNotesListSearchParams(
  searchParams: URLSearchParams,
): ValidationResult<ListNotesInput> {
  for (const key of searchParams.keys()) {
    if (!ALLOWED_LIST_NOTES_QUERY_KEY_SET.has(key)) {
      return {
        ok: false,
        error: "Unsupported query parameter.",
      };
    }
  }

  for (const key of ALLOWED_LIST_NOTES_QUERY_KEYS) {
    if (searchParams.getAll(key).length > 1) {
      return {
        ok: false,
        error: `Duplicate "${key}" query parameter is not allowed.`,
      };
    }
  }

  return {
    ok: true,
    data: {
      query: searchParams.get("query") ?? undefined,
      tag: searchParams.get("tag") ?? undefined,
      pinned: searchParams.get("pinned") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
    },
  };
}
