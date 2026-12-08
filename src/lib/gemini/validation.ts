import {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
} from "./constants";

const UNIT_NORM_TOLERANCE = 1e-3;

export type GeminiEmbeddingErrorCode =
  | "MISSING_API_KEY"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "TRANSIENT_API_ERROR"
  | "INVALID_REQUEST"
  | "TOKEN_LIMIT_EXCEEDED"
  | "INVALID_RESPONSE";

export class GeminiEmbeddingError extends Error {
  readonly code: GeminiEmbeddingErrorCode;
  readonly retryable: boolean;
  readonly httpStatus: number;
  readonly retryAfterMs: number | null;

  constructor(options: {
    readonly code: GeminiEmbeddingErrorCode;
    readonly message: string;
    readonly retryable: boolean;
    readonly httpStatus: number;
    readonly retryAfterMs?: number | null;
  }) {
    super(options.message);
    this.name = "GeminiEmbeddingError";
    this.code = options.code;
    this.retryable = options.retryable;
    this.httpStatus = options.httpStatus;
    this.retryAfterMs = options.retryAfterMs ?? null;
  }
}

export function computeVectorL2Norm(values: readonly number[]): number {
  let sumSquares = 0;
  for (let i = 0; i < values.length; i += 1) {
    const val = values[i]!;
    sumSquares += val * val;
  }
  return Math.sqrt(sumSquares);
}

/**
 * Validates dimensionality (`768`), finite coordinates, and unit L2 normalization
 * for `gemini-embedding-2` output vectors. Normalizes defensively if outside
 * floating-point tolerance.
 */
export function validateAndNormalizeEmbeddingVector(
  values: unknown,
  expectedDimensions: number = GEMINI_EMBEDDING_DIMENSIONS,
): number[] {
  if (!Array.isArray(values) || values.length !== expectedDimensions) {
    throw new GeminiEmbeddingError({
      code: "INVALID_RESPONSE",
      message: `Expected a ${expectedDimensions}-dimensional embedding vector, received ${Array.isArray(values) ? values.length : typeof values}.`,
      retryable: false,
      httpStatus: 502,
    });
  }

  const parsed = new Array<number>(expectedDimensions);
  let sumSquares = 0;

  for (let i = 0; i < expectedDimensions; i += 1) {
    const coord = values[i];
    if (typeof coord !== "number" || !Number.isFinite(coord)) {
      throw new GeminiEmbeddingError({
        code: "INVALID_RESPONSE",
        message: "Received non-finite embedding coordinate from Gemini.",
        retryable: false,
        httpStatus: 502,
      });
    }
    parsed[i] = coord;
    sumSquares += coord * coord;
  }

  const norm = Math.sqrt(sumSquares);
  if (!Number.isFinite(norm) || norm <= 0) {
    throw new GeminiEmbeddingError({
      code: "INVALID_RESPONSE",
      message: "Received zero-norm embedding vector from Gemini.",
      retryable: false,
      httpStatus: 502,
    });
  }

  if (Math.abs(norm - 1) <= UNIT_NORM_TOLERANCE) {
    return parsed;
  }

  return parsed.map((val) => val / norm);
}

/**
 * Validates that Gemini returned the exact expected number of embeddings and
 * normalizes each embedding vector to unit L2 length.
 */
export function validateEmbeddingsResponseBatch(
  rawEmbeddings:
    | readonly ({ readonly values?: unknown } | null | undefined)[]
    | null
    | undefined,
  expectedCount: number,
  expectedDimensions: number = GEMINI_EMBEDDING_DIMENSIONS,
): number[][] {
  if (!Array.isArray(rawEmbeddings) || rawEmbeddings.length !== expectedCount) {
    throw new GeminiEmbeddingError({
      code: "INVALID_RESPONSE",
      message: `Expected ${expectedCount} separate embedding${expectedCount === 1 ? "" : "s"} from ${GEMINI_EMBEDDING_MODEL}, received ${Array.isArray(rawEmbeddings) ? rawEmbeddings.length : 0}.`,
      retryable: false,
      httpStatus: 502,
    });
  }

  return rawEmbeddings.map((entry) =>
    validateAndNormalizeEmbeddingVector(entry?.values, expectedDimensions),
  );
}

function extractErrorStatusCode(error: unknown): number | null {
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const candidate = error as { status?: unknown; statusCode?: unknown };
  if (typeof candidate.status === "number") {
    return candidate.status;
  }
  if (typeof candidate.statusCode === "number") {
    return candidate.statusCode;
  }
  return null;
}

export function classifyGeminiApiError(error: unknown): GeminiEmbeddingError {
  if (error instanceof GeminiEmbeddingError) {
    return error;
  }

  const status = extractErrorStatusCode(error);
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  const normalized = `${name} ${message}`.toLowerCase();

  if (
    name === "AbortError" ||
    name === "TimeoutError" ||
    normalized.includes("timed out") ||
    normalized.includes("timeout")
  ) {
    return new GeminiEmbeddingError({
      code: "TIMEOUT",
      message: "Gemini embedding request timed out. Please retry.",
      retryable: true,
      httpStatus: 504,
    });
  }

  if (status === 429 || normalized.includes("rate limit") || normalized.includes("resource_exhausted")) {
    return new GeminiEmbeddingError({
      code: "RATE_LIMITED",
      message: "Gemini embedding rate limit reached. Please retry in a moment.",
      retryable: true,
      httpStatus: 429,
      retryAfterMs: 2_000,
    });
  }

  if (status === 401 || status === 403 || normalized.includes("api key") || normalized.includes("permission")) {
    return new GeminiEmbeddingError({
      code: "INVALID_REQUEST",
      message: "Gemini API credentials or permissions are invalid.",
      retryable: false,
      httpStatus: 502,
    });
  }

  if (status === 400 || status === 404 || normalized.includes("invalid_argument")) {
    return new GeminiEmbeddingError({
      code: "INVALID_REQUEST",
      message: "Gemini rejected the embedding request payload or model configuration.",
      retryable: false,
      httpStatus: 422,
    });
  }

  if (
    (status !== null && status >= 500) ||
    normalized.includes("fetch failed") ||
    normalized.includes("econnreset") ||
    normalized.includes("network")
  ) {
    return new GeminiEmbeddingError({
      code: "TRANSIENT_API_ERROR",
      message: "Gemini embedding service is temporarily unavailable. Please retry.",
      retryable: true,
      httpStatus: 502,
    });
  }

  return new GeminiEmbeddingError({
    code: "TRANSIENT_API_ERROR",
    message: "Failed to generate embeddings from Gemini.",
    retryable: false,
    httpStatus: 502,
  });
}

export function computeRetryBackoffMs(
  attemptNumber: number,
  retryAfterMs: number | null = null,
  randomFactor = Math.random(),
): number {
  const baseMs = Math.min(8_000, 600 * 2 ** Math.max(0, attemptNumber));
  const jitterMs = Math.round(randomFactor * 400);
  const computed = baseMs + jitterMs;
  return retryAfterMs !== null ? Math.max(computed, retryAfterMs) : computed;
}
