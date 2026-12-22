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
    <div className="border-t border-zinc-800/80 bg-zinc-900/40 p-3.5 sm:p-4">
      {sendError ? (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200"
        >
          <span>{sendError}</span>
          <div className="flex items-center gap-3">
            {isAuthExpired ? (
              <Link
                href="/login"
                className="font-medium text-rose-100 underline underline-offset-2 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
              >
                Sign in
              </Link>
            ) : null}
            <button
              type="button"
              onClick={onDismissSendError}
              className="font-medium text-rose-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {cancelNotice ? (
        <div
          role="status"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
        >
          <span>{cancelNotice}</span>
          <button
            type="button"
            onClick={onDismissCancelNotice}
            className="shrink-0 font-medium text-amber-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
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
            className="w-full resize-y rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor="chat-retrieval-precision"
              className="inline-flex items-center gap-2"
              title="Minimum cosine similarity required for document chunks to be included as grounded sources."
            >
              <span>Retrieval precision</span>
              <select
                id="chat-retrieval-precision"
                name="matchThreshold"
                aria-label="Retrieval precision"
                disabled={isSending}
                value={matchThreshold}
                onChange={(event) =>
                  onMatchThresholdChange(Number(event.target.value))
                }
                className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 focus:border-indigo-500/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60"
              >
                {PRECISION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <span className="text-[11px] text-zinc-500">
              {question.length}/{CHAT_QUESTION_MAX_LENGTH}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {isSending ? (
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                Stop waiting
              </button>
            ) : null}

            <button
              type="submit"
              disabled={isSending || question.trim().length === 0}
              aria-busy={isSending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
