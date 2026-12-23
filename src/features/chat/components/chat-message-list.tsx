"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  DocumentIcon,
  ExternalLinkIcon,
  NotesIcon,
  SparklesIcon,
} from "@/components/ui/icons";
import { MarkdownRenderer } from "@/components/ui/markdown-renderer";
import {
  buildCitationPreview,
  formatChatApiError,
  hasMissingHistoricalSources,
  isInsufficientEvidenceMessage,
} from "@/lib/chat/ui";
import { buildPdfPageUrl } from "@/lib/documents/pdf-url";
import type { ChatCitation, ChatMessageRecord } from "@/types/chat";

interface ChatMessageListProps {
  readonly messages: readonly ChatMessageRecord[];
  readonly isLoadingThread: boolean;
  readonly threadError: string | null;
  readonly isSending: boolean;
  readonly pendingQuestion: string | null;
  readonly indexedDocumentCount: number;
  readonly onSelectStarterPrompt: (prompt: string) => void;
  readonly onRetryLoadThread: () => void;
}

const STARTER_PROMPTS = [
  "Summarize the main concepts covered across my PDFs and notes.",
  "What key definitions or formulas appear in my library?",
  "Compare ideas from my personal notes with my saved PDFs.",
] as const;

const MESSAGE_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});

export function ChatMessageList({
  messages,
  isLoadingThread,
  threadError,
  isSending,
  pendingQuestion,
  indexedDocumentCount,
  onSelectStarterPrompt,
  onRetryLoadThread,
}: ChatMessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const [collapsedSourcesMsgIds, setCollapsedSourcesMsgIds] = useState<
    readonly string[]
  >([]);
  const [expandedExcerptKeys, setExpandedExcerptKeys] = useState<
    readonly string[]
  >([]);
  const [openingSourceKey, setOpeningSourceKey] = useState<string | null>(null);
  const [sourceOpenError, setSourceOpenError] = useState<string | null>(null);

  const handleScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) {
      return;
    }

    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    const nearBottom = distanceFromBottom < 96;
    isNearBottomRef.current = nearBottom;
    setShowJumpToLatest(!nearBottom && messages.length > 0);
  };

  useEffect(() => {
    if (isNearBottomRef.current || isSending) {
      bottomAnchorRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, pendingQuestion, isSending]);

  const jumpToLatest = () => {
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
    bottomAnchorRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const toggleSourcesList = (messageId: string) => {
    setCollapsedSourcesMsgIds((prev) =>
      prev.includes(messageId)
        ? prev.filter((id) => id !== messageId)
        : [...prev, messageId],
    );
  };

  const toggleExcerpt = (sourceKey: string) => {
    setExpandedExcerptKeys((prev) =>
      prev.includes(sourceKey)
        ? prev.filter((key) => key !== sourceKey)
        : [...prev, sourceKey],
    );
  };

  const handleOpenCitationPdf = async (
    citation: ChatCitation,
    sourceKey: string,
  ) => {
    setSourceOpenError(null);
    setOpeningSourceKey(sourceKey);

    try {
      const res = await fetch(
        `/api/documents/${encodeURIComponent(citation.documentId)}/download`,
        { cache: "no-store" },
      );

      const payload = (await res.json().catch(() => null)) as {
        readonly url?: string;
        readonly error?: string;
      } | null;

      if (!res.ok || !payload?.url) {
        if (res.status === 404) {
          throw new Error(
            `"${citation.documentTitle}" is no longer available in your library.`,
          );
        }
        throw new Error(
          formatChatApiError(
            res.status,
            payload,
            "Unable to open the cited PDF right now.",
          ),
        );
      }

      const targetUrl = buildPdfPageUrl(payload.url, citation.pageNumber);
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    } catch (caught) {
      setSourceOpenError(
        caught instanceof Error
          ? caught.message
          : "Unable to open the cited PDF right now.",
      );
    } finally {
      setOpeningSourceKey(null);
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {sourceOpenError ? (
        <div
          role="alert"
          className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200"
        >
          <span>{sourceOpenError}</span>
          <button
            type="button"
            onClick={() => setSourceOpenError(null)}
            className="shrink-0 font-medium text-rose-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5"
      >
        {isLoadingThread ? (
          <div role="status" aria-busy="true" className="space-y-4">
            <div className="ml-auto h-16 w-2/3 animate-pulse rounded-xl bg-indigo-500/10" />
            <div className="h-32 w-4/5 animate-pulse rounded-xl bg-zinc-800/50" />
            <div className="ml-auto h-14 w-1/2 animate-pulse rounded-xl bg-indigo-500/10" />
          </div>
        ) : threadError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            <span>{threadError}</span>
            <button
              type="button"
              onClick={onRetryLoadThread}
              className="rounded-md border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
            >
              Retry
            </button>
          </div>
        ) : messages.length === 0 && !pendingQuestion ? (
          <div className="flex h-full flex-col items-center justify-center py-10 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-500/25 bg-indigo-500/10 text-indigo-400">
              <SparklesIcon className="h-5 w-5" />
            </span>
            <h3 className="mt-3 text-sm font-semibold text-zinc-100">
              Ask questions grounded in your PDFs &amp; notes
            </h3>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400 sm:text-sm">
              Answers are synthesized strictly from retrieved passages across
              your indexed PDFs and personal notes, with source-level citations.
            </p>

            {indexedDocumentCount === 0 ? (
              <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                <p>
                  You do not have any indexed sources yet. Index a PDF in My
                  Library or save non-empty Notes before asking questions.
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-center gap-4">
                  <Link
                    href="/dashboard/library"
                    className="inline-block font-medium text-amber-300 underline underline-offset-2 hover:text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  >
                    Go to My Library →
                  </Link>
                  <Link
                    href="/dashboard/notes"
                    className="inline-block font-medium text-amber-300 underline underline-offset-2 hover:text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  >
                    Go to Notes →
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-5 grid w-full max-w-xl gap-2 text-left">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isSending}
                    onClick={() => onSelectStarterPrompt(prompt)}
                    className="rounded-lg border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 text-xs text-zinc-300 transition-colors hover:border-indigo-500/40 hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((message) => {
              const isUser = message.role === "user";
              const isInsufficientFallback =
                isInsufficientEvidenceMessage(message);
              const missingHistoricalSources =
                hasMissingHistoricalSources(message);
              const isSourcesCollapsed = collapsedSourcesMsgIds.includes(
                message.id,
              );

              return (
                <article
                  key={message.id}
                  aria-label={isUser ? "Your message" : "Assistant response"}
                  className={`flex min-w-0 flex-col ${
                    isUser ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`w-full min-w-0 max-w-3xl rounded-xl border p-3.5 sm:p-4 ${
                      isUser
                        ? "border-indigo-500/30 bg-indigo-500/10 text-zinc-100 sm:max-w-xl"
                        : isInsufficientFallback
                          ? "border-amber-500/30 bg-amber-500/5 text-zinc-200"
                          : "border-zinc-800 bg-zinc-950/90 text-zinc-200"
                    }`}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-semibold ${
                            isUser ? "text-indigo-300" : "text-zinc-300"
                          }`}
                        >
                          {isUser ? "You" : "Second Brain AI"}
                        </span>

                        {isInsufficientFallback ? (
                          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                            No matching passages
                          </span>
                        ) : !isUser && message.sources.length > 0 ? (
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                            Grounded in {message.sources.length}{" "}
                            {message.sources.length === 1
                              ? "source"
                              : "sources"}
                          </span>
                        ) : null}
                      </div>

                      <time
                        dateTime={message.createdAt}
                        className="text-zinc-500"
                      >
                        {MESSAGE_TIME_FORMATTER.format(
                          new Date(message.createdAt),
                        )}
                      </time>
                    </div>

                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed sm:text-sm">
                        {message.content}
                      </p>
                    ) : (
                      <MarkdownRenderer content={message.content} />
                    )}

                    {missingHistoricalSources ? (
                      <p className="mt-3 rounded-md border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-[11px] text-zinc-400">
                        Cited source excerpts are no longer available because
                        the referenced document or note may have been deleted or
                        re-indexed.
                      </p>
                    ) : null}

                    {message.sources.length > 0 ? (
                      <div className="mt-3.5 border-t border-zinc-800/80 pt-3">
                        <button
                          type="button"
                          aria-expanded={!isSourcesCollapsed}
                          onClick={() => toggleSourcesList(message.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-300 transition-colors hover:text-indigo-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                        >
                          <span>
                            {isSourcesCollapsed
                              ? `Show cited sources (${message.sources.length})`
                              : `Cited sources (${message.sources.length})`}
                          </span>
                        </button>

                        {!isSourcesCollapsed ? (
                          <ul className="mt-2.5 space-y-2">
                            {message.sources.map((citation) => {
                              const sourceKey = `${message.id}:${citation.chunkId}`;
                              const isExpanded =
                                expandedExcerptKeys.includes(sourceKey);
                              const { preview, isTruncated } =
                                buildCitationPreview(citation.content);
                              const isOpening = openingSourceKey === sourceKey;
                              const isNoteCitation =
                                citation.sourceType === "note";

                              return (
                                <li
                                  key={sourceKey}
                                  className="rounded-lg border border-zinc-800/90 bg-zinc-900/60 p-3"
                                >
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="inline-flex items-center rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                                          Source {citation.citationNumber}
                                        </span>
                                        <span
                                          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                            isNoteCitation
                                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                              : "border-zinc-700 bg-zinc-800/80 text-zinc-300"
                                          }`}
                                        >
                                          {isNoteCitation ? "Note" : "PDF"}
                                        </span>
                                        <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-xs font-medium text-zinc-100">
                                          {isNoteCitation ? (
                                            <NotesIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                          ) : (
                                            <DocumentIcon className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                                          )}
                                          <span className="truncate">
                                            {citation.documentTitle}
                                          </span>
                                        </span>
                                        {citation.similarity !== null ? (
                                          <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                                            {Math.round(
                                              citation.similarity * 100,
                                            )}
                                            % match
                                          </span>
                                        ) : null}
                                      </div>

                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-400">
                                        {isNoteCitation ? (
                                          <span>Personal note</span>
                                        ) : (
                                          <span className="truncate">
                                            {citation.fileName}
                                          </span>
                                        )}
                                        {!isNoteCitation &&
                                        citation.pageNumber !== null ? (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="text-zinc-300">
                                              Page {citation.pageNumber}
                                            </span>
                                          </>
                                        ) : null}
                                        <span aria-hidden="true">·</span>
                                        <span>Chunk {citation.chunkIndex}</span>
                                      </div>
                                    </div>

                                    {isNoteCitation ? (
                                      citation.noteId ? (
                                        <Link
                                          href={`/dashboard/notes?note=${encodeURIComponent(citation.noteId)}`}
                                          aria-label={`Open note ${citation.documentTitle}`}
                                          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 transition-colors hover:border-emerald-400/50 hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                                        >
                                          <NotesIcon className="h-3 w-3" />
                                          <span>Open note</span>
                                        </Link>
                                      ) : (
                                        <span className="inline-flex shrink-0 items-center rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-500">
                                          Note unavailable
                                        </span>
                                      )
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={isOpening}
                                        onClick={() =>
                                          handleOpenCitationPdf(
                                            citation,
                                            sourceKey,
                                          )
                                        }
                                        aria-label={
                                          citation.pageNumber !== null
                                            ? `Open ${citation.documentTitle} at page ${citation.pageNumber}`
                                            : `Open ${citation.documentTitle}`
                                        }
                                        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-300 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                                      >
                                        <ExternalLinkIcon className="h-3 w-3" />
                                        <span>
                                          {isOpening
                                            ? "Opening..."
                                            : citation.pageNumber !== null
                                              ? `Open PDF (p. ${citation.pageNumber})`
                                              : "Open PDF"}
                                        </span>
                                      </button>
                                    )}
                                  </div>

                                  <p className="mt-2 whitespace-pre-line break-words text-xs leading-relaxed text-zinc-400">
                                    {isExpanded ? citation.content : preview}
                                  </p>

                                  {isTruncated ? (
                                    <button
                                      type="button"
                                      aria-expanded={isExpanded}
                                      onClick={() => toggleExcerpt(sourceKey)}
                                      className="mt-1.5 text-[11px] font-medium text-indigo-300 hover:text-indigo-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                                    >
                                      {isExpanded ? "Show less" : "Show excerpt"}
                                    </button>
                                  ) : null}
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}

            {pendingQuestion ? (
              <div className="space-y-4">
                <article
                  aria-label="Sending question"
                  className="flex flex-col items-end"
                >
                  <div className="w-full min-w-0 max-w-3xl rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3.5 text-zinc-100 sm:max-w-xl sm:p-4">
                    <div className="mb-1.5 text-[11px] font-semibold text-indigo-300">
                      You
                    </div>
                    <p className="whitespace-pre-wrap break-words text-xs leading-relaxed sm:text-sm">
                      {pendingQuestion}
                    </p>
                  </div>
                </article>

                <div
                  role="status"
                  aria-busy="true"
                  className="max-w-3xl rounded-xl border border-zinc-800 bg-zinc-950/90 p-4"
                >
                  <p className="text-xs font-medium text-zinc-400">
                    Searching your documents and generating a grounded answer...
                  </p>
                  <div className="mt-2.5 space-y-2">
                    <div className="h-3 w-5/6 animate-pulse rounded bg-zinc-800" />
                    <div className="h-3 w-2/3 animate-pulse rounded bg-zinc-800" />
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}

        <div ref={bottomAnchorRef} />
      </div>

      {showJumpToLatest ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <button
            type="button"
            onClick={jumpToLatest}
            className="pointer-events-auto rounded-full border border-zinc-700 bg-zinc-900/95 px-3 py-1 text-xs font-medium text-zinc-200 shadow-lg transition-colors hover:border-indigo-400/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            Jump to latest ↓
          </button>
        </div>
      ) : null}
    </div>
  );
}
