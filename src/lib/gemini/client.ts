import "server-only";

import { GoogleGenAI } from "@google/genai";
import {
  CHAT_GENERATION_TIMEOUT_RETRY_MIN_REMAINING_MS,
  CHAT_GENERATION_TRANSIENT_RETRY_MIN_REMAINING_MS,
} from "@/lib/chat/constants";
import {
  EMBEDDING_BATCH_TIMEOUT_MS,
  MAX_EMBEDDING_RETRIES_PER_BATCH,
} from "@/lib/documents/constants";
import {
  GeminiConfigurationError,
  requireGeminiApiKey,
} from "@/lib/gemini/env";
import {
  buildGeminiDiagnosticLog,
  classifyGeminiApiError,
  computeRetryBackoffMs,
  GeminiEmbeddingError,
  type GeminiOperationType,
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

function delay(ms: number, abortSignal?: AbortSignal): Promise<void> {
  if (ms <= 0 || abortSignal?.aborted) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };

    const timer = setTimeout(() => {
      abortSignal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    abortSignal?.addEventListener("abort", onAbort, { once: true });
  });
}

function throwIfAborted(
  abortSignal: AbortSignal | undefined,
  opType: GeminiOperationType,
  modelName: string,
  attemptNumber: number,
  deadlineMs: number,
): void {
  if (!abortSignal?.aborted) {
    return;
  }

  const abortClassified = classifyGeminiApiError(
    abortSignal.reason ?? new DOMException("Aborted", "AbortError"),
    opType,
  );
  console.error(
    "[Gemini]",
    JSON.stringify(
      buildGeminiDiagnosticLog({
        operation: opType,
        model: modelName,
        attempt: attemptNumber,
        durationMs: 0,
        rawError: abortSignal.reason ?? abortClassified,
        classifiedError: abortClassified,
        configuredTimeoutMs: null,
        remainingDeadlineMs: Math.max(0, deadlineMs - Date.now()),
        overrideCauseCode: "CLIENT_ABORTED",
      }),
    ),
  );
  throw abortClassified;
}

export async function runGeminiWithRetries<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: {
    readonly deadlineMs: number;
    readonly maxRetries?: number;
    readonly requestTimeoutMs?: number;
    readonly minTimeoutRetryRemainingMs?: number;
    readonly minTransientRetryRemainingMs?: number;
    readonly timeoutMessage?: string;
    readonly exhaustionMessage?: string;
    readonly abortSignal?: AbortSignal;
    readonly operationType?: GeminiOperationType;
    readonly model?: string;
  },
): Promise<T> {
  const maxRetries = options.maxRetries ?? MAX_EMBEDDING_RETRIES_PER_BATCH;
  const maxRequestTimeoutMs =
    options.requestTimeoutMs ?? EMBEDDING_BATCH_TIMEOUT_MS;
  const opType: GeminiOperationType = options.operationType ?? "embedding";
  const modelName = options.model ?? "unknown";
  const minTimeoutRetryRemainingMs =
    options.minTimeoutRetryRemainingMs ??
    (opType === "generation"
      ? CHAT_GENERATION_TIMEOUT_RETRY_MIN_REMAINING_MS
      : 1_000);
  const minTransientRetryRemainingMs =
    options.minTransientRetryRemainingMs ??
    (opType === "generation"
      ? CHAT_GENERATION_TRANSIENT_RETRY_MIN_REMAINING_MS
      : 1_000);

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const attemptNumber = attempt + 1;

    throwIfAborted(
      options.abortSignal,
      opType,
      modelName,
      attemptNumber,
      options.deadlineMs,
    );

    const remainingMs = options.deadlineMs - Date.now();
    if (remainingMs <= 500) {
      const budgetError = new GeminiEmbeddingError({
        code: "TIMEOUT",
        message:
          options.timeoutMessage ??
          (opType === "generation"
            ? "Gemini response generation timed out. Please retry."
            : "Embedding batch processing ran out of time budget. Please retry to resume."),
        retryable: true,
        httpStatus: 504,
      });
      console.error(
        "[Gemini]",
        JSON.stringify(
          buildGeminiDiagnosticLog({
            operation: opType,
            model: modelName,
            attempt: attemptNumber,
            durationMs: 0,
            rawError: budgetError,
            classifiedError: budgetError,
            configuredTimeoutMs: null,
            remainingDeadlineMs: Math.max(0, remainingMs),
            overrideCauseCode: "DEADLINE_EXCEEDED",
          }),
        ),
      );
      throw budgetError;
    }

    const requestTimeoutMs = Math.min(maxRequestTimeoutMs, remainingMs);
    const timeoutClampedByDeadline = remainingMs < maxRequestTimeoutMs;
    const timeoutSignal = AbortSignal.timeout(requestTimeoutMs);
    const signal = options.abortSignal
      ? AbortSignal.any([timeoutSignal, options.abortSignal])
      : timeoutSignal;

    const attemptStartMs = Date.now();
    try {
      return await operation(signal);
    } catch (error) {
      const durationMs = Date.now() - attemptStartMs;
      const classified = classifyGeminiApiError(error, opType);
      const remainingDeadlineAfterAttemptMs = Math.max(
        0,
        options.deadlineMs - Date.now(),
      );

      const overrideCauseCode = options.abortSignal?.aborted
        ? "CLIENT_ABORTED"
        : timeoutSignal.aborted
          ? timeoutClampedByDeadline
            ? "DEADLINE_EXCEEDED"
            : "ATTEMPT_TIMEOUT"
          : undefined;

      console.error(
        "[Gemini]",
        JSON.stringify(
          buildGeminiDiagnosticLog({
            operation: opType,
            model: modelName,
            attempt: attemptNumber,
            durationMs,
            rawError: error,
            classifiedError: classified,
            configuredTimeoutMs: requestTimeoutMs,
            remainingDeadlineMs: remainingDeadlineAfterAttemptMs,
            overrideCauseCode,
          }),
        ),
      );

      if (
        options.abortSignal?.aborted ||
        !classified.retryable ||
        attempt >= maxRetries
      ) {
        throw classified;
      }

      const waitMs = computeRetryBackoffMs(attempt, classified.retryAfterMs);
      const remainingAfterWaitMs = options.deadlineMs - (Date.now() + waitMs);
      const requiredRemainingMs =
        classified.code === "TIMEOUT" || timeoutSignal.aborted
          ? minTimeoutRetryRemainingMs
          : minTransientRetryRemainingMs;

      if (remainingAfterWaitMs < requiredRemainingMs) {
        throw classified;
      }

      await delay(waitMs, options.abortSignal);
      throwIfAborted(
        options.abortSignal,
        opType,
        modelName,
        attemptNumber + 1,
        options.deadlineMs,
      );
    }
  }

  throw new GeminiEmbeddingError({
    code: "TRANSIENT_API_ERROR",
    message:
      options.exhaustionMessage ??
      (opType === "generation"
        ? "Failed to generate a Gemini response after retries. Please try again."
        : "Failed to complete Gemini embedding request after retries."),
    retryable: true,
    httpStatus: 502,
  });
}
