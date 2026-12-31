"use client";

import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";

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
  return (
    <ConfirmDeleteDialog
      titleId="delete-conversation-title"
      descriptionId="delete-conversation-description"
      title="Delete conversation?"
      description={
        <>
          This will permanently delete{" "}
          <span className="font-semibold text-[var(--text-ink)]">
            {conversationTitle}
          </span>{" "}
          along with its saved messages and citation links.
        </>
      }
      confirmLabel="Delete conversation"
      isDeleting={isDeleting}
      errorMessage={errorMessage}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
