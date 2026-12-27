"use client";

import Link from "next/link";
import type { FormEvent, KeyboardEvent } from "react";
import { SparklesIcon } from "@/components/ui/icons";
import { CHAT_QUESTION_MAX_LENGTH } from "@/lib/chat/constants";

interface ChatComposerProps {
  readonly question: string;
  readonly onQuestionChange: (value: string) => void;
  readonly matchThreshold: number;
  readonly onMatchThresholdChange: (value: number) => void;
  readonly isSending: boolean;
  readonly sendError: string | null;
  readonly onDismissSendError: () => void;
  readonly cancelNotice: string | null;
  readonly onDismissCancelNotice: () => void;
  readonly isAuthExpired: boolean;
  readonly indexedDocumentCount: number;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
}

const PRECISION_OPTIONS = [
  { value: 0.35, label: "Broad (35%+)" },
  { value: 0.45, label: "Balanced (45% · Default)" },
  { value: 0.6, label: "Focused (60%+)" },
] as const;

export function ChatComposer({
  question,
  onQuestionChange,
  matchThreshold,
  onMatchThresholdChange,
  isSending,
  sendError,
  onDismissSendError,
  cancelNotice,
  onDismissCancelNotice,
  isAuthExpired,
  indexedDocumentCount,
  onSubmit,
  onCancel,
}: ChatComposerProps) {
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isSending) {
      onSubmit();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      if (!isSending) {
        onSubmit();
      }
    }
  };

  return (
    <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 sm:p-4">
      {sendError ? (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3.5 py-2 text-xs text-[var(--status-error-text)]"
        >
          <span>{sendError}</span>
          <div className="flex items-center gap-3">
            {isAuthExpired ? (
              <Link
                href="/login"
                className="font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-vermilion)]"
              >
                Sign in
              </Link>
            ) : null}
            <button
              type="button"
              onClick={onDismissSendError}
              className="font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {cancelNotice ? (
        <div
          role="status"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2 text-xs text-[var(--status-warn-text)]"
        >
          <span>{cancelNotice}</span>
          <button
            type="button"
            onClick={onDismissCancelNotice}
            className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <form onSubmit={handleFormSubmit} className="space-y-2.5">
        <div>
          <label htmlFor="rag-chat-question" className="sr-only">
            Ask a question about your uploaded documents
          </label>
          <textarea
            id="rag-chat-question"
            rows={2}
            maxLength={CHAT_QUESTION_MAX_LENGTH}
            disabled={isSending}
            value={question}
            onChange={(event) => onQuestionChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              indexedDocumentCount > 0
                ? "Ask a question about your PDFs and notes... (Enter to send, Shift+Enter for newline)"
                : "Ask a question (index PDFs or notes for grounded answers)..."
            }
            className="w-full resize-y rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-subtle)] transition-colors focus:border-[var(--accent-cobalt)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cobalt)]/25 disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <div className="flex flex-col gap-2.5 text-xs text-[var(--text-muted)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start sm:gap-3">
            <label
              htmlFor="chat-retrieval-precision"
              className="inline-flex items-center gap-2"
              title="Minimum cosine similarity required for document chunks to be included as grounded sources."
            >
              <span className="whitespace-nowrap font-mono text-[11px] uppercase tracking-wider text-[var(--text-subtle)]">
                Retrieval precision
              </span>
              <select
                id="chat-retrieval-precision"
                name="matchThreshold"
                aria-label="Retrieval precision"
                disabled={isSending}
                value={matchThreshold}
                onChange={(event) =>
                  onMatchThresholdChange(Number(event.target.value))
                }
                className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-ink)] focus:border-[var(--accent-cobalt)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cobalt)]/25 disabled:opacity-60"
              >
                {PRECISION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <span className="font-mono text-[11px] text-[var(--text-subtle)]">
              {question.length}/{CHAT_QUESTION_MAX_LENGTH}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2">
            {isSending ? (
              <button
                type="button"
                onClick={onCancel}
                className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
              >
                Stop waiting
              </button>
            ) : null}

            <button
              type="submit"
              disabled={isSending || question.trim().length === 0}
              aria-busy={isSending}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-cobalt)] px-3.5 py-1.5 text-xs font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface-muted)]"
            >
              <SparklesIcon className="h-3.5 w-3.5" />
              <span>{isSending ? "Thinking..." : "Send"}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
