export type SearchSourceType = "pdf" | "note";

export type SearchErrorCode =
  | "UNAUTHORIZED"
  | "INVALID_REQUEST"
  | "EMBEDDING_UNAVAILABLE"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "SEARCH_FAILED";

export interface SearchRequestInput {
  readonly query: unknown;
  readonly matchThreshold?: unknown;
  readonly matchCount?: unknown;
  readonly sourceTypes?: unknown;
}

export interface ValidatedSearchParams {
  readonly query: string;
  readonly matchThreshold: number;
  readonly matchCount: number;
  readonly sourceTypes: readonly SearchSourceType[] | null;
}

export interface SearchMatch {
  readonly chunkId: string;
  readonly documentId: string;
  readonly documentTitle: string;
  readonly fileName: string;
  readonly sourceType: SearchSourceType;
  readonly noteId: string | null;
  readonly chunkIndex: number;
  readonly pageNumber: number | null;
  readonly content: string;
  readonly tokenCount: number | null;
  readonly similarity: number;
}

export interface SearchResponse {
  readonly query: string;
  readonly matchThreshold: number;
  readonly matchCount: number;
  readonly sourceTypes: readonly SearchSourceType[] | null;
  readonly totalMatches: number;
  readonly matches: readonly SearchMatch[];
}

export interface MatchDocumentChunksRpcRow {
  readonly chunk_id: string;
  readonly document_id: string;
  readonly document_title: string;
  readonly file_name: string;
  readonly source_type?: string | null;
  readonly note_id?: string | null;
  readonly chunk_index: number;
  readonly page_number: number | null;
  readonly content: string;
  readonly token_count: number | null;
  readonly similarity: number;
}
