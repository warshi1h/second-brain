"use client";

import { useEffect, useRef } from "react";

interface DeleteConversationDialogProps {
  readonly conversationTitle: string;
  readonly isDeleting: boolean;
  readonly errorMessage: string | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function DeleteConversationDialog({
  conversationTitle,
  isDeleting,
  errorMessage,
  onConfirm,
  onCancel,
}: DeleteConversationDialogProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isDeleting) {
        event.preventDefault();
        onCancel();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDeleting, onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        onClick={() => {
          if (!isDeleting) {
            onCancel();
          }
        }}
        className="fixed inset-0 bg-[var(--bg-overlay)]"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-conversation-title"
        aria-describedby="delete-conversation-description"
        className="relative z-10 w-full max-w-md rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-dialog)]"
      >
        <h3
          id="delete-conversation-title"
          className="font-serif text-lg font-semibold text-[var(--text-ink)]"
        >
          Delete conversation?
        </h3>
        <p
          id="delete-conversation-description"
          className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]"
        >
          This will permanently delete{" "}
          <span className="font-semibold text-[var(--text-ink)]">
            {conversationTitle}
          </span>{" "}
          along with its saved messages and citation links.
        </p>

        {errorMessage ? (
          <p
            role="alert"
            className="mt-3 rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
          >
            {errorMessage}
          </p>
        ) : null}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            aria-busy={isDeleting}
            onClick={onConfirm}
            className="rounded-md bg-[var(--accent-vermilion)] px-3.5 py-2 text-xs font-semibold text-[#17243A] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-vermilion)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
          >
            {isDeleting ? "Deleting..." : "Delete conversation"}
          </button>
        </div>
      </div>
    </div>
  );
}
