"use client";

export interface EmbeddingProgressUpdate {
  readonly processedChunks: number;
  readonly totalChunks: number;
}

export type EmbedClientResult =
  | {
      readonly ok: true;
      readonly processedChunks: number;
      readonly totalChunks: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly status?: number;
      readonly aborted?: boolean;
    };

// Client-side per-document lock guaranteeing serialized slice requests from this tab.
// PostgreSQL fencing (`embedding_attempt_id`) remains the authoritative guard.
const activeEmbeddingDocIds = new Set<string>();

export async function runSerializedDocumentEmbedding(
  documentId: string,
  options: {
    readonly force?: boolean;
    readonly signal?: AbortSignal;
    readonly onProgress?: (progress: EmbeddingProgressUpdate) => void;
    readonly onSliceComplete?: () => void;
  } = {},
): Promise<EmbedClientResult> {
  if (options.signal?.aborted) {
    return {
      ok: false,
      error: "Embedding request was canceled.",
      aborted: true,
    };
  }

  if (activeEmbeddingDocIds.has(documentId)) {
    return {
      ok: false,
      error: "Embeddings are already being generated for this document.",
    };
  }

  activeEmbeddingDocIds.add(documentId);

  try {
    let attemptId: string | undefined;
    let forceNext = Boolean(options.force);
    let lastProcessed = 0;
    let lastTotal = 0;

    while (true) {
      if (options.signal?.aborted) {
        return {
          ok: false,
          error: "Embedding request was canceled.",
          aborted: true,
        };
      }

      const response = await fetch(
        `/api/documents/${encodeURIComponent(documentId)}/embed`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(attemptId ? { attemptId } : {}),
            ...(forceNext ? { force: true } : {}),
          }),
          signal: options.signal,
        },
      );

      forceNext = false;

      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        embedding?: {
          done?: boolean;
          attemptId?: string | null;
          processedChunks?: number;
          totalChunks?: number;
        };
      } | null;

      if (response.status === 401) {
        return {
          ok: false,
          status: 401,
          error: "Your session has expired. Please sign in again.",
        };
      }

      if (!response.ok || !payload?.embedding) {
        return {
          ok: false,
          status: response.status,
          error:
            payload?.error ??
            "Failed to generate embeddings for this document.",
        };
      }

      lastProcessed = payload.embedding.processedChunks ?? lastProcessed;
      lastTotal = payload.embedding.totalChunks ?? lastTotal;

      options.onProgress?.({
        processedChunks: lastProcessed,
        totalChunks: lastTotal,
      });

      if (payload.embedding.done) {
        return {
          ok: true,
          processedChunks: lastProcessed,
          totalChunks: lastTotal,
        };
      }

      if (!payload.embedding.attemptId) {
        return {
          ok: false,
          error: "Incomplete embedding response: missing continuation attempt ID.",
        };
      }

      attemptId = payload.embedding.attemptId;
      options.onSliceComplete?.();
    }
  } catch (error) {
    if (
      options.signal?.aborted ||
      (error instanceof DOMException && error.name === "AbortError")
    ) {
      return {
        ok: false,
        error: "Embedding request was canceled.",
        aborted: true,
      };
    }

    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Network error while generating embeddings. Please retry.",
    };
  } finally {
    activeEmbeddingDocIds.delete(documentId);
  }
}
