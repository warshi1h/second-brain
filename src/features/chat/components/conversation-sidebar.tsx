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
      className="flex flex-col rounded-xl border border-zinc-800/80 bg-zinc-900/50"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-3.5 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Conversations
          </h2>
          <span className="rounded-full border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
            {conversations.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isLoading}
            onClick={onRefresh}
            aria-label="Refresh conversations"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <RefreshIcon className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={isSending}
            onClick={onNewChat}
            className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-300 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>New chat</span>
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="m-3 flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 font-medium underline underline-offset-2 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className="max-h-72 overflow-y-auto p-2 lg:max-h-[34rem]">
        {isLoading && conversations.length === 0 ? (
          <div className="space-y-2 p-1" role="status" aria-busy="true">
            <div className="h-12 animate-pulse rounded-lg bg-zinc-800/50" />
            <div className="h-12 animate-pulse rounded-lg bg-zinc-800/50" />
            <div className="h-12 animate-pulse rounded-lg bg-zinc-800/50" />
          </div>
        ) : conversations.length === 0 ? (
          <div className="flex flex-col items-center px-3 py-8 text-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-500">
              <ChatIcon className="h-4 w-4" />
            </span>
            <p className="mt-2.5 text-xs font-medium text-zinc-300">
              No saved chats yet
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
              Ask a question about your indexed PDFs to start a conversation.
            </p>
          </div>
        ) : (
          <ul className="space-y-1">
            {conversations.map((conversation) => {
              const isActive = conversation.id === activeConversationId;
              const isEditingThis = editingId === conversation.id;

              if (isEditingThis) {
                return (
                  <li
                    key={conversation.id}
                    className="rounded-lg border border-indigo-500/40 bg-zinc-950 p-2"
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
                        className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-400"
                      />
                      {renameError ? (
                        <p className="text-[11px] text-rose-300">
                          {renameError}
                        </p>
                      ) : null}
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={isRenaming}
                          onClick={cancelRename}
                          className="rounded px-2 py-1 text-[11px] font-medium text-zinc-400 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={isRenaming}
                          className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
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
                  className={`group rounded-lg border transition-colors ${
                    isActive
                      ? "border-indigo-500/40 bg-indigo-500/10"
                      : "border-transparent hover:border-zinc-800 hover:bg-zinc-950/60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5 p-2.5">
                    <button
                      type="button"
                      disabled={isSending}
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => onSelectConversation(conversation.id)}
                      className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                    >
                      <p
                        className={`truncate text-xs font-medium ${
                          isActive ? "text-indigo-200" : "text-zinc-200"
                        }`}
                        title={conversation.title}
                      >
                        {conversation.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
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
                        className="rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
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
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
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
