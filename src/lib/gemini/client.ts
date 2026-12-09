import "server-only";

import { GoogleGenAI } from "@google/genai";
import {
  EMBEDDING_BATCH_TIMEOUT_MS,
  MAX_EMBEDDING_RETRIES_PER_BATCH,
} from "@/lib/documents/constants";
import {
  GeminiConfigurationError,
  requireGeminiApiKey,
} from "@/lib/gemini/env";
import {
  classifyGeminiApiError,
  computeRetryBackoffMs,
  GeminiEmbeddingError,
} from "@/lib/gemini/validation";

export function createGeminiClient(): GoogleGenAI {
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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function runGeminiWithRetries<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: {
    readonly deadlineMs: number;
    readonly maxRetries?: number;
    readonly requestTimeoutMs?: number;
    readonly timeoutMessage?: string;
    readonly exhaustionMessage?: string;
    readonly abortSignal?: AbortSignal;
  },
): Promise<T> {
  const maxRetries = options.maxRetries ?? MAX_EMBEDDING_RETRIES_PER_BATCH;
  const maxRequestTimeoutMs =
    options.requestTimeoutMs ?? EMBEDDING_BATCH_TIMEOUT_MS;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (options.abortSignal?.aborted) {
      throw classifyGeminiApiError(
        options.abortSignal.reason ?? new DOMException("Aborted", "AbortError"),
      );
    }

    const remainingMs = options.deadlineMs - Date.now();
    if (remainingMs <= 500) {
      throw new GeminiEmbeddingError({
        code: "TIMEOUT",
        message:
          options.timeoutMessage ??
          "Embedding batch processing ran out of time budget. Please retry to resume.",
        retryable: true,
        httpStatus: 504,
      });
    }

    const requestTimeoutMs = Math.min(maxRequestTimeoutMs, remainingMs);
    const timeoutSignal = AbortSignal.timeout(requestTimeoutMs);
    const signal = options.abortSignal
      ? AbortSignal.any([timeoutSignal, options.abortSignal])
      : timeoutSignal;

    try {
      return await operation(signal);
    } catch (error) {
      const classified = classifyGeminiApiError(error);
      if (
        options.abortSignal?.aborted ||
        !classified.retryable ||
        attempt >= maxRetries
      ) {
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
    message:
      options.exhaustionMessage ??
      "Failed to complete Gemini embedding request after retries.",
    retryable: true,
    httpStatus: 502,
  });
}
