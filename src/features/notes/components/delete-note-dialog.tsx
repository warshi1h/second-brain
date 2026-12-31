"use client";

import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";

interface DeleteNoteDialogProps {
  readonly noteTitle: string;
  readonly isDeleting: boolean;
  readonly errorMessage: string | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function DeleteNoteDialog({
  noteTitle,
  isDeleting,
  errorMessage,
  onConfirm,
  onCancel,
}: DeleteNoteDialogProps) {
  return (
    <ConfirmDeleteDialog
      titleId="delete-note-title"
      descriptionId="delete-note-description"
      title="Delete note?"
      description={
        <>
          This will permanently delete{" "}
          <span className="font-semibold text-[var(--text-ink)]">
            {noteTitle}
          </span>{" "}
          along with its indexed search chunks and chat citation references.
        </>
      }
      confirmLabel="Delete note"
      isDeleting={isDeleting}
      errorMessage={errorMessage}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
