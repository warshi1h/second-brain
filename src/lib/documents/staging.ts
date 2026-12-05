import type { DocumentChunkItem } from "./chunk";

/**
 * Computes the sorted list of missing chunk indices `[0..totalChunks-1]` that
 * are not yet staged under the active/adopted attempt.
 */
export function selectMissingChunkIndices(
  totalChunks: number,
  stagedIndices: readonly number[],
): number[] {
  if (!Number.isInteger(totalChunks) || totalChunks < 1) {
    return [];
  }

  const stagedSet = new Set<number>(stagedIndices);
  const missing: number[] = [];

  for (let index = 0; index < totalChunks; index += 1) {
    if (!stagedSet.has(index)) {
      missing.push(index);
    }
  }

  return missing;
}

/**
 * Splits a list of chunk indices into fixed-size batches, capped at `maxBatches`
 * for the current serverless execution slice.
 */
export function takeNextEmbeddingBatches(
  missingIndices: readonly number[],
  batchSize: number,
  maxBatches: number,
): number[][] {
  if (batchSize < 1 || maxBatches < 1 || missingIndices.length === 0) {
    return [];
  }

  const batches: number[][] = [];
  const sliceLimit = Math.min(missingIndices.length, batchSize * maxBatches);

  for (let offset = 0; offset < sliceLimit; offset += batchSize) {
    batches.push(missingIndices.slice(offset, offset + batchSize));
  }

  return batches;
}

export interface StagedChunkPayload {
  readonly chunk_index: number;
  readonly page_number: number;
  readonly content: string;
  readonly token_count: number;
  readonly embedding: readonly number[];
}

export function buildStagedChunkPayloads(
  allChunks: readonly DocumentChunkItem[],
  batchIndices: readonly number[],
  vectors: readonly (readonly number[])[],
): StagedChunkPayload[] {
  if (batchIndices.length !== vectors.length) {
    throw new Error(
      `Batch size mismatch: ${batchIndices.length} chunk indices vs ${vectors.length} vectors.`,
    );
  }

  return batchIndices.map((chunkIndex, idx) => {
    const chunk = allChunks[chunkIndex];
    const embedding = vectors[idx];

    if (!chunk || !embedding) {
      throw new Error(`Missing chunk or embedding at batch position ${idx}.`);
    }

    return {
      chunk_index: chunk.chunkIndex,
      page_number: chunk.pageNumber,
      content: chunk.content,
      token_count: chunk.tokenCount,
      embedding,
    };
  });
}

export function isStaleAttemptRpcError(message: string | undefined): boolean {
  const normalized = (message ?? "").toLowerCase();
  return (
    normalized.includes("stale") ||
    normalized.includes("invalid embedding attempt") ||
    normalized.includes("changed unexpectedly")
  );
}

export function isConcurrentLockRpcError(
  code: string | undefined,
  message: string | undefined,
): boolean {
  const normalized = (message ?? "").toLowerCase();
  return (
    code === "55P03" ||
    normalized.includes("already being generated") ||
    normalized.includes("finish extraction")
  );
}
