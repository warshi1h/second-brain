"use client";

import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";

interface DeleteDocumentDialogProps {
  readonly documentTitle: string;
  readonly isDeleting: boolean;
  readonly errorMessage: string | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function DeleteDocumentDialog({
  documentTitle,
  isDeleting,
  errorMessage,
  onConfirm,
  onCancel,
}: DeleteDocumentDialogProps) {
  return (
    <ConfirmDeleteDialog
      titleId="delete-doc-title"
      descriptionId="delete-doc-description"
      title="Delete document?"
      description={
        <>
          This will permanently delete{" "}
          <span className="font-semibold text-[var(--text-ink)]">
            {documentTitle}
          </span>{" "}
          from your library and private storage.
        </>
      }
      confirmLabel="Delete document"
      isDeleting={isDeleting}
      errorMessage={errorMessage}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
