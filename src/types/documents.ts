export type DocumentStatus = "uploading" | "processing" | "ready" | "failed";

export type EmbeddingStatus = "pending" | "processing" | "ready" | "failed";

export interface DocumentRecord {
  readonly id: string;
  readonly title: string;
  readonly fileName: string;
  readonly filePath: string;
  readonly mimeType: string;
  readonly fileSize: number;
  readonly pageCount: number | null;
  readonly status: DocumentStatus;
  readonly errorMessage: string | null;
  readonly chunkCount: number | null;
  readonly embeddingStatus: EmbeddingStatus;
  readonly embeddingError: string | null;
  readonly embeddingTotalChunks: number | null;
  readonly embeddedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PreparedUpload {
  readonly documentId: string;
  readonly filePath: string;
  readonly signedUrl: string;
  readonly token: string;
}
