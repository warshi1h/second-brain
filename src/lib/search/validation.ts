import type {
  SearchRequestInput,
  SearchSourceType,
  ValidatedSearchParams,
} from "../../types/search";
import type { ValidationResult } from "../documents/validation";
import {
  SEARCH_DEFAULT_MATCH_COUNT,
  SEARCH_DEFAULT_MATCH_THRESHOLD,
  SEARCH_MAX_MATCH_COUNT,
  SEARCH_MAX_MATCH_THRESHOLD,
  SEARCH_MIN_MATCH_COUNT,
  SEARCH_MIN_MATCH_THRESHOLD,
  SEARCH_QUERY_MAX_LENGTH,
  SEARCH_QUERY_MIN_LENGTH,
  SEARCH_SOURCE_TYPES,
} from "./constants";

const NUMERIC_THRESHOLD_REGEX = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const INTEGER_REGEX = /^[+-]?\d+$/;

function parseNumericInput(
  rawValue: unknown,
  defaultValue: number,
  stringPattern: RegExp,
  errorMessage: string,
): ValidationResult<number> {
  if (rawValue === undefined || rawValue === null) {
    return { ok: true, data: defaultValue };
  }

  if (typeof rawValue === "number") {
    return Number.isFinite(rawValue)
      ? { ok: true, data: rawValue }
      : { ok: false, error: errorMessage };
  }

  if (typeof rawValue === "string") {
    const trimmed = rawValue.trim();
    if (trimmed.length === 0) {
      return { ok: true, data: defaultValue };
    }
    if (!stringPattern.test(trimmed)) {
      return { ok: false, error: errorMessage };
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed)
      ? { ok: true, data: parsed }
      : { ok: false, error: errorMessage };
  }

  return { ok: false, error: errorMessage };
}

/**
 * Strips NUL bytes and collapses surrounding/repeated whitespace in a search query.
 */
export function normalizeSearchQuery(rawQuery: string): string {
  return rawQuery.replace(/\u0000/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Validates and normalizes a user search query string.
 */
export function validateSearchQuery(
  rawQuery: unknown,
): ValidationResult<string> {
  if (typeof rawQuery !== "string") {
    return { ok: false, error: "Search query must be a string." };
  }

  const normalized = normalizeSearchQuery(rawQuery);
  if (normalized.length === 0) {
    return { ok: false, error: "Search query is required." };
  }

  if (normalized.length < SEARCH_QUERY_MIN_LENGTH) {
    return {
      ok: false,
      error: `Search query must be at least ${SEARCH_QUERY_MIN_LENGTH} characters.`,
    };
  }

  if (normalized.length > SEARCH_QUERY_MAX_LENGTH) {
    return {
      ok: false,
      error: `Search query must not exceed ${SEARCH_QUERY_MAX_LENGTH} characters.`,
    };
  }

  return { ok: true, data: normalized };
}

/**
 * Validates an optional similarity threshold (`[0.0, 1.0]`, defaulting to `0.45`).
 */
export function validateMatchThreshold(
  rawThreshold: unknown,
): ValidationResult<number> {
  const errorMessage = `Similarity threshold must be a finite number between ${SEARCH_MIN_MATCH_THRESHOLD} and ${SEARCH_MAX_MATCH_THRESHOLD}.`;
  const parsedResult = parseNumericInput(
    rawThreshold,
    SEARCH_DEFAULT_MATCH_THRESHOLD,
    NUMERIC_THRESHOLD_REGEX,
    errorMessage,
  );
  if (!parsedResult.ok) {
    return parsedResult;
  }

  if (
    parsedResult.data < SEARCH_MIN_MATCH_THRESHOLD ||
    parsedResult.data > SEARCH_MAX_MATCH_THRESHOLD
  ) {
    return { ok: false, error: errorMessage };
  }

  return parsedResult;
}

/**
 * Validates an optional result count (`[1, 25]`, defaulting to `8`).
 */
export function validateMatchCount(
  rawCount: unknown,
): ValidationResult<number> {
  const errorMessage = `Result limit must be an integer between ${SEARCH_MIN_MATCH_COUNT} and ${SEARCH_MAX_MATCH_COUNT}.`;
  const parsedResult = parseNumericInput(
    rawCount,
    SEARCH_DEFAULT_MATCH_COUNT,
    INTEGER_REGEX,
    errorMessage,
  );
  if (!parsedResult.ok) {
    return parsedResult;
  }

  if (
    !Number.isInteger(parsedResult.data) ||
    parsedResult.data < SEARCH_MIN_MATCH_COUNT ||
    parsedResult.data > SEARCH_MAX_MATCH_COUNT
  ) {
    return { ok: false, error: errorMessage };
  }

  return parsedResult;
}

/**
 * Validates optional source type filters (`["pdf"]`, `["note"]`, or both),
 * returning `null` when omitted or empty so search covers all sources.
 */
export function validateSourceTypes(
  rawSourceTypes: unknown,
): ValidationResult<readonly SearchSourceType[] | null> {
  if (rawSourceTypes === undefined || rawSourceTypes === null) {
    return { ok: true, data: null };
  }

  if (!Array.isArray(rawSourceTypes)) {
    return {
      ok: false,
      error: 'Source types must be an array containing "pdf" or "note".',
    };
  }

  const normalized: SearchSourceType[] = [];
  const seen = new Set<SearchSourceType>();

  for (const rawItem of rawSourceTypes) {
    if (typeof rawItem !== "string") {
      return {
        ok: false,
        error: 'Source types may only contain "pdf" or "note".',
      };
    }

    const candidate = rawItem.trim().toLowerCase();
    if (
      !SEARCH_SOURCE_TYPES.includes(candidate as SearchSourceType)
    ) {
      return {
        ok: false,
        error: 'Source types may only contain "pdf" or "note".',
      };
    }

    const typed = candidate as SearchSourceType;
    if (!seen.has(typed)) {
      seen.add(typed);
      normalized.push(typed);
    }
  }

  if (normalized.length === 0) {
    return { ok: true, data: null };
  }

  return { ok: true, data: normalized };
}

/**
 * Validates all semantic search request inputs consistently with the database RPC contract.
 */
export function validateSearchRequest(
  input: SearchRequestInput,
): ValidationResult<ValidatedSearchParams> {
  const queryResult = validateSearchQuery(input.query);
  if (!queryResult.ok) {
    return queryResult;
  }

  const thresholdResult = validateMatchThreshold(input.matchThreshold);
  if (!thresholdResult.ok) {
    return thresholdResult;
  }

  const countResult = validateMatchCount(input.matchCount);
  if (!countResult.ok) {
    return countResult;
  }

  const sourceTypesResult = validateSourceTypes(input.sourceTypes);
  if (!sourceTypesResult.ok) {
    return sourceTypesResult;
  }

  return {
    ok: true,
    data: {
      query: queryResult.data,
      matchThreshold: thresholdResult.data,
      matchCount: countResult.data,
      sourceTypes: sourceTypesResult.data,
    },
  };
}
