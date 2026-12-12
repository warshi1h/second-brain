import "server-only";

import {
  formatDocumentEmbeddingPrompt,
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
} from "@/lib/gemini/constants";
import { embedDocumentPromptsBatch } from "@/lib/gemini/embeddings";
import { GeminiEmbeddingError } from "@/lib/gemini/validation";
import {
  NOTE_EMBEDDING_SLICE_BUDGET_MS,
} from "@/lib/notes/constants";
import { partitionNoteChunksIntoBatches } from "@/lib/notes/rpc";
import { validateNoteEmbeddingBatchSize } from "@/lib/notes/validation";
import type { NoteChunkItem } from "@/types/notes";

export interface EmbedNoteBatchesResult {
  readonly vectors: number[][];
  readonly model: string;
  readonly dimensions: number;
}

/**
 * Embeds all chunks of a note sequentially in batches of 15 using the shared
 * Gemini embedding client, retry loop, and token validation while enforcing
 * one overall deadline across the entire operation.
 */
export async function embedNoteChunksInBatches(
  title: string,
  chunks: readonly NoteChunkItem[],
  options?: {
    readonly deadlineMs?: number;
    readonly batchSize?: number;
  },
): Promise<EmbedNoteBatchesResult> {
  const batchSizeResult = validateNoteEmbeddingBatchSize(options?.batchSize);
  if (!batchSizeResult.ok) {
    throw new GeminiEmbeddingError({
      code: "INVALID_REQUEST",
      message: batchSizeResult.error,
      retryable: false,
      httpStatus: 400,
    });
  }

  if (chunks.length === 0) {
    return {
      vectors: [],
      model: GEMINI_EMBEDDING_MODEL,
      dimensions: GEMINI_EMBEDDING_DIMENSIONS,
    };
  }

  const deadlineMs =
    options?.deadlineMs ?? Date.now() + NOTE_EMBEDDING_SLICE_BUDGET_MS;
  const batches = partitionNoteChunksIntoBatches(chunks, batchSizeResult.data);
  const vectors: number[][] = [];

  for (const batch of batches) {
    if (Date.now() + 500 >= deadlineMs) {
      throw new GeminiEmbeddingError({
        code: "TIMEOUT",
        message: "Note embedding request timed out. Please retry.",
        retryable: true,
        httpStatus: 504,
      });
    }

    const prompts = batch.map((chunk) =>
      formatDocumentEmbeddingPrompt(title, chunk.content),
    );

    const batchVectors = await embedDocumentPromptsBatch(prompts, {
      deadlineMs,
    });

    vectors.push(...batchVectors);
  }

  if (vectors.length !== chunks.length) {
    throw new GeminiEmbeddingError({
      code: "INVALID_RESPONSE",
      message: `Expected ${chunks.length} note chunk embeddings, received ${vectors.length}.`,
      retryable: false,
      httpStatus: 502,
    });
  }

  return {
    vectors,
    model: GEMINI_EMBEDDING_MODEL,
    dimensions: GEMINI_EMBEDDING_DIMENSIONS,
  };
}
