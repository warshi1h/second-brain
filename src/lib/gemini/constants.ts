export const GEMINI_EMBEDDING_MODEL = "gemini-embedding-2" as const;

export const GEMINI_EMBEDDING_DIMENSIONS = 768 as const;

export const GEMINI_EMBEDDING_MAX_INPUT_TOKENS = 8_192 as const;

/** Safe per-chunk ceiling leaving margin below the 8,192-token limit */
export const GEMINI_EMBEDDING_SAFE_CHUNK_TOKENS = 7_800 as const;

export const GEMINI_CHAT_DEFAULT_MODEL = "gemini-3.8-flash" as const;

/**
 * Official prompt instruction format for `gemini-embedding-2` document indexing.
 */
export function formatDocumentEmbeddingPrompt(
  title: string | null | undefined,
  content: string,
): string {
  const safeTitle = title?.trim() || "none";
  return `title: ${safeTitle} | text: ${content}`;
}

/**
 * Official prompt instruction format for future `gemini-embedding-2` query retrieval.
 */
export function formatQueryEmbeddingPrompt(query: string): string {
  return `task: search result | query: ${query.trim()}`;
}
