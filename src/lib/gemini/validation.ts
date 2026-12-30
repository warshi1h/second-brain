import {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
} from "./constants";

const UNIT_NORM_TOLERANCE = 1e-3;

export type GeminiEmbeddingErrorCode =
  | "MISSING_API_KEY"
  | "AUTH_ERROR"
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
  if (typeof candidate.status === "number" && Number.isInteger(candidate.status)) {
    return candidate.status;
  }
  if (
    typeof candidate.statusCode === "number" &&
    Number.isInteger(candidate.statusCode)
  ) {
    return candidate.statusCode;
  }
  return null;
}

export type GeminiOperationType = "embedding" | "generation";

const MAX_CAUSE_DEPTH = 4;
const SAFE_IDENTIFIER_REGEX = /^[A-Za-z0-9_.:-]{1,64}$/;
const TIMEOUT_CAUSE_CODES = new Set([
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "ETIMEDOUT",
]);
const TIMEOUT_ERROR_NAMES = new Set([
  "AbortError",
  "TimeoutError",
  "ConnectTimeoutError",
  "HeadersTimeoutError",
  "BodyTimeoutError",
]);
const TRANSIENT_NETWORK_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "UND_ERR_SOCKET",
  "ENOTFOUND",
  "EPIPE",
  "ECONNABORTED",
]);

const MAX_GOOGLE_ERROR_JSON_CHARS = 16_384;
const MAX_RETRY_AFTER_MS = 15_000;
const SAFE_GOOGLE_STATUS_ENUMS = new Set([
  "OK",
  "CANCELLED",
  "UNKNOWN",
  "INVALID_ARGUMENT",
  "DEADLINE_EXCEEDED",
  "NOT_FOUND",
  "ALREADY_EXISTS",
  "PERMISSION_DENIED",
  "RESOURCE_EXHAUSTED",
  "FAILED_PRECONDITION",
  "ABORTED",
  "OUT_OF_RANGE",
  "UNIMPLEMENTED",
  "INTERNAL",
  "UNAVAILABLE",
  "DATA_LOSS",
  "UNAUTHENTICATED",
]);

interface ExtractedErrorDetails {
  readonly httpStatus: number | null;
  readonly googleErrorStatus: string | null;
  readonly retryAfterMs: number | null;
  readonly errorName: string;
  readonly nestedCauseCode: string | null;
  readonly codes: readonly string[];
  readonly names: readonly string[];
  readonly combinedText: string;
}

function sanitizeIdentifier(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || !SAFE_IDENTIFIER_REGEX.test(trimmed)) {
    return null;
  }
  const upper = trimmed.toUpperCase();
  if (SAFE_GOOGLE_STATUS_ENUMS.has(upper)) {
    return upper;
  }
  if (
    upper.includes("KEY") ||
    upper.includes("TOKEN") ||
    upper.includes("SECRET") ||
    upper.includes("AUTH")
  ) {
    return null;
  }
  return trimmed;
}

function parseGoogleRetryDelayMs(rawDelay: unknown): number | null {
  if (typeof rawDelay !== "string") {
    return null;
  }
  const match = rawDelay.trim().match(/^(\d+(?:\.\d+)?)s$/i);
  if (!match?.[1]) {
    return null;
  }
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1_000));
}

function parseHeaderRetryAfterMs(rawValue: string): number | null {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) {
      return null;
    }
    return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1_000));
  }
  const targetMs = Date.parse(trimmed);
  if (!Number.isFinite(targetMs)) {
    return null;
  }
  const deltaMs = targetMs - Date.now();
  return deltaMs > 0 ? Math.min(MAX_RETRY_AFTER_MS, Math.round(deltaMs)) : 0;
}

function readRetryAfterHeaderFromHeaders(headers: unknown): number | null {
  if (!headers || typeof headers !== "object") {
    return null;
  }
  if (
    "get" in headers &&
    typeof (headers as { get?: unknown }).get === "function"
  ) {
    const value = (headers as { get: (name: string) => string | null }).get(
      "retry-after",
    );
    return typeof value === "string" ? parseHeaderRetryAfterMs(value) : null;
  }
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === "retry-after" && typeof val === "string") {
      return parseHeaderRetryAfterMs(val);
    }
  }
  return null;
}

function parseSafeGoogleErrorJson(message: string): {
  readonly jsonHttpStatus: number | null;
  readonly googleErrorStatus: string | null;
  readonly retryDelayMs: number | null;
} | null {
  if (message.length === 0 || message.length > MAX_GOOGLE_ERROR_JSON_CHARS) {
    return null;
  }

  const startIdx = message.indexOf("{");
  const endIdx = message.lastIndexOf("}");
  if (startIdx < 0 || endIdx <= startIdx) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(message.slice(startIdx, endIdx + 1));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }

    const root = parsed as Record<string, unknown>;
    const errObj =
      root.error && typeof root.error === "object" && !Array.isArray(root.error)
        ? (root.error as Record<string, unknown>)
        : root;

    const rawCode = errObj.code;
    const jsonHttpStatus =
      typeof rawCode === "number" &&
      Number.isInteger(rawCode) &&
      rawCode >= 100 &&
      rawCode <= 599
        ? rawCode
        : null;

    const googleErrorStatus = sanitizeIdentifier(errObj.status);

    let retryDelayMs: number | null = null;
    if (Array.isArray(errObj.details)) {
      for (const detail of errObj.details) {
        if (detail && typeof detail === "object" && !Array.isArray(detail)) {
          const record = detail as Record<string, unknown>;
          const candidateDelay = parseGoogleRetryDelayMs(record.retryDelay);
          if (candidateDelay !== null) {
            retryDelayMs = candidateDelay;
            break;
          }
        }
      }
    }

    if (
      jsonHttpStatus === null &&
      googleErrorStatus === null &&
      retryDelayMs === null
    ) {
      return null;
    }

    return {
      jsonHttpStatus,
      googleErrorStatus,
      retryDelayMs,
    };
  } catch {
    return null;
  }
}

function extractErrorDetails(error: unknown): ExtractedErrorDetails {
  const visited = new Set<object>();
  let current: unknown = error;
  let depth = 0;

  let httpStatus: number | null = null;
  let googleErrorStatus: string | null = null;
  let retryAfterMs: number | null = null;
  let rootErrorName: string | null = null;
  let nestedCauseCode: string | null = null;
  const codes: string[] = [];
  const names: string[] = [];
  const textParts: string[] = [];

  while (current !== null && current !== undefined && depth <= MAX_CAUSE_DEPTH) {
    if (typeof current !== "object") {
      if (typeof current === "string") {
        textParts.push(current);
      }
      break;
    }

    if (visited.has(current)) {
      break;
    }
    visited.add(current);

    const status = extractErrorStatusCode(current);
    if (httpStatus === null && status !== null && status >= 100 && status <= 599) {
      httpStatus = status;
    }

    const candidate = current as {
      name?: unknown;
      code?: unknown;
      message?: unknown;
      headers?: unknown;
      response?: { readonly headers?: unknown };
      retryAfterMs?: unknown;
      cause?: unknown;
    };

    if (
      retryAfterMs === null &&
      typeof candidate.retryAfterMs === "number" &&
      Number.isFinite(candidate.retryAfterMs) &&
      candidate.retryAfterMs >= 0
    ) {
      retryAfterMs = Math.min(
        MAX_RETRY_AFTER_MS,
        Math.round(candidate.retryAfterMs),
      );
    }

    if (retryAfterMs === null) {
      retryAfterMs =
        readRetryAfterHeaderFromHeaders(candidate.headers) ??
        readRetryAfterHeaderFromHeaders(candidate.response?.headers);
    }

    const safeName = sanitizeIdentifier(candidate.name);
    if (safeName) {
      names.push(safeName);
      if (depth === 0) {
        rootErrorName = safeName;
      }
    }

    const safeCode = sanitizeIdentifier(candidate.code);
    if (safeCode) {
      codes.push(safeCode.toUpperCase());
      if (depth > 0 && nestedCauseCode === null) {
        nestedCauseCode = safeCode.toUpperCase();
      }
    }

    if (typeof candidate.name === "string") {
      textParts.push(candidate.name);
    }
    if (typeof candidate.code === "string") {
      textParts.push(candidate.code);
    }
    if (typeof candidate.message === "string") {
      textParts.push(candidate.message);
      const parsedGoogleError = parseSafeGoogleErrorJson(candidate.message);
      if (parsedGoogleError) {
        if (httpStatus === null && parsedGoogleError.jsonHttpStatus !== null) {
          httpStatus = parsedGoogleError.jsonHttpStatus;
        }
        if (
          googleErrorStatus === null &&
          parsedGoogleError.googleErrorStatus !== null
        ) {
          googleErrorStatus = parsedGoogleError.googleErrorStatus;
        }
        if (retryAfterMs === null && parsedGoogleError.retryDelayMs !== null) {
          retryAfterMs = parsedGoogleError.retryDelayMs;
        }
      }
    }

    if (depth > 0 && nestedCauseCode === null && safeName && safeName !== "Error") {
      nestedCauseCode = safeName;
    }

    current = candidate.cause;
    depth += 1;
  }

  if (nestedCauseCode === null && codes[0]) {
    nestedCauseCode = codes[0];
  }

  return {
    httpStatus,
    googleErrorStatus,
    retryAfterMs,
    errorName: rootErrorName ?? (error instanceof Error ? "Error" : typeof error),
    nestedCauseCode,
    codes,
    names,
    combinedText: textParts.join(" ").toLowerCase(),
  };
}

export interface GeminiDiagnosticLogEntry {
  readonly event: "gemini_request_failed";
  readonly operation: GeminiOperationType;
  readonly model: string;
  readonly attempt: number;
  readonly retryable: boolean;
  readonly durationMs: number;
  readonly configuredTimeoutMs: number | null;
  readonly remainingDeadlineMs: number | null;
  readonly httpStatus: number | null;
  readonly googleErrorStatus: string | null;
  readonly errorName: string;
  readonly errorCategory: GeminiEmbeddingErrorCode;
  readonly causeCode: string | null;
}

export function buildGeminiDiagnosticLog(params: {
  readonly operation: GeminiOperationType;
  readonly model: string;
  readonly attempt: number;
  readonly durationMs: number;
  readonly rawError: unknown;
  readonly classifiedError: GeminiEmbeddingError;
  readonly configuredTimeoutMs?: number | null;
  readonly remainingDeadlineMs?: number | null;
  readonly overrideCauseCode?: string | null;
}): GeminiDiagnosticLogEntry {
  const details = extractErrorDetails(params.rawError);
  const safeModel = sanitizeIdentifier(params.model) ?? "unknown";
  const safeOverrideCause = sanitizeIdentifier(params.overrideCauseCode);
  const resolvedCauseCode =
    safeOverrideCause ??
    details.nestedCauseCode ??
    (params.classifiedError.code === "TRANSIENT_API_ERROR"
      ? "UPSTREAM_TRANSIENT_ERROR"
      : null);

  return {
    event: "gemini_request_failed",
    operation: params.operation,
    model: safeModel,
    attempt: Math.max(1, Math.trunc(params.attempt)),
    retryable: params.classifiedError.retryable,
    durationMs: Math.max(0, Math.round(params.durationMs)),
    configuredTimeoutMs:
      typeof params.configuredTimeoutMs === "number" &&
      Number.isFinite(params.configuredTimeoutMs)
        ? Math.max(0, Math.round(params.configuredTimeoutMs))
        : null,
    remainingDeadlineMs:
      typeof params.remainingDeadlineMs === "number" &&
      Number.isFinite(params.remainingDeadlineMs)
        ? Math.max(0, Math.round(params.remainingDeadlineMs))
        : null,
    httpStatus: details.httpStatus,
    googleErrorStatus: details.googleErrorStatus,
    errorName: details.errorName,
    errorCategory: params.classifiedError.code,
    causeCode: resolvedCauseCode,
  };
}

export function classifyGeminiApiError(
  error: unknown,
  operation: GeminiOperationType = "embedding",
): GeminiEmbeddingError {
  if (error instanceof GeminiEmbeddingError) {
    return error;
  }

  const details = extractErrorDetails(error);
  const status = details.httpStatus;
  const googleStatus = details.googleErrorStatus;
  const normalized = details.combinedText;
  const isGeneration = operation === "generation";

  // 1. Structural transport / signal timeouts always classify as TIMEOUT first.
  if (
    status === 504 ||
    status === 408 ||
    details.names.some((name) => TIMEOUT_ERROR_NAMES.has(name)) ||
    details.codes.some((code) => TIMEOUT_CAUSE_CODES.has(code))
  ) {
    return new GeminiEmbeddingError({
      code: "TIMEOUT",
      message: isGeneration
        ? "Gemini response generation timed out. Please retry."
        : "Gemini embedding request timed out. Please retry.",
      retryable: true,
      httpStatus: 504,
      retryAfterMs: details.retryAfterMs,
    });
  }

  // 2. Numeric HTTP status takes precedence over message substring matching.
  if (status !== null) {
    if (status === 429) {
      return new GeminiEmbeddingError({
        code: "RATE_LIMITED",
        message: isGeneration
          ? "Gemini generation rate limit reached. Please retry in a moment."
          : "Gemini embedding rate limit reached. Please retry in a moment.",
        retryable: true,
        httpStatus: 429,
        retryAfterMs: details.retryAfterMs ?? 2_000,
      });
    }

    if (status === 401 || status === 403) {
      return new GeminiEmbeddingError({
        code: "AUTH_ERROR",
        message: "Gemini API credentials or permissions are invalid.",
        retryable: false,
        httpStatus: 502,
      });
    }

    if (status === 400 || status === 404 || status === 422) {
      return new GeminiEmbeddingError({
        code: "INVALID_REQUEST",
        message: isGeneration
          ? "Gemini rejected the generation request payload or model configuration."
          : "Gemini rejected the embedding request payload or model configuration.",
        retryable: false,
        httpStatus: 422,
      });
    }

    if (status >= 500) {
      return new GeminiEmbeddingError({
        code: "TRANSIENT_API_ERROR",
        message: isGeneration
          ? "Gemini response generation service is temporarily unavailable. Please retry."
          : "Gemini embedding service is temporarily unavailable. Please retry.",
        retryable: true,
        httpStatus: 502,
        retryAfterMs: details.retryAfterMs,
      });
    }

    if (status >= 400 && status < 500) {
      return new GeminiEmbeddingError({
        code: "INVALID_REQUEST",
        message: isGeneration
          ? "Gemini rejected the generation request."
          : "Gemini rejected the embedding request.",
        retryable: false,
        httpStatus: 422,
      });
    }
  }

  // 3. Structured Google RPC error.status enum fallback when numeric HTTP status is absent.
  if (googleStatus === "DEADLINE_EXCEEDED") {
    return new GeminiEmbeddingError({
      code: "TIMEOUT",
      message: isGeneration
        ? "Gemini response generation timed out. Please retry."
        : "Gemini embedding request timed out. Please retry.",
      retryable: true,
      httpStatus: 504,
      retryAfterMs: details.retryAfterMs,
    });
  }

  if (googleStatus === "RESOURCE_EXHAUSTED") {
    return new GeminiEmbeddingError({
      code: "RATE_LIMITED",
      message: isGeneration
        ? "Gemini generation rate limit reached. Please retry in a moment."
        : "Gemini embedding rate limit reached. Please retry in a moment.",
      retryable: true,
      httpStatus: 429,
      retryAfterMs: details.retryAfterMs ?? 2_000,
    });
  }

  if (
    googleStatus === "UNAUTHENTICATED" ||
    googleStatus === "PERMISSION_DENIED"
  ) {
    return new GeminiEmbeddingError({
      code: "AUTH_ERROR",
      message: "Gemini API credentials or permissions are invalid.",
      retryable: false,
      httpStatus: 502,
    });
  }

  if (
    googleStatus === "INVALID_ARGUMENT" ||
    googleStatus === "NOT_FOUND" ||
    googleStatus === "FAILED_PRECONDITION"
  ) {
    return new GeminiEmbeddingError({
      code: "INVALID_REQUEST",
      message: isGeneration
        ? "Gemini rejected the generation request payload or model configuration."
        : "Gemini rejected the embedding request payload or model configuration.",
      retryable: false,
      httpStatus: 422,
    });
  }

  if (
    googleStatus === "UNAVAILABLE" ||
    googleStatus === "INTERNAL" ||
    googleStatus === "ABORTED"
  ) {
    return new GeminiEmbeddingError({
      code: "TRANSIENT_API_ERROR",
      message: isGeneration
        ? "Gemini response generation service is temporarily unavailable. Please retry."
        : "Gemini embedding service is temporarily unavailable. Please retry.",
      retryable: true,
      httpStatus: 502,
      retryAfterMs: details.retryAfterMs,
    });
  }

  // 4. Heuristic message and network error fallback when no structured status exists.
  if (
    normalized.includes("timed out") ||
    normalized.includes("timeout") ||
    normalized.includes("deadline_exceeded")
  ) {
    return new GeminiEmbeddingError({
      code: "TIMEOUT",
      message: isGeneration
        ? "Gemini response generation timed out. Please retry."
        : "Gemini embedding request timed out. Please retry.",
      retryable: true,
      httpStatus: 504,
      retryAfterMs: details.retryAfterMs,
    });
  }

  if (
    normalized.includes("rate limit") ||
    normalized.includes("resource_exhausted")
  ) {
    return new GeminiEmbeddingError({
      code: "RATE_LIMITED",
      message: isGeneration
        ? "Gemini generation rate limit reached. Please retry in a moment."
        : "Gemini embedding rate limit reached. Please retry in a moment.",
      retryable: true,
      httpStatus: 429,
      retryAfterMs: details.retryAfterMs ?? 2_000,
    });
  }

  if (
    normalized.includes("api key") ||
    normalized.includes("permission") ||
    normalized.includes("unauthenticated") ||
    normalized.includes("unauthorized")
  ) {
    return new GeminiEmbeddingError({
      code: "AUTH_ERROR",
      message: "Gemini API credentials or permissions are invalid.",
      retryable: false,
      httpStatus: 502,
    });
  }

  if (normalized.includes("invalid_argument")) {
    return new GeminiEmbeddingError({
      code: "INVALID_REQUEST",
      message: isGeneration
        ? "Gemini rejected the generation request payload or model configuration."
        : "Gemini rejected the embedding request payload or model configuration.",
      retryable: false,
      httpStatus: 422,
    });
  }

  if (
    details.codes.some((code) => TRANSIENT_NETWORK_CODES.has(code)) ||
    normalized.includes("fetch failed") ||
    normalized.includes("econnreset") ||
    normalized.includes("econnrefused") ||
    normalized.includes("eai_again") ||
    normalized.includes("und_err_socket") ||
    normalized.includes("socket hang up") ||
    normalized.includes("other side closed") ||
    normalized.includes("network")
  ) {
    return new GeminiEmbeddingError({
      code: "TRANSIENT_API_ERROR",
      message: isGeneration
        ? "Gemini response generation service is temporarily unavailable. Please retry."
        : "Gemini embedding service is temporarily unavailable. Please retry.",
      retryable: true,
      httpStatus: 502,
      retryAfterMs: details.retryAfterMs,
    });
  }

  return new GeminiEmbeddingError({
    code: "TRANSIENT_API_ERROR",
    message: isGeneration
      ? "Failed to generate a response from Gemini."
      : "Failed to generate embeddings from Gemini.",
    retryable: false,
    httpStatus: 502,
  });
}

export function computeRetryBackoffMs(
  attemptNumber: number,
  retryAfterMs: number | null = null,
  randomFactor = Math.random(),
): number {
  const minDelayMs = 1_000;
  const maxDelayMs = 8_000;
  const clampedRandom = Math.max(0, Math.min(1, randomFactor));
  const expMs = Math.min(maxDelayMs, minDelayMs * 2 ** Math.max(0, attemptNumber));
  const jitterMs = Math.round(clampedRandom * 500);
  const computed = Math.min(maxDelayMs + 500, expMs + jitterMs);
  if (retryAfterMs === null || !Number.isFinite(retryAfterMs)) {
    return computed;
  }
  const boundedRetryAfter = Math.max(0, Math.min(MAX_RETRY_AFTER_MS, retryAfterMs));
  return Math.max(computed, boundedRetryAfter);
}
