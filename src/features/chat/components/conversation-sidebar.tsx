"use client";

import { useState, type FormEvent } from "react";
import { ChatIcon, PlusIcon, RefreshIcon, TrashIcon } from "@/components/ui/icons";
import { DeleteConversationDialog } from "@/features/chat/components/delete-conversation-dialog";
import { CONVERSATION_TITLE_MAX_LENGTH } from "@/lib/chat/constants";
import type { ConversationSummary } from "@/types/chat";

interface ConversationSidebarProps {
  readonly conversations: readonly ConversationSummary[];
  readonly activeConversationId: string | null;
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly isSending: boolean;
  readonly onSelectConversation: (conversationId: string) => void;
  readonly onNewChat: () => void;
  readonly onRefresh: () => void;
  readonly onRenameConversation: (
    conversationId: string,
    title: string,
  ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }>;
  readonly onDeleteConversation: (
    conversationId: string,
  ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }>;
}

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});

export function ConversationSidebar({
  conversations,
  activeConversationId,
  isLoading,
  error,
  isSending,
  onSelectConversation,
  onNewChat,
  onRefresh,
  onRenameConversation,
  onDeleteConversation,
}: ConversationSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);

  const [pendingDelete, setPendingDelete] =
    useState<ConversationSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const startRename = (conversation: ConversationSummary) => {
    setEditingId(conversation.id);
    setEditingTitle(conversation.title);
    setRenameError(null);
  };

  const cancelRename = () => {
    if (isRenaming) {
      return;
    }
    setEditingId(null);
    setEditingTitle("");
    setRenameError(null);
  };

  const handleRenameSubmit = async (
    event: FormEvent<HTMLFormElement>,
    conversationId: string,
  ) => {
    event.preventDefault();
    if (isRenaming) {
      return;
    }

    setIsRenaming(true);
    setRenameError(null);

    const result = await onRenameConversation(conversationId, editingTitle);
    setIsRenaming(false);

    if (!result.ok) {
      setRenameError(result.error);
      return;
    }

    setEditingId(null);
    setEditingTitle("");
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || isDeleting) {
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);

    const result = await onDeleteConversation(pendingDelete.id);
    setIsDeleting(false);

    if (!result.ok) {
      setDeleteError(result.error);
      return;
    }

    setPendingDelete(null);
  };

  return (
    <aside
      aria-label="Conversation history"
      className="flex flex-col rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="truncate font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">
            Conversations
          </h2>
          <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted)]">
            {conversations.length}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={isLoading}
            onClick={onRefresh}
            aria-label="Refresh conversations"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--accent-cobalt)] hover:text-[var(--text-ink)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            <RefreshIcon className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={isSending}
            onClick={onNewChat}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-[var(--accent-cobalt)] px-2.5 py-1 text-xs font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            <PlusIcon className="h-3.5 w-3.5 shrink-0" />
            <span>New chat</span>
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="m-3 flex items-center justify-between gap-2 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className="max-h-72 overflow-y-auto p-2.5 lg:max-h-[34rem]">
        {isLoading && conversations.length === 0 ? (
          <div className="space-y-2 p-1" role="status" aria-busy="true">
            <div className="h-12 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            <div className="h-12 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
            <div className="h-12 animate-pulse rounded bg-[var(--bg-surface-muted)]" />
          </div>
        ) : conversations.length === 0 ? (
          <div className="flex flex-col items-center px-3 py-8 text-center">
            <span className="flex h-9 w-9 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-subtle)]">
              <ChatIcon className="h-4 w-4" />
            </span>
            <p className="mt-2.5 font-serif text-sm font-medium text-[var(--text-ink)]">
              No saved chats yet
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
              Ask a question about your indexed PDFs and notes to start a thread.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-hairline)]">
            {conversations.map((conversation) => {
              const isActive = conversation.id === activeConversationId;
              const isEditingThis = editingId === conversation.id;

              if (isEditingThis) {
                return (
                  <li
                    key={conversation.id}
                    className="rounded border border-[var(--accent-cobalt)] bg-[var(--bg-canvas)] p-2.5"
                  >
                    <form
                      onSubmit={(event) =>
                        handleRenameSubmit(event, conversation.id)
                      }
                      className="space-y-2"
                    >
                      <label
                        htmlFor={`rename-input-${conversation.id}`}
                        className="sr-only"
                      >
                        Conversation title
                      </label>
                      <input
                        id={`rename-input-${conversation.id}`}
                        type="text"
                        autoFocus
                        maxLength={CONVERSATION_TITLE_MAX_LENGTH}
                        value={editingTitle}
                        disabled={isRenaming}
                        onChange={(event) => setEditingTitle(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            event.preventDefault();
                            cancelRename();
                          }
                        }}
                        className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-ink)] focus:border-[var(--accent-cobalt)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-cobalt)]"
                      />
                      {renameError ? (
                        <p className="text-[11px] font-medium text-[var(--status-error-text)]">
                          {renameError}
                        </p>
                      ) : null}
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={isRenaming}
                          onClick={cancelRename}
                          className="rounded px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={isRenaming}
                          className="rounded bg-[var(--accent-cobalt)] px-2.5 py-1 text-[11px] font-medium text-[#FDFBF7] hover:bg-[var(--accent-cobalt-hover)] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
                        >
                          {isRenaming ? "Saving..." : "Save"}
                        </button>
                      </div>
                    </form>
                  </li>
                );
              }

              return (
                <li
                  key={conversation.id}
                  className="group relative py-1 first:pt-0 last:pb-0"
                >
                  <div
                    className={`relative flex items-start justify-between gap-1.5 rounded p-2.5 transition-colors ${
                      isActive
                        ? "bg-[var(--bg-periwinkle)]"
                        : "hover:bg-[var(--bg-surface-muted)]/55"
                    }`}
                  >
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-[var(--accent-cobalt)]"
                      />
                    ) : null}
                    <button
                      type="button"
                      disabled={isSending}
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => onSelectConversation(conversation.id)}
                      className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
                    >
                      <p
                        className={`truncate text-xs font-medium ${
                          isActive
                            ? "text-[var(--accent-cobalt-ink)]"
                            : "text-[var(--text-ink)]"
                        }`}
                        title={conversation.title}
                      >
                        {conversation.title}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-[var(--text-subtle)]">
                        {DATE_TIME_FORMATTER.format(
                          new Date(conversation.updatedAt),
                        )}
                      </p>
                    </button>

                    <div className="flex shrink-0 items-center gap-1 opacity-100 sm:opacity-75 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => startRename(conversation)}
                        aria-label={`Rename ${conversation.title}`}
                        className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-ink)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => {
                          setDeleteError(null);
                          setPendingDelete(conversation);
                        }}
                        aria-label={`Delete ${conversation.title}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error-text)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-vermilion)]"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {pendingDelete ? (
        <DeleteConversationDialog
          conversationTitle={pendingDelete.title}
          isDeleting={isDeleting}
          errorMessage={deleteError}
          onConfirm={handleConfirmDelete}
          onCancel={() => {
            if (!isDeleting) {
              setPendingDelete(null);
              setDeleteError(null);
            }
          }}
        />
      ) : null}
    </aside>
  );
}
