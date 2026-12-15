import type { EmbeddingStatus } from "./documents";

export type NoteIndexingState = "empty" | EmbeddingStatus;

export type NoteErrorCode =
  | "UNAUTHORIZED"
  | "INVALID_REQUEST"
  | "PAYLOAD_TOO_LARGE"
  | "NOT_FOUND"
  | "VERSION_CONFLICT"
  | "EMBEDDING_IN_PROGRESS"
  | "EMPTY_NOTE"
  | "TOKEN_LIMIT_EXCEEDED"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "EMBEDDING_UNAVAILABLE"
  | "NOTE_FAILED";

export interface NoteSummary {
  readonly id: string;
  readonly userId: string;
  readonly documentId: string;
  readonly title: string;
  readonly excerpt: string;
  readonly contentLength: number;
  readonly tags: readonly string[];
  readonly isPinned: boolean;
  readonly contentVersion: number;
  readonly contentHash: string;
  readonly embeddingStatus: EmbeddingStatus;
  readonly indexingState: NoteIndexingState;
  readonly embeddingError: string | null;
  readonly chunkCount: number | null;
  readonly embeddedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface NoteRecord {
  readonly id: string;
  readonly userId: string;
  readonly documentId: string;
  readonly title: string;
  readonly content: string;
  readonly tags: readonly string[];
  readonly isPinned: boolean;
  readonly contentVersion: number;
  readonly contentHash: string;
  readonly embeddingStatus: EmbeddingStatus;
  readonly indexingState: NoteIndexingState;
  readonly embeddingError: string | null;
  readonly chunkCount: number | null;
  readonly embeddedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface NoteRpcRow {
  readonly id: string;
  readonly user_id: string;
  readonly document_id: string;
  readonly title: string;
  readonly content: string;
  readonly tags: readonly string[] | null;
  readonly is_pinned: boolean;
  readonly content_version: number;
  readonly content_hash: string;
  readonly embedding_status: string;
  readonly embedding_error: string | null;
  readonly chunk_count: number | null;
  readonly embedded_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface NoteDocumentRelationRow {
  readonly source_type?: string | null;
  readonly embedding_status: string;
  readonly embedding_error: string | null;
  readonly chunk_count: number | null;
  readonly embedded_at: string | null;
}

export interface NoteJoinedRow {
  readonly id: string;
  readonly user_id: string;
  readonly document_id: string;
  readonly title: string;
  readonly content: string;
  readonly tags: readonly string[] | null;
  readonly is_pinned: boolean;
  readonly content_version: number;
  readonly content_hash: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly documents:
    | NoteDocumentRelationRow
    | readonly NoteDocumentRelationRow[]
    | null;
}

export interface ClaimNoteEmbeddingRpcRow {
  readonly attempt_id: string | null;
  readonly already_ready: boolean;
  readonly document_id: string;
  readonly content_version: number;
  readonly content_hash: string;
}

export interface CreateNoteInput {
  readonly title?: unknown;
  readonly content?: unknown;
  readonly tags?: unknown;
  readonly isPinned?: unknown;
}

export interface ValidatedCreateNoteInput {
  readonly title: string;
  readonly content: string;
  readonly tags: readonly string[];
  readonly isPinned: boolean;
}

export interface UpdateNoteInput {
  readonly title?: unknown;
  readonly content?: unknown;
  readonly tags?: unknown;
  readonly isPinned?: unknown;
  readonly expectedContentVersion?: unknown;
}

export interface ValidatedUpdateNoteInput {
  readonly title: string | null;
  readonly content: string | null;
  readonly tags: readonly string[] | null;
  readonly isPinned: boolean | null;
  readonly expectedContentVersion: number | null;
}

export interface ListNotesInput {
  readonly query?: unknown;
  readonly tag?: unknown;
  readonly pinned?: unknown;
  readonly limit?: unknown;
}

export interface ValidatedListNotesParams {
  readonly query: string | null;
  readonly tag: string | null;
  readonly pinned: boolean | null;
  readonly limit: number;
}

export interface EmbedNoteInput {
  readonly expectedContentVersion?: unknown;
  readonly force?: unknown;
}

export interface ValidatedEmbedNoteInput {
  readonly expectedContentVersion: number | null;
  readonly force: boolean;
}

export interface NoteChunkItem {
  readonly chunkIndex: number;
  readonly content: string;
  readonly tokenCount: number;
}

export interface ChunkNoteOptions {
  readonly targetChars?: number;
  readonly maxChars?: number;
  readonly overlapChars?: number;
  readonly maxChunks?: number;
}

export interface ChunkNoteResult {
  readonly chunks: readonly NoteChunkItem[];
  readonly totalEstimatedTokens: number;
  readonly chunkSpecHash: string;
}

export interface PublishNoteChunkPayload {
  readonly chunk_index: number;
  readonly content: string;
  readonly token_count: number;
  readonly embedding: readonly number[];
}

export interface EmbedNoteResult {
  readonly note: NoteRecord;
  readonly done: boolean;
  readonly attemptId: string | null;
  readonly processedChunks: number;
  readonly totalChunks: number;
  readonly model: string;
  readonly dimensions: number;
}
