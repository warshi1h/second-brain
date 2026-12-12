export const SEARCH_QUERY_MIN_LENGTH = 2 as const;

export const SEARCH_QUERY_MAX_LENGTH = 500 as const;

export const SEARCH_SOURCE_TYPES = ["pdf", "note"] as const;

/** Default cosine similarity threshold (`public.match_document_chunks` DEFAULT 0.45) */
export const SEARCH_DEFAULT_MATCH_THRESHOLD = 0.45 as const;

export const SEARCH_MIN_MATCH_THRESHOLD = 0.0 as const;

export const SEARCH_MAX_MATCH_THRESHOLD = 1.0 as const;

/** Default number of matching chunks returned (`public.match_document_chunks` DEFAULT 8) */
export const SEARCH_DEFAULT_MATCH_COUNT = 8 as const;

export const SEARCH_MIN_MATCH_COUNT = 1 as const;

export const SEARCH_MAX_MATCH_COUNT = 25 as const;

/** Per-attempt network/API timeout for interactive query embeddings (ms) */
export const SEARCH_QUERY_EMBEDDING_TIMEOUT_MS = 10_000 as const;

/** Overall retry deadline budget for interactive query embeddings (ms) */
export const SEARCH_QUERY_EMBEDDING_DEADLINE_MS = 18_000 as const;

/** Maximum retries for transient Gemini query embedding errors */
export const SEARCH_QUERY_MAX_RETRIES = 1 as const;
