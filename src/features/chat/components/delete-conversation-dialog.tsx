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
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-conversation-title"
        aria-describedby="delete-conversation-description"
        className="relative z-10 w-full max-w-md rounded-xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl"
      >
        <h3
          id="delete-conversation-title"
          className="text-base font-semibold text-zinc-100"
        >
          Delete conversation?
        </h3>
        <p
          id="delete-conversation-description"
          className="mt-2 text-sm leading-relaxed text-zinc-400"
        >
          This will permanently delete{" "}
          <span className="font-medium text-zinc-200">
            {conversationTitle}
          </span>{" "}
          along with its saved messages and citation links.
        </p>

        {errorMessage ? (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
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
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            aria-busy={isDeleting}
            onClick={onConfirm}
            className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            {isDeleting ? "Deleting..." : "Delete conversation"}
          </button>
        </div>
      </div>
    </div>
  );
}
