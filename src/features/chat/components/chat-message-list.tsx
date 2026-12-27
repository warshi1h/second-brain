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
    <div className="relative flex min-h-0 flex-1 flex-col bg-[var(--bg-canvas)]">
      {sourceOpenError ? (
        <div
          role="alert"
          className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3.5 py-2 text-xs text-[var(--status-error-text)]"
        >
          <span>{sourceOpenError}</span>
          <button
            type="button"
            onClick={() => setSourceOpenError(null)}
            className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6"
      >
        {isLoadingThread ? (
          <div role="status" aria-busy="true" className="space-y-4">
            <div className="ml-auto h-16 w-2/3 animate-pulse rounded-lg bg-[var(--bg-periwinkle)]" />
            <div className="h-32 w-4/5 animate-pulse rounded-lg bg-[var(--bg-surface-muted)]" />
            <div className="ml-auto h-14 w-1/2 animate-pulse rounded-lg bg-[var(--bg-periwinkle)]" />
          </div>
        ) : threadError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 text-sm text-[var(--status-error-text)]"
          >
            <span>{threadError}</span>
            <button
              type="button"
              onClick={onRetryLoadThread}
              className="rounded border border-[var(--status-error-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--status-error-text)] hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-vermilion)]"
            >
              Retry
            </button>
          </div>
        ) : messages.length === 0 && !pendingQuestion ? (
          <div className="flex h-full flex-col items-center justify-center py-8 text-center">
            <SparklesIcon className="h-5 w-5 text-[var(--accent-cobalt)]" />
            <h3 className="mt-3 font-serif text-lg font-medium text-[var(--text-ink)]">
              Ask questions grounded in your PDFs &amp; notes
            </h3>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
              Answers are synthesized strictly from retrieved passages across
              your indexed PDFs and personal notes, with source-level citations.
            </p>

            {indexedDocumentCount === 0 ? (
              <div className="mt-5 rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-xs text-[var(--status-warn-text)]">
                <p>
                  You do not have any indexed sources yet. Index a PDF in My
                  Library or save non-empty Notes before asking questions.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-4">
                  <Link
                    href="/dashboard/library"
                    className="inline-block font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
                  >
                    Go to My Library →
                  </Link>
                  <Link
                    href="/dashboard/notes"
                    className="inline-block font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
                  >
                    Go to Notes →
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-6 grid w-full max-w-xl gap-2 text-left">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isSending}
                    onClick={() => onSelectStarterPrompt(prompt)}
                    className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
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
                    className={`w-full min-w-0 max-w-3xl rounded-lg p-4 sm:p-5 ${
                      isUser
                        ? "bg-[var(--bg-periwinkle)] text-[var(--text-ink)] sm:max-w-xl"
                        : isInsufficientFallback
                          ? "border border-[var(--status-warn-border)] border-l-2 border-l-[var(--accent-vermilion)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                          : "border border-[var(--border-hairline)] border-l-2 border-l-[var(--accent-cobalt)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                    }`}
                  >
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-mono font-semibold uppercase tracking-wider ${
                            isUser
                              ? "text-[var(--accent-cobalt-ink)]"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          {isUser ? "You" : "Second Brain AI"}
                        </span>

                        {isInsufficientFallback ? (
                          <span className="rounded border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--status-warn-text)]">
                            No matching passages
                          </span>
                        ) : !isUser && message.sources.length > 0 ? (
                          <span className="rounded border border-[var(--accent-citrus-border)] bg-[var(--accent-citrus)] px-2 py-0.5 font-mono text-[10px] font-medium text-[#17243A]">
                            Grounded in {message.sources.length}{" "}
                            {message.sources.length === 1
                              ? "source"
                              : "sources"}
                          </span>
                        ) : null}
                      </div>

                      <time
                        dateTime={message.createdAt}
                        className="font-mono text-[10px] text-[var(--text-subtle)]"
                      >
                        {MESSAGE_TIME_FORMATTER.format(
                          new Date(message.createdAt),
                        )}
                      </time>
                    </div>

                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--text-ink)] sm:text-sm">
                        {message.content}
                      </p>
                    ) : (
                      <MarkdownRenderer content={message.content} />
                    )}

                    {missingHistoricalSources ? (
                      <p className="mt-3 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-3 py-2 text-[11px] text-[var(--text-muted)]">
                        Cited source excerpts are no longer available because
                        the referenced document or note may have been deleted or
                        re-indexed.
                      </p>
                    ) : null}

                    {message.sources.length > 0 ? (
                      <div className="mt-4 border-t border-[var(--border-hairline)] pt-3.5">
                        <button
                          type="button"
                          aria-expanded={!isSourcesCollapsed}
                          onClick={() => toggleSourcesList(message.id)}
                          className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[var(--accent-cobalt-ink)] transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
                        >
                          <span>
                            {isSourcesCollapsed
                              ? `Show cited sources (${message.sources.length})`
                              : `Cited sources (${message.sources.length})`}
                          </span>
                        </button>

                        {!isSourcesCollapsed ? (
                          <ul className="mt-3 divide-y divide-[var(--border-hairline)]">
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
                                  className="py-3 first:pt-1 last:pb-0"
                                >
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="inline-flex items-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-ink)]">
                                          Source {citation.citationNumber}
                                        </span>
                                        <span
                                          className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${
                                            isNoteCitation
                                              ? "border-[var(--accent-citrus-border)] bg-[var(--accent-citrus)] text-[#17243A]"
                                              : "border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] text-[var(--accent-cobalt-ink)]"
                                          }`}
                                        >
                                          {isNoteCitation ? "Note" : "PDF"}
                                        </span>
                                        <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 font-serif text-sm font-medium text-[var(--text-ink)]">
                                          {isNoteCitation ? (
                                            <NotesIcon className="h-3.5 w-3.5 shrink-0 text-[var(--accent-cobalt)]" />
                                          ) : (
                                            <DocumentIcon className="h-3.5 w-3.5 shrink-0 text-[var(--accent-cobalt)]" />
                                          )}
                                          <span className="truncate">
                                            {citation.documentTitle}
                                          </span>
                                        </span>
                                        {citation.similarity !== null ? (
                                          <span className="rounded border border-[var(--status-ready-border)] bg-[var(--status-ready-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--status-ready-text)]">
                                            {Math.round(
                                              citation.similarity * 100,
                                            )}
                                            % match
                                          </span>
                                        ) : null}
                                      </div>

                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-[var(--text-subtle)]">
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
                                            <span className="rounded bg-[var(--bg-periwinkle)] px-1.5 py-0.5 font-medium text-[var(--accent-cobalt-ink)]">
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
                                          className="inline-flex shrink-0 items-center gap-1.5 rounded border border-[var(--status-ready-border)] bg-[var(--status-ready-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--status-ready-text)] transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
                                        >
                                          <NotesIcon className="h-3 w-3" />
                                          <span>Open note</span>
                                        </Link>
                                      ) : (
                                        <span className="inline-flex shrink-0 items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2.5 py-1 text-[11px] text-[var(--text-subtle)]">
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
                                        className="inline-flex shrink-0 items-center gap-1.5 rounded border border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-cobalt-ink)] transition-colors hover:bg-[var(--bg-periwinkle-strong)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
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

                                  <p className="mt-2.5 whitespace-pre-line break-words border-l-2 border-[var(--border-hairline)] pl-2.5 text-xs leading-relaxed text-[var(--text-muted)]">
                                    {isExpanded ? citation.content : preview}
                                  </p>

                                  {isTruncated ? (
                                    <button
                                      type="button"
                                      aria-expanded={isExpanded}
                                      onClick={() => toggleExcerpt(sourceKey)}
                                      className="mt-1.5 text-[11px] font-medium text-[var(--accent-cobalt-ink)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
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
                  <div className="w-full min-w-0 max-w-3xl rounded-lg border border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] p-4 text-[var(--text-ink)] sm:max-w-xl">
                    <div className="mb-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-cobalt-ink)]">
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
                  className="max-w-3xl rounded-lg border border-[var(--border-strong)] border-l-2 border-l-[var(--accent-cobalt)] bg-[var(--bg-surface)] p-4"
                >
                  <p className="font-mono text-xs font-medium text-[var(--text-muted)]">
                    Searching your documents and generating a grounded answer...
                  </p>
                  <div className="mt-3 space-y-2">
                    <div className="h-3 w-5/6 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
                    <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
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
            className="pointer-events-auto rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs font-medium text-[var(--text-ink)] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            Jump to latest ↓
          </button>
        </div>
      ) : null}
    </div>
  );
}
