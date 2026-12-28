import "server-only";

import type { Content } from "@google/genai";
import { createGeminiClient, runGeminiWithRetries } from "@/lib/gemini/client";
import {
  formatQueryEmbeddingPrompt,
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
  GEMINI_EMBEDDING_SAFE_CHUNK_TOKENS,
} from "@/lib/gemini/constants";
import {
  GeminiEmbeddingError,
  validateEmbeddingsResponseBatch,
} from "@/lib/gemini/validation";
import {
  SEARCH_QUERY_EMBEDDING_DEADLINE_MS,
  SEARCH_QUERY_EMBEDDING_TIMEOUT_MS,
  SEARCH_QUERY_MAX_RETRIES,
} from "@/lib/search/constants";
import { validateSearchQuery } from "@/lib/search/validation";

function buildContentItems(prompts: readonly string[]): Content[] {
  return prompts.map((text) => ({
    parts: [{ text }],
  }));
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

  const batchCountResponse = await runGeminiWithRetries(
    (abortSignal) =>
      ai.models.countTokens({
        model: GEMINI_EMBEDDING_MODEL,
        contents,
        config: { abortSignal },
      }),
    {
      ...options,
      operationType: "embedding",
      model: GEMINI_EMBEDDING_MODEL,
    },
  );

  const batchTotalTokens = batchCountResponse.totalTokens ?? 0;
  if (batchTotalTokens <= GEMINI_EMBEDDING_SAFE_CHUNK_TOKENS) {
    return;
  }

  // Fallback to per-item token verification only if the whole batch exceeds the single-item safety limit.
  for (let idx = 0; idx < contents.length; idx += 1) {
    const singleResponse = await runGeminiWithRetries(
      (abortSignal) =>
        ai.models.countTokens({
          model: GEMINI_EMBEDDING_MODEL,
          contents: contents[idx]!,
          config: { abortSignal },
        }),
      {
        ...options,
        operationType: "embedding",
        model: GEMINI_EMBEDDING_MODEL,
      },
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

async function embedPromptsWithGemini(
  prompts: readonly string[],
  options: {
    readonly deadlineMs: number;
    readonly maxRetries?: number;
    readonly requestTimeoutMs?: number;
    readonly timeoutMessage?: string;
    readonly abortSignal?: AbortSignal;
    readonly validateTokens?: boolean;
  },
): Promise<number[][]> {
  if (prompts.length === 0) {
    return [];
  }

  if (options.validateTokens !== false) {
    await validateBatchTokenCounts(prompts, options);
  }

  const ai = createGeminiClient();
  const contents = buildContentItems(prompts);

  const response = await runGeminiWithRetries(
    (abortSignal) =>
      ai.models.embedContent({
        model: GEMINI_EMBEDDING_MODEL,
        contents,
        config: {
          outputDimensionality: GEMINI_EMBEDDING_DIMENSIONS,
          abortSignal,
        },
      }),
    {
      ...options,
      operationType: "embedding",
      model: GEMINI_EMBEDDING_MODEL,
    },
  );

  return validateEmbeddingsResponseBatch(
    response.embeddings,
    prompts.length,
    GEMINI_EMBEDDING_DIMENSIONS,
  );
}

/**
 * Generates separate, ordered 768-dimensional normalized embeddings for an array
 * of formatted chunk prompts using explicit `Content[]` objects on `gemini-embedding-2`.
 */
export async function embedDocumentPromptsBatch(
  prompts: readonly string[],
  options: { readonly deadlineMs: number },
): Promise<number[][]> {
  return embedPromptsWithGemini(prompts, {
    deadlineMs: options.deadlineMs,
    validateTokens: true,
  });
}

/**
 * Generates a single 768-dimensional normalized query embedding for semantic search
 * using the official `task: search result | query: ...` instruction prefix.
 */
export async function embedSearchQuery(
  query: string,
  options?: {
    readonly deadlineMs?: number;
    readonly maxRetries?: number;
    readonly requestTimeoutMs?: number;
    readonly abortSignal?: AbortSignal;
  },
): Promise<number[]> {
  const validated = validateSearchQuery(query);
  if (!validated.ok) {
    throw new GeminiEmbeddingError({
      code: "INVALID_REQUEST",
      message: validated.error,
      retryable: false,
      httpStatus: 400,
    });
  }

  const prompt = formatQueryEmbeddingPrompt(validated.data);
  const deadlineMs =
    options?.deadlineMs ?? Date.now() + SEARCH_QUERY_EMBEDDING_DEADLINE_MS;

  const embeddings = await embedPromptsWithGemini([prompt], {
    deadlineMs,
    maxRetries: options?.maxRetries ?? SEARCH_QUERY_MAX_RETRIES,
    requestTimeoutMs:
      options?.requestTimeoutMs ?? SEARCH_QUERY_EMBEDDING_TIMEOUT_MS,
    timeoutMessage: "Search query embedding timed out. Please retry.",
    abortSignal: options?.abortSignal,
    validateTokens: false,
  });

  const vector = embeddings[0];
  if (!vector) {
    throw new GeminiEmbeddingError({
      code: "INVALID_RESPONSE",
      message: `Expected 1 embedding from ${GEMINI_EMBEDDING_MODEL} for search query.`,
      retryable: false,
      httpStatus: 502,
    });
  }

  return vector;
}
