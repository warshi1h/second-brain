import "server-only";

import { GEMINI_EMBEDDING_DIMENSIONS } from "@/lib/gemini/constants";
import { embedSearchQuery } from "@/lib/gemini/embeddings";
import {
  classifySearchEmbeddingError,
  classifySearchRpcError,
  formatPgVectorLiteral,
  mapMatchDocumentChunksRow,
} from "@/lib/search/rpc";
import { validateSearchRequest } from "@/lib/search/validation";
import { getAuthenticatedContext } from "@/services/documents/queries";
import type {
  MatchDocumentChunksRpcRow,
  SearchErrorCode,
  SearchRequestInput,
  SearchResponse,
} from "@/types/search";

export type SearchServiceResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: SearchErrorCode;
      readonly error: string;
    };

export type AuthenticatedSearchContext = NonNullable<
  Awaited<ReturnType<typeof getAuthenticatedContext>>
>;

/**
 * Executes authenticated semantic similarity search across the signed-in user's
 * ready document chunks using Gemini query embeddings and `match_document_chunks`.
 */
export async function searchUserDocuments(
  input: SearchRequestInput,
  options?: {
    readonly context?: AuthenticatedSearchContext | null;
    readonly deadlineMs?: number;
    readonly abortSignal?: AbortSignal;
  },
): Promise<SearchServiceResult<SearchResponse>> {
  const context =
    options?.context === undefined
      ? await getAuthenticatedContext()
      : options.context;
  if (!context) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "You must be signed in to search your documents.",
    };
  }

  const validated = validateSearchRequest(input);
  if (!validated.ok) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_REQUEST",
      error: validated.error,
    };
  }

  const { query, matchThreshold, matchCount, sourceTypes } = validated.data;

  let queryVector: number[];
  try {
    queryVector = await embedSearchQuery(query, {
      deadlineMs: options?.deadlineMs,
      abortSignal: options?.abortSignal,
    });
  } catch (error) {
    const failure = classifySearchEmbeddingError(error);
    return {
      ok: false,
      status: failure.status,
      code: failure.code,
      error: failure.error,
    };
  }

  let vectorLiteral: string;
  try {
    vectorLiteral = formatPgVectorLiteral(
      queryVector,
      GEMINI_EMBEDDING_DIMENSIONS,
    );
  } catch {
    return {
      ok: false,
      status: 502,
      code: "EMBEDDING_UNAVAILABLE",
      error: "Failed to serialize query embedding vector.",
    };
  }

  const { data, error } = await context.supabase.rpc("match_document_chunks", {
    p_query_embedding: vectorLiteral,
    p_match_threshold: matchThreshold,
    p_match_count: matchCount,
    p_source_types: sourceTypes ? [...sourceTypes] : null,
  });

  if (error) {
    const failure = classifySearchRpcError(error);
    return {
      ok: false,
      status: failure.status,
      code: failure.code,
      error: failure.error,
    };
  }

  if (data !== null && !Array.isArray(data)) {
    return {
      ok: false,
      status: 500,
      code: "SEARCH_FAILED",
      error: "Unexpected response from semantic search service.",
    };
  }

  const rows = (data ?? []) as MatchDocumentChunksRpcRow[];
  const matches = rows.map(mapMatchDocumentChunksRow);

  return {
    ok: true,
    data: {
      query,
      matchThreshold,
      matchCount,
      sourceTypes,
      totalMatches: matches.length,
      matches,
    },
  };
}
