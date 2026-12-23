"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import {
  CloseIcon,
  DocumentIcon,
  ExternalLinkIcon,
  NotesIcon,
  SearchIcon,
} from "@/components/ui/icons";
import {
  type SearchSourceFilter,
  useSemanticSearch,
} from "@/features/library/hooks/use-semantic-search";
import { buildPdfPageUrl } from "@/features/library/lib/pdf-url";
import { SEARCH_QUERY_MAX_LENGTH } from "@/lib/search/constants";
import type { DocumentRecord } from "@/types/documents";
import type { SearchMatch } from "@/types/search";

interface SemanticSearchPanelProps {
  readonly documents: readonly DocumentRecord[];
  readonly indexedKnowledgeCount?: number;
  readonly onLocateDocument: (documentId: string) => void;
}

const CONTENT_PREVIEW_CHAR_LIMIT = 280;

const THRESHOLD_OPTIONS = [
  { value: 0.35, label: "Broad (35%+)" },
  { value: 0.45, label: "Balanced (45%+)" },
  { value: 0.6, label: "Focused (60%+)" },
  { value: 0.75, label: "Strict (75%+)" },
] as const;

const COUNT_OPTIONS = [5, 8, 12, 20] as const;

function buildContentPreview(content: string): {
  readonly preview: string;
  readonly isTruncated: boolean;
} {
  if (content.length <= CONTENT_PREVIEW_CHAR_LIMIT) {
    return { preview: content, isTruncated: false };
  }

  const slice = content.slice(0, CONTENT_PREVIEW_CHAR_LIMIT);
  const lastSpace = slice.lastIndexOf(" ");
  const cutIndex =
    lastSpace > CONTENT_PREVIEW_CHAR_LIMIT * 0.65
      ? lastSpace
      : CONTENT_PREVIEW_CHAR_LIMIT;

  return {
    preview: `${content.slice(0, cutIndex).trimEnd()}...`,
    isTruncated: true,
  };
}

function getSimilarityBadgeClasses(similarity: number): string {
  if (similarity >= 0.75) {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
  }
  if (similarity >= 0.55) {
    return "border-sky-500/30 bg-sky-500/10 text-sky-300";
  }
  return "border-indigo-500/30 bg-indigo-500/10 text-indigo-300";
}

export function SemanticSearchPanel({
  documents,
  indexedKnowledgeCount,
  onLocateDocument,
}: SemanticSearchPanelProps) {
  const {
    inputQuery,
    setInputQuery,
    matchThreshold,
    setMatchThreshold,
    matchCount,
    setMatchCount,
    sourceFilter,
    setSourceFilter,
    status,
    isSearching,
    response,
    error,
    search,
    cancelSearch,
    clearSearch,
  } = useSemanticSearch();

  const [expandedChunkIds, setExpandedChunkIds] = useState<readonly string[]>(
    [],
  );
  const [openingChunkId, setOpeningChunkId] = useState<string | null>(null);
  const [openPdfError, setOpenPdfError] = useState<string | null>(null);

  const indexedPdfCount = documents.filter(
    (doc) => doc.status === "ready" && doc.embeddingStatus === "ready",
  ).length;
  const totalIndexedCount = Math.max(
    indexedPdfCount,
    indexedKnowledgeCount ?? indexedPdfCount,
  );
  const documentIdSet = new Set(documents.map((doc) => doc.id));

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setOpenPdfError(null);
    await search();
  };

  const toggleExpandChunk = (chunkId: string) => {
    setExpandedChunkIds((prev) =>
      prev.includes(chunkId)
        ? prev.filter((id) => id !== chunkId)
        : [...prev, chunkId],
    );
  };

  const handleOpenPdfAtPage = async (match: SearchMatch) => {
    setOpenPdfError(null);
    setOpeningChunkId(match.chunkId);

    try {
      const res = await fetch(
        `/api/documents/${encodeURIComponent(match.documentId)}/download`,
        { cache: "no-store" },
      );
      const payload = (await res.json().catch(() => null)) as {
        readonly url?: string;
        readonly error?: string;
      } | null;

      if (!res.ok || !payload?.url) {
        throw new Error(
          payload?.error ?? "Unable to generate a signed URL for this PDF.",
        );
      }

      const targetUrl = buildPdfPageUrl(payload.url, match.pageNumber);
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    } catch (caught) {
      setOpenPdfError(
        caught instanceof Error
          ? caught.message
          : "Unable to open this PDF right now.",
      );
    } finally {
      setOpeningChunkId(null);
    }
  };

  const hasResults = status === "success" && response !== null;

  return (
    <section aria-labelledby="semantic-search-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2
            id="semantic-search-heading"
            className="text-sm font-semibold tracking-tight text-zinc-200"
          >
            Semantic Search
          </h2>
          <span className="inline-flex items-center rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
            {totalIndexedCount}{" "}
            {totalIndexedCount === 1 ? "indexed source" : "indexed sources"}
          </span>
        </div>

        {(inputQuery.length > 0 || response !== null || error !== null) && (
          <button
            type="button"
            onClick={() => {
              setExpandedChunkIds([]);
              setOpenPdfError(null);
              clearSearch();
            }}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <CloseIcon className="h-3.5 w-3.5" />
            <span>Clear search</span>
          </button>
        )}
      </div>

      <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 sm:p-5">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <label htmlFor="library-semantic-search-input" className="sr-only">
                Search indexed PDF and note content
              </label>
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-zinc-500">
                <SearchIcon className="h-4 w-4" />
              </span>
              <input
                id="library-semantic-search-input"
                type="search"
                value={inputQuery}
                maxLength={SEARCH_QUERY_MAX_LENGTH}
                onChange={(event) => setInputQuery(event.target.value)}
                placeholder="Search concepts, questions, or passages across your PDFs and notes..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2.5 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={isSearching}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 sm:flex-initial"
              >
                <SearchIcon className="h-4 w-4" />
                <span>{isSearching ? "Searching..." : "Search"}</span>
              </button>

              {isSearching ? (
                <button
                  type="button"
                  onClick={cancelSearch}
                  className="inline-flex items-center justify-center rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-zinc-400">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="library-search-threshold"
                className="inline-flex items-center gap-2"
              >
                <span>Precision</span>
                <select
                  id="library-search-threshold"
                  name="matchThreshold"
                  aria-label="Similarity threshold"
                  value={matchThreshold}
                  onChange={(event) =>
                    setMatchThreshold(Number(event.target.value))
                  }
                  className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  {THRESHOLD_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label
                htmlFor="library-search-count"
                className="inline-flex items-center gap-2"
              >
                <span>Max results</span>
                <select
                  id="library-search-count"
                  name="matchCount"
                  aria-label="Maximum results"
                  value={matchCount}
                  onChange={(event) =>
                    setMatchCount(Number(event.target.value))
                  }
                  className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  {COUNT_OPTIONS.map((count) => (
                    <option key={count} value={count}>
                      {count} results
                    </option>
                  ))}
                </select>
              </label>

              <label
                htmlFor="library-search-sources"
                className="inline-flex items-center gap-2"
              >
                <span>Sources</span>
                <select
                  id="library-search-sources"
                  name="sourceFilter"
                  aria-label="Source filter"
                  value={sourceFilter}
                  onChange={(event) =>
                    setSourceFilter(event.target.value as SearchSourceFilter)
                  }
                  className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  <option value="all">PDFs &amp; Notes</option>
                  <option value="pdf">PDFs only</option>
                  <option value="note">Notes only</option>
                </select>
              </label>
            </div>

            {totalIndexedCount === 0 ? (
              <p className="text-xs text-amber-300/90">
                Index a PDF below or save non-empty Markdown notes to make them
                searchable.
              </p>
            ) : null}
          </div>
        </form>

        {error ? (
          <div
            role="alert"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200"
          >
            <span>{error}</span>
            {inputQuery.trim().length >= 2 ? (
              <button
                type="button"
                onClick={() => search()}
                className="shrink-0 font-medium text-rose-200 underline underline-offset-2 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : null}

        {openPdfError ? (
          <div
            role="alert"
            className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200"
          >
            <span>{openPdfError}</span>
            <button
              type="button"
              onClick={() => setOpenPdfError(null)}
              className="shrink-0 font-medium text-rose-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {isSearching ? (
          <div
            role="status"
            aria-busy="true"
            className="mt-4 space-y-3"
          >
            <p className="text-xs font-medium text-zinc-400">
              Embedding query and searching relevant passages...
            </p>
            <div className="space-y-2">
              <div className="h-20 animate-pulse rounded-lg border border-zinc-800/70 bg-zinc-950/70" />
              <div className="h-20 animate-pulse rounded-lg border border-zinc-800/70 bg-zinc-950/70" />
            </div>
          </div>
        ) : null}

        {hasResults && response.totalMatches === 0 && !isSearching ? (
          <div className="mt-4">
            <EmptyState
              icon="search"
              title="No matching passages found"
              description={`No indexed chunks matched "${response.query}" at ${Math.round(response.matchThreshold * 100)}% similarity or higher. Try broader terms or lower the precision filter.`}
            />
          </div>
        ) : null}

        {hasResults && response.totalMatches > 0 ? (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
              <span>
                Showing{" "}
                <strong className="font-medium text-zinc-200">
                  {response.totalMatches}
                </strong>{" "}
                {response.totalMatches === 1 ? "passage" : "passages"} for{" "}
                <span className="text-zinc-200">&ldquo;{response.query}&rdquo;</span>
              </span>
              <span>
                Threshold {Math.round(response.matchThreshold * 100)}%
              </span>
            </div>

            <ul className="space-y-2.5" aria-label="Semantic search results">
              {response.matches.map((match) => {
                const isExpanded = expandedChunkIds.includes(match.chunkId);
                const { preview, isTruncated } = buildContentPreview(
                  match.content,
                );
                const similarityPercent = Math.round(match.similarity * 100);
                const isNote = match.sourceType === "note";
                const docInLibrary = !isNote && documentIdSet.has(match.documentId);
                const isOpeningPdf = openingChunkId === match.chunkId;

                return (
                  <li
                    key={match.chunkId}
                    className="min-w-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/80 p-3.5 sm:p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 text-indigo-400">
                            {isNote ? (
                              <NotesIcon className="h-3.5 w-3.5" />
                            ) : (
                              <DocumentIcon className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                              isNote
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                : "border-indigo-500/30 bg-indigo-500/10 text-indigo-300"
                            }`}
                          >
                            {isNote ? "Note" : "PDF"}
                          </span>
                          <p className="truncate text-sm font-medium text-zinc-100">
                            {match.documentTitle}
                          </p>
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${getSimilarityBadgeClasses(match.similarity)}`}
                          >
                            {similarityPercent}% match
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-400">
                          {isNote ? (
                            <span>Personal note</span>
                          ) : (
                            <span className="truncate">{match.fileName}</span>
                          )}
                          {!isNote && match.pageNumber !== null ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-zinc-300">
                                Page {match.pageNumber}
                              </span>
                            </>
                          ) : null}
                          <span aria-hidden="true">·</span>
                          <span>Chunk {match.chunkIndex}</span>
                          {match.tokenCount !== null ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>~{match.tokenCount} tokens</span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {isNote ? (
                          match.noteId ? (
                            <Link
                              href={`/dashboard/notes?note=${encodeURIComponent(match.noteId)}`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition-colors hover:border-emerald-400/50 hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                            >
                              <NotesIcon className="h-3.5 w-3.5" />
                              <span>Open note</span>
                            </Link>
                          ) : (
                            <span className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-500">
                              Note unavailable
                            </span>
                          )
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={!docInLibrary}
                              onClick={() => onLocateDocument(match.documentId)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                            >
                              <span>Locate in library</span>
                            </button>

                            <button
                              type="button"
                              disabled={isOpeningPdf}
                              onClick={() => handleOpenPdfAtPage(match)}
                              aria-label={
                                match.pageNumber !== null
                                  ? `Open ${match.documentTitle} at page ${match.pageNumber}`
                                  : `Open ${match.documentTitle}`
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-medium text-indigo-300 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                            >
                              <ExternalLinkIcon className="h-3.5 w-3.5" />
                              <span>
                                {isOpeningPdf
                                  ? "Opening..."
                                  : match.pageNumber !== null
                                    ? `Open PDF (p. ${match.pageNumber})`
                                    : "Open PDF"}
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 space-y-2">
                      <p className="whitespace-pre-line break-words text-xs leading-relaxed text-zinc-300 sm:text-sm">
                        {isExpanded ? match.content : preview}
                      </p>

                      {isTruncated ? (
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpandChunk(match.chunkId)}
                          className="text-xs font-medium text-indigo-300 transition-colors hover:text-indigo-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                        >
                          {isExpanded ? "Show less" : "Show full passage"}
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
