"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SEARCH_DEFAULT_MATCH_COUNT,
  SEARCH_DEFAULT_MATCH_THRESHOLD,
} from "@/lib/search/constants";
import { validateSearchRequest } from "@/lib/search/validation";
import type { SearchResponse } from "@/types/search";

export type SemanticSearchStatus = "idle" | "searching" | "success" | "error";

export function useSemanticSearch() {
  const [inputQuery, setInputQuery] = useState("");
  const [matchThreshold, setMatchThreshold] = useState<number>(
    SEARCH_DEFAULT_MATCH_THRESHOLD,
  );
  const [matchCount, setMatchCount] = useState<number>(
    SEARCH_DEFAULT_MATCH_COUNT,
  );
  const [status, setStatus] = useState<SemanticSearchStatus>("idle");
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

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
    }) => {
      const targetQuery = overrides?.query ?? inputQuery;
      const targetThreshold = overrides?.matchThreshold ?? matchThreshold;
      const targetCount = overrides?.matchCount ?? matchCount;

      const validated = validateSearchRequest({
        query: targetQuery,
        matchThreshold: targetThreshold,
        matchCount: targetCount,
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
    [inputQuery, matchThreshold, matchCount],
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
    setStatus("idle");
  }, []);

  return {
    inputQuery,
    setInputQuery,
    matchThreshold,
    setMatchThreshold,
    matchCount,
    setMatchCount,
    status,
    isSearching: status === "searching",
    response,
    error,
    search,
    cancelSearch,
    clearSearch,
  };
}
