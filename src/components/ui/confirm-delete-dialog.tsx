"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface ConfirmDeleteDialogProps {
  readonly titleId: string;
  readonly descriptionId: string;
  readonly title: string;
  readonly description: ReactNode;
  readonly confirmLabel: string;
  readonly isDeleting: boolean;
  readonly errorMessage: string | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

const DIALOG_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ConfirmDeleteDialog({
  titleId,
  descriptionId,
  title,
  description,
  confirmLabel,
  isDeleting,
  errorMessage,
  onConfirm,
  onCancel,
}: ConfirmDeleteDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  const isDeletingRef = useRef(isDeleting);

  useEffect(() => {
    onCancelRef.current = onCancel;
    isDeletingRef.current = isDeleting;
  }, [onCancel, isDeleting]);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isDeletingRef.current) {
        event.preventDefault();
        onCancelRef.current();
        return;
      }

      if (event.key === "Tab" && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            DIALOG_FOCUSABLE_SELECTOR,
          ),
        );

        if (focusable.length === 0) {
          event.preventDefault();
          dialogRef.current.focus();
          return;
        }

        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        const activeElement = document.activeElement;

        if (!dialogRef.current.contains(activeElement)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
          return;
        }

        if (event.shiftKey && activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, []);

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
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative z-10 w-full max-w-md rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-dialog)] focus:outline-none"
      >
        <h3
          id={titleId}
          className="font-serif text-lg font-semibold text-[var(--text-ink)]"
        >
          {title}
        </h3>
        <p
          id={descriptionId}
          className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]"
        >
          {description}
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
            {isDeleting ? "Deleting..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
