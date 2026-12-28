import type { EmbeddingStatus } from "../../types/documents";
import type {
  ClaimNoteEmbeddingRpcRow,
  NoteChunkItem,
  NoteDocumentRelationRow,
  NoteErrorCode,
  NoteJoinedRow,
  NoteRecord,
  NoteRpcRow,
  NoteSummary,
  PublishNoteChunkPayload,
  ValidatedCreateNoteInput,
  ValidatedUpdateNoteInput,
} from "../../types/notes";
import { ChunkingError } from "../documents/chunk";
import { UUID_REGEX } from "../documents/constants";
import { GEMINI_EMBEDDING_DIMENSIONS } from "../gemini/constants";
import { GeminiEmbeddingError } from "../gemini/validation";
import {
  NOTE_EMBEDDING_BATCH_SIZE,
  NOTE_EXCERPT_MAX_CHARS,
  NOTE_MAX_CHUNKS,
} from "./constants";
import { deriveNoteIndexingState } from "./validation";

export interface NoteFailureDescriptor {
  readonly status: number;
  readonly code: NoteErrorCode;
  readonly error: string;
}

export interface CreateNoteRpcArgs {
  readonly p_title: string;
  readonly p_content: string;
  readonly p_tags: string[];
  readonly p_is_pinned: boolean;
}

export interface UpdateNoteRpcArgs {
  readonly p_note_id: string;
  readonly p_title: string | null;
  readonly p_content: string | null;
  readonly p_tags: string[] | null;
  readonly p_is_pinned: boolean | null;
  readonly p_expected_content_version: number | null;
}

export interface DeleteNoteRpcArgs {
  readonly p_note_id: string;
}

export interface ClaimNoteEmbeddingRpcArgs {
  readonly p_note_id: string;
  readonly p_chunk_spec_hash: string;
  readonly p_expected_chunk_count: number;
  readonly p_expected_content_version: number;
  readonly p_expected_content_hash: string;
  readonly p_force: boolean;
}

export interface FailNoteEmbeddingRpcArgs {
  readonly p_note_id: string;
  readonly p_attempt_id: string;
  readonly p_error_message: string;
}

export interface PublishNoteChunksRpcArgs {
  readonly p_note_id: string;
  readonly p_attempt_id: string;
  readonly p_chunk_spec_hash: string;
  readonly p_expected_content_version: number;
  readonly p_expected_content_hash: string;
  readonly p_chunks: PublishNoteChunkPayload[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidUuidString(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

function isValidTimestampString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Number.isFinite(Date.parse(value))
  );
}

export function isValidEmbeddingStatus(
  value: unknown,
): value is EmbeddingStatus {
  return (
    value === "pending" ||
    value === "processing" ||
    value === "ready" ||
    value === "failed"
  );
}

function hasValidNoteCoreFields(candidate: Record<string, unknown>): boolean {
  if (
    !isValidUuidString(candidate.id) ||
    !isValidUuidString(candidate.user_id) ||
    !isValidUuidString(candidate.document_id)
  ) {
    return false;
  }

  if (typeof candidate.title !== "string" || candidate.title.trim().length === 0) {
    return false;
  }

  if (typeof candidate.content !== "string") {
    return false;
  }

  if (
    candidate.tags !== null &&
    (!Array.isArray(candidate.tags) ||
      !candidate.tags.every((tag) => typeof tag === "string"))
  ) {
    return false;
  }

  if (typeof candidate.is_pinned !== "boolean") {
    return false;
  }

  if (
    typeof candidate.content_version !== "number" ||
    !Number.isSafeInteger(candidate.content_version) ||
    candidate.content_version < 1
  ) {
    return false;
  }

  if (
    typeof candidate.content_hash !== "string" ||
    candidate.content_hash.trim().length === 0
  ) {
    return false;
  }

  if (
    !isValidTimestampString(candidate.created_at) ||
    !isValidTimestampString(candidate.updated_at)
  ) {
    return false;
  }

  return true;
}

function hasValidNoteDocumentFields(
  candidate: unknown,
  options?: { readonly requireNoteSourceType?: boolean },
): candidate is NoteDocumentRelationRow {
  if (!isPlainRecord(candidate)) {
    return false;
  }

  if (options?.requireNoteSourceType) {
    if (candidate.source_type !== "note") {
      return false;
    }
  } else if (
    candidate.source_type !== undefined &&
    candidate.source_type !== null &&
    candidate.source_type !== "note"
  ) {
    return false;
  }

  if (!isValidEmbeddingStatus(candidate.embedding_status)) {
    return false;
  }

  if (
    candidate.embedding_error !== null &&
    typeof candidate.embedding_error !== "string"
  ) {
    return false;
  }

  if (
    candidate.chunk_count !== null &&
    (typeof candidate.chunk_count !== "number" ||
      !Number.isSafeInteger(candidate.chunk_count) ||
      candidate.chunk_count < 0)
  ) {
    return false;
  }

  if (
    candidate.embedded_at !== null &&
    !isValidTimestampString(candidate.embedded_at)
  ) {
    return false;
  }

  return true;
}

/**
 * Validates and unwraps a single note RPC row returned from Postgres RPCs
 * (`create_note`, `update_note`, etc.). Accepts either a single-element array or
 * a direct object, and rejects empty arrays, multi-row arrays, or malformed fields.
 */
export function parseNoteRpcRow(data: unknown): NoteRpcRow | null {
  let candidate: unknown = data;
  if (Array.isArray(data)) {
    if (data.length !== 1) {
      return null;
    }
    candidate = data[0];
  }

  if (!isPlainRecord(candidate)) {
    return null;
  }

  if (
    !hasValidNoteCoreFields(candidate) ||
    !hasValidNoteDocumentFields(candidate, { requireNoteSourceType: false })
  ) {
    return null;
  }

  return candidate as unknown as NoteRpcRow;
}

/**
 * Validates a note row joined with `documents!inner(...)` from PostgREST.
 * Enforces `source_type === "note"`, exact 1-row relation shape (object or 1-item array),
 * and all core + document indexing fields prior to mapping.
 */
export function parseNoteJoinedRow(data: unknown): NoteJoinedRow | null {
  if (!isPlainRecord(data)) {
    return null;
  }

  if (!hasValidNoteCoreFields(data)) {
    return null;
  }

  let docCandidate: unknown = data.documents;
  if (Array.isArray(docCandidate)) {
    if (docCandidate.length !== 1) {
      return null;
    }
    docCandidate = docCandidate[0];
  }

  if (!hasValidNoteDocumentFields(docCandidate, { requireNoteSourceType: true })) {
    return null;
  }

  return data as unknown as NoteJoinedRow;
}

/**
 * Validates and unwraps the single row returned from `public.claim_note_embedding`.
 */
export function parseClaimNoteEmbeddingRpcRow(
  data: unknown,
): ClaimNoteEmbeddingRpcRow | null {
  let candidate: unknown = data;
  if (Array.isArray(data)) {
    if (data.length !== 1) {
      return null;
    }
    candidate = data[0];
  }

  if (!isPlainRecord(candidate)) {
    return null;
  }

  if (typeof candidate.already_ready !== "boolean") {
    return null;
  }

  if (candidate.already_ready) {
    if (candidate.attempt_id !== null) {
      return null;
    }
  } else if (!isValidUuidString(candidate.attempt_id)) {
    return null;
  }

  if (!isValidUuidString(candidate.document_id)) {
    return null;
  }

  if (
    typeof candidate.content_version !== "number" ||
    !Number.isSafeInteger(candidate.content_version) ||
    candidate.content_version < 1
  ) {
    return null;
  }

  if (
    typeof candidate.content_hash !== "string" ||
    candidate.content_hash.trim().length === 0
  ) {
    return null;
  }

  return candidate as unknown as ClaimNoteEmbeddingRpcRow;
}

function unwrapSingleRelation<T>(
  relation: T | readonly T[] | null | undefined,
): T | null {
  if (!relation) {
    return null;
  }
  if (Array.isArray(relation)) {
    return (relation[0] as T | undefined) ?? null;
  }
  return relation as T;
}

export function normalizeNoteEmbeddingStatus(
  status: string | null | undefined,
): EmbeddingStatus {
  if (
    status === "pending" ||
    status === "processing" ||
    status === "ready" ||
    status === "failed"
  ) {
    return status;
  }
  return "pending";
}

export function buildCreateNoteRpcArgs(
  input: ValidatedCreateNoteInput,
): CreateNoteRpcArgs {
  return {
    p_title: input.title,
    p_content: input.content,
    p_tags: [...input.tags],
    p_is_pinned: input.isPinned,
  };
}

export function buildUpdateNoteRpcArgs(
  noteId: string,
  input: ValidatedUpdateNoteInput,
): UpdateNoteRpcArgs {
  return {
    p_note_id: noteId,
    p_title: input.title,
    p_content: input.content,
    p_tags: input.tags ? [...input.tags] : null,
    p_is_pinned: input.isPinned,
    p_expected_content_version: input.expectedContentVersion,
  };
}

export function buildDeleteNoteRpcArgs(noteId: string): DeleteNoteRpcArgs {
  return { p_note_id: noteId };
}

export function buildClaimNoteEmbeddingRpcArgs(params: {
  readonly noteId: string;
  readonly chunkSpecHash: string;
  readonly expectedChunkCount: number;
  readonly expectedContentVersion: number;
  readonly expectedContentHash: string;
  readonly force?: boolean;
}): ClaimNoteEmbeddingRpcArgs {
  return {
    p_note_id: params.noteId,
    p_chunk_spec_hash: params.chunkSpecHash,
    p_expected_chunk_count: params.expectedChunkCount,
    p_expected_content_version: params.expectedContentVersion,
    p_expected_content_hash: params.expectedContentHash,
    p_force: Boolean(params.force),
  };
}

export function buildFailNoteEmbeddingRpcArgs(
  noteId: string,
  attemptId: string,
  errorMessage: string,
): FailNoteEmbeddingRpcArgs {
  const safeError =
    errorMessage.trim().slice(0, 500) || "Note embedding generation failed.";
  return {
    p_note_id: noteId,
    p_attempt_id: attemptId,
    p_error_message: safeError,
  };
}

export function partitionNoteChunksIntoBatches<T>(
  items: readonly T[],
  batchSize: number = NOTE_EMBEDDING_BATCH_SIZE,
): T[][] {
  if (!Number.isInteger(batchSize) || batchSize < 1 || items.length === 0) {
    return [];
  }

  const batches: T[][] = [];
  for (let offset = 0; offset < items.length; offset += batchSize) {
    batches.push(items.slice(offset, offset + batchSize));
  }
  return batches;
}

/**
 * Validates chunk ordering, 768-dim coordinates, and unit L2 norm bounds
 * `[0.99, 1.01]` matching SQL `public.publish_note_chunks`.
 */
export function buildPublishNoteChunksPayload(
  chunks: readonly NoteChunkItem[],
  vectors: readonly (readonly number[])[],
): PublishNoteChunkPayload[] {
  if (chunks.length < 1 || chunks.length > NOTE_MAX_CHUNKS) {
    throw new Error(
      `Note chunk count must be between 1 and ${NOTE_MAX_CHUNKS}.`,
    );
  }

  if (chunks.length !== vectors.length) {
    throw new Error(
      `Embedding count mismatch: ${chunks.length} chunks vs ${vectors.length} vectors.`,
    );
  }

  return chunks.map((chunk, expectedIndex) => {
    const vector = vectors[expectedIndex];
    if (!vector) {
      throw new Error(`Missing embedding vector at chunk index ${expectedIndex}.`);
    }

    if (chunk.chunkIndex !== expectedIndex) {
      throw new Error(
        `Chunk indexes must be contiguous from 0 (expected ${expectedIndex}, got ${chunk.chunkIndex}).`,
      );
    }

    if (chunk.content.length === 0) {
      throw new Error(`Chunk at index ${expectedIndex} has empty content.`);
    }

    if (
      !Number.isInteger(chunk.tokenCount) ||
      chunk.tokenCount < 0
    ) {
      throw new Error(`Chunk at index ${expectedIndex} has invalid token count.`);
    }

    if (vector.length !== GEMINI_EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Chunk ${expectedIndex} embedding must have ${GEMINI_EMBEDDING_DIMENSIONS} dimensions.`,
      );
    }

    let sumSquares = 0;
    for (let i = 0; i < vector.length; i += 1) {
      const coord = vector[i];
      if (typeof coord !== "number" || !Number.isFinite(coord)) {
        throw new Error(
          `Chunk ${expectedIndex} embedding contains a non-finite coordinate.`,
        );
      }
      sumSquares += coord * coord;
    }

    if (sumSquares < 0.99 || sumSquares > 1.01) {
      throw new Error(
        `Chunk ${expectedIndex} embedding is not unit-normalized (squared norm: ${sumSquares}).`,
      );
    }

    return {
      chunk_index: chunk.chunkIndex,
      content: chunk.content,
      token_count: chunk.tokenCount,
      embedding: vector,
    };
  });
}

export function buildPublishNoteChunksRpcArgs(params: {
  readonly noteId: string;
  readonly attemptId: string;
  readonly chunkSpecHash: string;
  readonly expectedContentVersion: number;
  readonly expectedContentHash: string;
  readonly chunks: PublishNoteChunkPayload[];
}): PublishNoteChunksRpcArgs {
  return {
    p_note_id: params.noteId,
    p_attempt_id: params.attemptId,
    p_chunk_spec_hash: params.chunkSpecHash,
    p_expected_content_version: params.expectedContentVersion,
    p_expected_content_hash: params.expectedContentHash,
    p_chunks: params.chunks,
  };
}

export function buildNoteExcerpt(
  content: string,
  maxChars: number = NOTE_EXCERPT_MAX_CHARS,
): string {
  const singleLine = content.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxChars) {
    return singleLine;
  }
  return `${singleLine.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

export function mapNoteRpcRowToRecord(row: NoteRpcRow): NoteRecord {
  const embeddingStatus = normalizeNoteEmbeddingStatus(row.embedding_status);
  return {
    id: row.id,
    userId: row.user_id,
    documentId: row.document_id,
    title: row.title,
    content: row.content,
    tags: Array.isArray(row.tags) ? [...row.tags] : [],
    isPinned: Boolean(row.is_pinned),
    contentVersion: row.content_version,
    contentHash: row.content_hash,
    embeddingStatus,
    indexingState: deriveNoteIndexingState(row.content, embeddingStatus),
    embeddingError: row.embedding_error,
    chunkCount: row.chunk_count,
    embeddedAt: row.embedded_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function extractDocumentRelationFields(
  relation: NoteDocumentRelationRow | readonly NoteDocumentRelationRow[] | null,
): {
  readonly embeddingStatus: EmbeddingStatus;
  readonly embeddingError: string | null;
  readonly chunkCount: number | null;
  readonly embeddedAt: string | null;
} {
  const doc = unwrapSingleRelation(relation);
  return {
    embeddingStatus: normalizeNoteEmbeddingStatus(doc?.embedding_status),
    embeddingError: doc?.embedding_error ?? null,
    chunkCount: doc?.chunk_count ?? null,
    embeddedAt: doc?.embedded_at ?? null,
  };
}

export function mapNoteJoinedRowToRecord(row: NoteJoinedRow): NoteRecord {
  const doc = extractDocumentRelationFields(row.documents);
  return {
    id: row.id,
    userId: row.user_id,
    documentId: row.document_id,
    title: row.title,
    content: row.content,
    tags: Array.isArray(row.tags) ? [...row.tags] : [],
    isPinned: Boolean(row.is_pinned),
    contentVersion: row.content_version,
    contentHash: row.content_hash,
    embeddingStatus: doc.embeddingStatus,
    indexingState: deriveNoteIndexingState(row.content, doc.embeddingStatus),
    embeddingError: doc.embeddingError,
    chunkCount: doc.chunkCount,
    embeddedAt: doc.embeddedAt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapNoteJoinedRowToSummary(row: NoteJoinedRow): NoteSummary {
  const doc = extractDocumentRelationFields(row.documents);
  return {
    id: row.id,
    userId: row.user_id,
    documentId: row.document_id,
    title: row.title,
    excerpt: buildNoteExcerpt(row.content),
    contentLength: row.content.length,
    tags: Array.isArray(row.tags) ? [...row.tags] : [],
    isPinned: Boolean(row.is_pinned),
    contentVersion: row.content_version,
    contentHash: row.content_hash,
    embeddingStatus: doc.embeddingStatus,
    indexingState: deriveNoteIndexingState(row.content, doc.embeddingStatus),
    embeddingError: doc.embeddingError,
    chunkCount: doc.chunkCount,
    embeddedAt: doc.embeddedAt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function classifyNoteDbError(
  error?: {
    readonly code?: string | null;
    readonly message?: string | null;
  },
  operation: "crud" | "claim" | "publish" | "delete" = "crud",
): NoteFailureDescriptor {
  const sqlState = error?.code ?? "";
  const message = (error?.message ?? "").toLowerCase();

  if (sqlState === "42501" || message.includes("authentication required")) {
    return {
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  if (sqlState === "40001") {
    return {
      status: 409,
      code: "VERSION_CONFLICT",
      error:
        "This note was modified concurrently. Reload the latest version and try again.",
    };
  }

  if (sqlState === "55P03") {
    return {
      status: 409,
      code: "EMBEDDING_IN_PROGRESS",
      error:
        "Note indexing is already in progress. Please wait before retrying.",
    };
  }

  if (sqlState === "P0002") {
    if (
      message.includes("content changed") ||
      message.includes("stale") ||
      message.includes("invalid note embedding attempt") ||
      message.includes("changed unexpectedly")
    ) {
      return {
        status: 409,
        code: "VERSION_CONFLICT",
        error:
          "Note content changed or indexing attempt was superseded. Retry indexing on the latest version.",
      };
    }

    if (operation === "publish") {
      return {
        status: 409,
        code: "VERSION_CONFLICT",
        error:
          "Note indexing attempt is no longer active. Retry indexing on the latest version.",
      };
    }

    return {
      status: 404,
      code: "NOT_FOUND",
      error: "Note not found.",
    };
  }

  if (sqlState === "22023" || sqlState === "23514") {
    if (message.includes("empty note")) {
      return {
        status: 422,
        code: "EMPTY_NOTE",
        error: "Add content to this note before indexing it.",
      };
    }

    return {
      status: 400,
      code: "INVALID_REQUEST",
      error: "Invalid note request parameters.",
    };
  }

  if (sqlState === "57014" || message.includes("statement timeout")) {
    return {
      status: 504,
      code: "TIMEOUT",
      error: "Note database operation timed out. Please retry.",
    };
  }

  return {
    status: 500,
    code: "NOTE_FAILED",
    error: "Failed to process note request. Please try again.",
  };
}

export function classifyNoteEmbeddingError(
  error: unknown,
): NoteFailureDescriptor {
  if (error instanceof ChunkingError) {
    if (error.code === "EMPTY_CHUNKS") {
      return {
        status: 422,
        code: "EMPTY_NOTE",
        error: error.message,
      };
    }
    return {
      status: 422,
      code: "INVALID_REQUEST",
      error: error.message,
    };
  }

  if (!(error instanceof GeminiEmbeddingError)) {
    return {
      status: 502,
      code: "EMBEDDING_UNAVAILABLE",
      error: "Failed to generate note embeddings. Please try again.",
    };
  }

  switch (error.code) {
    case "MISSING_API_KEY":
      return {
        status: 503,
        code: "EMBEDDING_UNAVAILABLE",
        error: "Note indexing is currently unavailable on the server.",
      };
    case "AUTH_ERROR":
      return {
        status: 503,
        code: "EMBEDDING_UNAVAILABLE",
        error:
          "Note indexing authentication or permission configuration error.",
      };
    case "RATE_LIMITED":
      return {
        status: 429,
        code: "RATE_LIMITED",
        error: error.message,
      };
    case "TIMEOUT":
      return {
        status: 504,
        code: "TIMEOUT",
        error: error.message,
      };
    case "TOKEN_LIMIT_EXCEEDED":
      return {
        status: 422,
        code: "TOKEN_LIMIT_EXCEEDED",
        error: error.message,
      };
    case "INVALID_REQUEST":
      if (error.httpStatus === 400 || error.httpStatus === 422) {
        return {
          status: 400,
          code: "INVALID_REQUEST",
          error: error.message,
        };
      }
      return {
        status: 502,
        code: "EMBEDDING_UNAVAILABLE",
        error: "Note embedding service is temporarily unavailable.",
      };
    case "TRANSIENT_API_ERROR":
    case "INVALID_RESPONSE":
    default:
      return {
        status: 502,
        code: "EMBEDDING_UNAVAILABLE",
        error: "Note embedding service is temporarily unavailable.",
      };
  }
}
