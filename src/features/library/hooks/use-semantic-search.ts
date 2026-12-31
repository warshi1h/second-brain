"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SEARCH_DEFAULT_MATCH_COUNT,
  SEARCH_DEFAULT_MATCH_THRESHOLD,
} from "@/lib/search/constants";
import { validateSearchRequest } from "@/lib/search/validation";
import type { SearchResponse, SearchSourceType } from "@/types/search";

export type SemanticSearchStatus = "idle" | "searching" | "success" | "error";
export type SearchSourceFilter = "all" | "pdf" | "note";

function toSourceTypesParam(
  filter: SearchSourceFilter,
): readonly SearchSourceType[] | undefined {
  if (filter === "pdf") {
    return ["pdf"];
  }
  if (filter === "note") {
    return ["note"];
  }
  return undefined;
}

export function useSemanticSearch(options?: {
  readonly onAuthExpired?: () => void;
}) {
  const [inputQuery, setInputQuery] = useState("");
  const [matchThreshold, setMatchThreshold] = useState<number>(
    SEARCH_DEFAULT_MATCH_THRESHOLD,
  );
  const [matchCount, setMatchCount] = useState<number>(
    SEARCH_DEFAULT_MATCH_COUNT,
  );
  const [sourceFilter, setSourceFilter] = useState<SearchSourceFilter>("all");
  const [status, setStatus] = useState<SemanticSearchStatus>("idle");
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isAuthExpired, setIsAuthExpired] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const onAuthExpiredRef = useRef(options?.onAuthExpired);

  useEffect(() => {
    onAuthExpiredRef.current = options?.onAuthExpired;
  }, [options?.onAuthExpired]);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const search = useCallback(
    async (overrides?: {
      readonly query?: string;
      readonly matchThreshold?: number;
      readonly matchCount?: number;
      readonly sourceFilter?: SearchSourceFilter;
    }) => {
      const targetQuery = overrides?.query ?? inputQuery;
      const targetThreshold = overrides?.matchThreshold ?? matchThreshold;
      const targetCount = overrides?.matchCount ?? matchCount;
      const targetSourceFilter = overrides?.sourceFilter ?? sourceFilter;
      const sourceTypes = toSourceTypesParam(targetSourceFilter);

      const validated = validateSearchRequest({
        query: targetQuery,
        matchThreshold: targetThreshold,
        matchCount: targetCount,
        ...(sourceTypes ? { sourceTypes } : {}),
      });

      if (!validated.ok) {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        requestIdRef.current += 1;
        setStatus("error");
        setError(validated.error);
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const requestId = ++requestIdRef.current;

      setStatus("searching");
      setError(null);
      setIsAuthExpired(false);

      try {
        const res = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(validated.data),
          cache: "no-store",
          signal: controller.signal,
        });

        const payload = (await res.json().catch(() => null)) as
          | SearchResponse
          | { readonly error?: unknown }
          | null;

        if (controller.signal.aborted || requestId !== requestIdRef.current) {
          return;
        }

        if (res.status === 401) {
          setIsAuthExpired(true);
          onAuthExpiredRef.current?.();
          setStatus("error");
          setError("Your session has expired. Please sign in again.");
          return;
        }

        if (!res.ok) {
          const message =
            payload &&
            typeof payload === "object" &&
            "error" in payload &&
            typeof payload.error === "string" &&
            payload.error.length > 0
              ? payload.error
              : `Search request failed (${res.status}).`;
          setStatus("error");
          setError(message);
          return;
        }

        if (
          !payload ||
          typeof payload !== "object" ||
          !("matches" in payload) ||
          !Array.isArray(payload.matches)
        ) {
          setStatus("error");
          setError("Received an unexpected search response.");
          return;
        }

        setResponse(payload as SearchResponse);
        setStatus("success");
        setError(null);
      } catch (caught) {
        if (
          controller.signal.aborted ||
          requestId !== requestIdRef.current ||
          (caught instanceof DOMException && caught.name === "AbortError")
        ) {
          return;
        }

        setStatus("error");
        setError(
          caught instanceof Error
            ? caught.message
            : "Unable to complete semantic search right now.",
        );
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [inputQuery, matchThreshold, matchCount, sourceFilter],
  );

  const cancelSearch = useCallback(() => {
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStatus((prev) =>
      prev === "searching" ? (response ? "success" : "idle") : prev,
    );
  }, [response]);

  const clearSearch = useCallback(() => {
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setInputQuery("");
    setResponse(null);
    setError(null);
    setIsAuthExpired(false);
    setStatus("idle");
  }, []);

  return {
    inputQuery,
    setInputQuery,
    matchThreshold,
    setMatchThreshold,
    matchCount,
    setMatchCount,
    sourceFilter,
    setSourceFilter,
    status,
    isSearching: status === "searching",
    response,
    error,
    isAuthExpired,
    search,
    cancelSearch,
    clearSearch,
  };
}
