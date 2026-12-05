import "server-only";

import { GoogleGenAI, type Content } from "@google/genai";
import {
  EMBEDDING_BATCH_TIMEOUT_MS,
  MAX_EMBEDDING_RETRIES_PER_BATCH,
} from "@/lib/documents/constants";
import {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
  GEMINI_EMBEDDING_SAFE_CHUNK_TOKENS,
} from "@/lib/gemini/constants";
import {
  GeminiConfigurationError,
  requireGeminiApiKey,
} from "@/lib/gemini/env";
import {
  classifyGeminiApiError,
  computeRetryBackoffMs,
  GeminiEmbeddingError,
  validateAndNormalizeEmbeddingVector,
} from "@/lib/gemini/validation";

function createGeminiClient(): GoogleGenAI {
  try {
    const apiKey = requireGeminiApiKey();
    return new GoogleGenAI({ apiKey });
  } catch (error) {
    if (error instanceof GeminiConfigurationError) {
      throw new GeminiEmbeddingError({
        code: "MISSING_API_KEY",
        message: error.message,
        retryable: false,
        httpStatus: 503,
      });
    }
    throw error;
  }
}

function buildContentItems(prompts: readonly string[]): Content[] {
  return prompts.map((text) => ({
    parts: [{ text }],
  }));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function runWithRetries<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: {
    readonly deadlineMs: number;
    readonly maxRetries?: number;
  },
): Promise<T> {
  const maxRetries = options.maxRetries ?? MAX_EMBEDDING_RETRIES_PER_BATCH;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const remainingMs = options.deadlineMs - Date.now();
    if (remainingMs <= 500) {
      throw new GeminiEmbeddingError({
        code: "TIMEOUT",
        message: "Embedding batch processing ran out of time budget. Please retry to resume.",
        retryable: true,
        httpStatus: 504,
      });
    }

    const requestTimeoutMs = Math.min(EMBEDDING_BATCH_TIMEOUT_MS, remainingMs);
    const signal = AbortSignal.timeout(requestTimeoutMs);

    try {
      return await operation(signal);
    } catch (error) {
      const classified = classifyGeminiApiError(error);
      if (!classified.retryable || attempt >= maxRetries) {
        throw classified;
      }

      const waitMs = computeRetryBackoffMs(attempt, classified.retryAfterMs);
      if (Date.now() + waitMs + 1_000 >= options.deadlineMs) {
        throw classified;
      }

      await delay(waitMs);
    }
  }

  throw new GeminiEmbeddingError({
    code: "TRANSIENT_API_ERROR",
    message: "Failed to complete Gemini embedding request after retries.",
    retryable: true,
    httpStatus: 502,
  });
}

/**
 * Validates that every prompt in a batch fits cleanly under `gemini-embedding-2`'s
 * 8,192-token input limit using the official `countTokens` API.
 */
export async function validateBatchTokenCounts(
  prompts: readonly string[],
  options: { readonly deadlineMs: number },
): Promise<void> {
  if (prompts.length === 0) {
    return;
  }

  const ai = createGeminiClient();
  const contents = buildContentItems(prompts);

  const batchCountResponse = await runWithRetries(
    (abortSignal) =>
      ai.models.countTokens({
        model: GEMINI_EMBEDDING_MODEL,
        contents,
        config: { abortSignal },
      }),
    options,
  );

  const batchTotalTokens = batchCountResponse.totalTokens ?? 0;
  if (batchTotalTokens <= GEMINI_EMBEDDING_SAFE_CHUNK_TOKENS) {
    return;
  }

  // Fallback to per-item token verification only if the whole batch exceeds the single-item safety limit.
  for (let idx = 0; idx < contents.length; idx += 1) {
    const singleResponse = await runWithRetries(
      (abortSignal) =>
        ai.models.countTokens({
          model: GEMINI_EMBEDDING_MODEL,
          contents: contents[idx]!,
          config: { abortSignal },
        }),
      options,
    );

    const itemTokens = singleResponse.totalTokens ?? 0;
    if (itemTokens > GEMINI_EMBEDDING_SAFE_CHUNK_TOKENS) {
      throw new GeminiEmbeddingError({
        code: "TOKEN_LIMIT_EXCEEDED",
        message: `A text chunk (${itemTokens} tokens) exceeds the safe input limit (${GEMINI_EMBEDDING_SAFE_CHUNK_TOKENS} tokens) for ${GEMINI_EMBEDDING_MODEL}.`,
        retryable: false,
        httpStatus: 422,
      });
    }
  }
}

/**
 * Generates separate, ordered 768-dimensional normalized embeddings for an array
 * of formatted chunk prompts using explicit `Content[]` objects on `gemini-embedding-2`.
 */
export async function embedDocumentPromptsBatch(
  prompts: readonly string[],
  options: { readonly deadlineMs: number },
): Promise<number[][]> {
  if (prompts.length === 0) {
    return [];
  }

  await validateBatchTokenCounts(prompts, options);

  const ai = createGeminiClient();
  const contents = buildContentItems(prompts);

  const response = await runWithRetries(
    (abortSignal) =>
      ai.models.embedContent({
        model: GEMINI_EMBEDDING_MODEL,
        contents,
        config: {
          outputDimensionality: GEMINI_EMBEDDING_DIMENSIONS,
          abortSignal,
        },
      }),
    options,
  );

  const rawEmbeddings = response.embeddings;
  if (!Array.isArray(rawEmbeddings) || rawEmbeddings.length !== prompts.length) {
    throw new GeminiEmbeddingError({
      code: "INVALID_RESPONSE",
      message: `Expected ${prompts.length} separate embeddings from ${GEMINI_EMBEDDING_MODEL}, received ${Array.isArray(rawEmbeddings) ? rawEmbeddings.length : 0}.`,
      retryable: false,
      httpStatus: 502,
    });
  }

  return rawEmbeddings.map((entry) =>
    validateAndNormalizeEmbeddingVector(entry?.values, GEMINI_EMBEDDING_DIMENSIONS),
  );
}
