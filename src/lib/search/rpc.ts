import type {
  MatchDocumentChunksRpcRow,
  SearchErrorCode,
  SearchMatch,
  SearchSourceType,
} from "../../types/search";
import { GEMINI_EMBEDDING_DIMENSIONS } from "../gemini/constants";
import { GeminiEmbeddingError } from "../gemini/validation";

export interface SearchFailureDescriptor {
  readonly status: number;
  readonly code: SearchErrorCode;
  readonly error: string;
}

/**
 * Formats a validated 768-dimensional embedding vector into the pgvector text
 * literal accepted by PostgREST RPC parameters (`"[x1,x2,...]"`).
 */
export function formatPgVectorLiteral(
  vector: readonly number[],
  expectedDimensions: number = GEMINI_EMBEDDING_DIMENSIONS,
): string {
  if (vector.length !== expectedDimensions) {
    throw new Error(
      `Expected a ${expectedDimensions}-dimensional vector, received ${vector.length}.`,
    );
  }

  for (let i = 0; i < vector.length; i += 1) {
    const coord = vector[i];
    if (typeof coord !== "number" || !Number.isFinite(coord)) {
      throw new Error("Embedding vector contains a non-finite coordinate.");
    }
  }

  return `[${vector.join(",")}]`;
}

/**
 * Normalizes `public.match_document_chunks.source_type` safely to a known source type.
 */
export function normalizeSearchSourceType(
  sourceType: string | null | undefined,
): SearchSourceType {
  return sourceType === "note" ? "note" : "pdf";
}

/**
 * Maps a single snake_case row from `public.match_document_chunks` to `SearchMatch`.
 */
export function mapMatchDocumentChunksRow(
  row: MatchDocumentChunksRpcRow,
): SearchMatch {
  const similarity = Number.isFinite(row.similarity)
    ? Math.max(0, Math.min(1, row.similarity))
    : 0;
  const sourceType = normalizeSearchSourceType(row.source_type);
  const noteId =
    sourceType === "note" &&
    typeof row.note_id === "string" &&
    row.note_id.trim().length > 0
      ? row.note_id.trim()
      : null;

  return {
    chunkId: row.chunk_id,
    documentId: row.document_id,
    documentTitle: row.document_title,
    fileName: row.file_name,
    sourceType,
    noteId,
    chunkIndex: row.chunk_index,
    pageNumber: row.page_number ?? null,
    content: row.content,
    tokenCount: row.token_count ?? null,
    similarity,
  };
}

/**
 * Maps failures from `embedSearchQuery` into safe HTTP status and `SearchErrorCode`.
 */
export function classifySearchEmbeddingError(
  error: unknown,
): SearchFailureDescriptor {
  if (!(error instanceof GeminiEmbeddingError)) {
    return {
      status: 502,
      code: "EMBEDDING_UNAVAILABLE",
      error: "Failed to embed search query. Please try again.",
    };
  }

  switch (error.code) {
    case "MISSING_API_KEY":
      return {
        status: 503,
        code: "EMBEDDING_UNAVAILABLE",
        error: "Semantic search is currently unavailable on the server.",
      };
    case "AUTH_ERROR":
      return {
        status: 503,
        code: "EMBEDDING_UNAVAILABLE",
        error:
          "Semantic search authentication or permission configuration error.",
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
        error: "Semantic search embedding service is temporarily unavailable.",
      };
    case "TOKEN_LIMIT_EXCEEDED":
      return {
        status: 400,
        code: "INVALID_REQUEST",
        error: error.message,
      };
    case "TRANSIENT_API_ERROR":
    case "INVALID_RESPONSE":
    default:
      return {
        status: 502,
        code: "EMBEDDING_UNAVAILABLE",
        error: "Semantic search embedding service is temporarily unavailable.",
      };
  }
}

/**
 * Maps Postgres / PostgREST errors from `match_document_chunks` to safe HTTP statuses.
 */
export function classifySearchRpcError(error: {
  readonly code?: string | null;
  readonly message?: string | null;
}): SearchFailureDescriptor {
  const sqlState = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();

  if (sqlState === "42501" || message.includes("authentication required")) {
    return {
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  if (sqlState === "22023") {
    return {
      status: 400,
      code: "INVALID_REQUEST",
      error: error.message?.trim() || "Invalid search parameters.",
    };
  }

  if (sqlState === "57014" || message.includes("statement timeout")) {
    return {
      status: 504,
      code: "TIMEOUT",
      error: "Semantic search timed out. Please retry.",
    };
  }

  return {
    status: 500,
    code: "SEARCH_FAILED",
    error: "Failed to search documents. Please try again.",
  };
}
