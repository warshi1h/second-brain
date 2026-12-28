import type {
  ChatCitation,
  ChatErrorCode,
  ChatRole,
  ConversationSummary,
} from "../../types/chat";
import type { SearchErrorCode, SearchSourceType } from "../../types/search";
import { GeminiEmbeddingError } from "../gemini/validation";

export interface ConversationRow {
  readonly id: string;
  readonly title: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface MessageRow {
  readonly id: string;
  readonly conversation_id: string;
  readonly role: string;
  readonly content: string;
  readonly created_at: string;
}

interface JoinedDocumentRelation {
  readonly title: string;
  readonly file_name: string;
  readonly source_type?: string | null;
  readonly note_id?: string | null;
}

interface JoinedChunkRelation {
  readonly content: string;
}

export interface MessageSourceJoinedRow {
  readonly id: string;
  readonly message_id: string;
  readonly document_id: string;
  readonly chunk_id: string;
  readonly page_number: number | null;
  readonly chunk_index: number;
  readonly similarity_score: number | null;
  readonly documents:
    | JoinedDocumentRelation
    | readonly JoinedDocumentRelation[]
    | null;
  readonly document_chunks:
    | JoinedChunkRelation
    | readonly JoinedChunkRelation[]
    | null;
}

export interface MessageSourceInsertPayload {
  readonly message_id: string;
  readonly document_id: string;
  readonly chunk_id: string;
  readonly user_id: string;
  readonly page_number: number | null;
  readonly chunk_index: number;
  readonly similarity_score: number | null;
}

export interface ChatFailureDescriptor {
  readonly status: number;
  readonly code: ChatErrorCode;
  readonly error: string;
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

export function normalizeChatRole(role: string): ChatRole {
  return role === "user" ? "user" : "assistant";
}

export function mapConversationRow(row: ConversationRow): ConversationSummary {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Maps a `message_sources` row joined with `documents` and `document_chunks` into
 * a `ChatCitation`, returning `null` if either relation is absent.
 */
export function mapMessageSourceJoinedRow(
  row: MessageSourceJoinedRow,
  citationNumber: number,
): ChatCitation | null {
  const docRelation = unwrapSingleRelation(row.documents);
  const chunkRelation = unwrapSingleRelation(row.document_chunks);

  if (!docRelation || !chunkRelation) {
    return null;
  }

  const similarity =
    typeof row.similarity_score === "number" &&
    Number.isFinite(row.similarity_score)
      ? Math.max(-1, Math.min(1, row.similarity_score))
      : null;

  const sourceType: SearchSourceType =
    docRelation.source_type === "note" ? "note" : "pdf";
  const noteId =
    sourceType === "note" &&
    typeof docRelation.note_id === "string" &&
    docRelation.note_id.trim().length > 0
      ? docRelation.note_id.trim()
      : null;

  return {
    citationNumber,
    sourceId: row.id,
    chunkId: row.chunk_id,
    documentId: row.document_id,
    documentTitle: docRelation.title,
    fileName: docRelation.file_name,
    sourceType,
    noteId,
    chunkIndex: row.chunk_index,
    pageNumber: row.page_number ?? null,
    content: chunkRelation.content,
    similarity,
  };
}

/**
 * Builds deduplicated `public.message_sources` insert payloads preserving citation
 * uniqueness `(message_id, chunk_id)` and database numeric bounds.
 */
export function buildMessageSourceInsertPayloads(params: {
  readonly messageId: string;
  readonly userId: string;
  readonly citations: readonly ChatCitation[];
}): MessageSourceInsertPayload[] {
  const seenChunkIds = new Set<string>();
  const payloads: MessageSourceInsertPayload[] = [];

  for (const citation of params.citations) {
    if (seenChunkIds.has(citation.chunkId)) {
      continue;
    }
    seenChunkIds.add(citation.chunkId);

    const clampedSimilarity =
      citation.similarity !== null && Number.isFinite(citation.similarity)
        ? Math.max(-1, Math.min(1, citation.similarity))
        : null;

    payloads.push({
      message_id: params.messageId,
      document_id: citation.documentId,
      chunk_id: citation.chunkId,
      user_id: params.userId,
      page_number: citation.pageNumber ?? null,
      chunk_index: citation.chunkIndex,
      similarity_score: clampedSimilarity,
    });
  }

  return payloads;
}

/**
 * Generates strictly ordered timestamps (`assistantCreatedAt >= userCreatedAt + 1ms`)
 * so paired turn inserts maintain deterministic chronological order.
 */
export function buildSequentialMessageTimestamps(
  baseDate: Date = new Date(),
): {
  readonly userCreatedAt: string;
  readonly assistantCreatedAt: string;
} {
  const baseMs = baseDate.getTime();
  return {
    userCreatedAt: new Date(baseMs).toISOString(),
    assistantCreatedAt: new Date(baseMs + 1).toISOString(),
  };
}

/**
 * Orders message rows chronologically (`created_at ASC`), placing `user` before
 * `assistant` if timestamps ever tie.
 */
export function orderMessagesChronologically(
  rows: readonly MessageRow[],
): MessageRow[] {
  return [...rows].sort((a, b) => {
    const timeDiff = Date.parse(a.created_at) - Date.parse(b.created_at);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    if (a.role === b.role) {
      return a.id.localeCompare(b.id);
    }
    return a.role === "user" ? -1 : 1;
  });
}

export function classifySearchFailureForChat(failure: {
  readonly status: number;
  readonly code: SearchErrorCode;
  readonly error: string;
}): ChatFailureDescriptor {
  switch (failure.code) {
    case "UNAUTHORIZED":
      return { status: 401, code: "UNAUTHORIZED", error: failure.error };
    case "INVALID_REQUEST":
      return { status: 400, code: "INVALID_REQUEST", error: failure.error };
    case "RATE_LIMITED":
      return { status: 429, code: "RATE_LIMITED", error: failure.error };
    case "TIMEOUT":
      return { status: 504, code: "TIMEOUT", error: failure.error };
    case "EMBEDDING_UNAVAILABLE":
      return {
        status: failure.status,
        code: "AI_UNAVAILABLE",
        error: failure.error,
      };
    case "SEARCH_FAILED":
    default:
      return { status: 500, code: "CHAT_FAILED", error: failure.error };
  }
}

export function classifyChatGenerationError(
  error: unknown,
): ChatFailureDescriptor {
  if (!(error instanceof GeminiEmbeddingError)) {
    return {
      status: 502,
      code: "AI_UNAVAILABLE",
      error: "Failed to generate an assistant response. Please try again.",
    };
  }

  switch (error.code) {
    case "MISSING_API_KEY":
      return {
        status: 503,
        code: "AI_UNAVAILABLE",
        error: "AI chat is currently unavailable on the server.",
      };
    case "AUTH_ERROR":
      return {
        status: 503,
        code: "AI_UNAVAILABLE",
        error: "AI service authentication or permission configuration error.",
      };
    case "RATE_LIMITED":
      return {
        status: 429,
        code: "RATE_LIMITED",
        error: "AI rate limit reached. Please try again in a moment.",
      };
    case "TIMEOUT":
      return {
        status: 504,
        code: "TIMEOUT",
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
        code: "AI_UNAVAILABLE",
        error: "Gemini AI service is temporarily unavailable.",
      };
    case "INVALID_RESPONSE":
      return {
        status: 502,
        code: "AI_UNAVAILABLE",
        error: error.message,
      };
    case "TRANSIENT_API_ERROR":
    case "TOKEN_LIMIT_EXCEEDED":
    default:
      return {
        status: 502,
        code: "AI_UNAVAILABLE",
        error: "Gemini AI service is temporarily unavailable. Please try again.",
      };
  }
}

export function classifyChatDbError(error?: {
  readonly code?: string | null;
  readonly message?: string | null;
}): ChatFailureDescriptor {
  const sqlState = error?.code ?? "";
  const message = (error?.message ?? "").toLowerCase();

  if (sqlState === "42501" || message.includes("authentication required")) {
    return {
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  if (sqlState === "P0002") {
    return {
      status: 404,
      code: "NOT_FOUND",
      error: "Conversation not found.",
    };
  }

  if (sqlState === "23503") {
    return {
      status: 409,
      code: "CHAT_FAILED",
      error:
        "Referenced document chunks changed while saving citations. Please retry your question.",
    };
  }

  if (sqlState === "22023" || sqlState === "23514") {
    return {
      status: 400,
      code: "INVALID_REQUEST",
      error: "Invalid chat request data.",
    };
  }

  return {
    status: 500,
    code: "CHAT_FAILED",
    error: "Failed to persist chat conversation. Please try again.",
  };
}
