"use client";

import { useState } from "react";
import { ChatIcon, PlusIcon, RefreshIcon } from "@/components/ui/icons";
import { ChatComposer } from "@/features/chat/components/chat-composer";
import { ChatMessageList } from "@/features/chat/components/chat-message-list";
import { ConversationSidebar } from "@/features/chat/components/conversation-sidebar";
import { useRagChat } from "@/features/chat/hooks/use-rag-chat";
import type { ConversationDetail, ConversationSummary } from "@/types/chat";

interface ChatWorkspaceProps {
  readonly initialConversations: readonly ConversationSummary[];
  readonly initialConversationDetail: ConversationDetail | null;
  readonly initialRequestedConversationId: string | null;
  readonly initialError: string | null;
  readonly indexedDocumentCount: number;
}

export function ChatWorkspace({
  initialConversations,
  initialConversationDetail,
  initialRequestedConversationId,
  initialError,
  indexedDocumentCount,
}: ChatWorkspaceProps) {
  const [showMobileHistory, setShowMobileHistory] = useState(false);

  const {
    conversations,
    isLoadingConversations,
    conversationsError,
    activeConversationId,
    messages,
    isLoadingThread,
    threadError,
    draftQuestion,
    setDraftQuestion,
    matchThreshold,
    setMatchThreshold,
    isSending,
    pendingQuestion,
    sendError,
    setSendError,
    cancelNotice,
    setCancelNotice,
    isAuthExpired,
    refreshConversations,
    selectConversation,
    startNewChat,
    sendMessage,
    cancelSending,
    renameConversation,
    deleteConversation,
  } = useRagChat({
    initialConversations,
    initialConversationDetail,
    initialRequestedConversationId,
    initialError,
  });

  const activeConversation = conversations.find(
    (item) => item.id === activeConversationId,
  );

  const handleSelectConversation = (conversationId: string) => {
    setShowMobileHistory(false);
    void selectConversation(conversationId);
  };

  const handleNewChat = () => {
    setShowMobileHistory(false);
    startNewChat();
  };

  return (
    <div className="space-y-4">
      {/* Mobile conversation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2.5 lg:hidden">
        <button
          type="button"
          aria-expanded={showMobileHistory}
          onClick={() => setShowMobileHistory((prev) => !prev)}
          className="inline-flex items-center gap-2 text-xs font-medium text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <ChatIcon className="h-4 w-4 text-indigo-400" />
          <span>
            {showMobileHistory
              ? "Hide history"
              : `Conversations (${conversations.length})`}
          </span>
        </button>

        <button
          type="button"
          disabled={isSending}
          onClick={handleNewChat}
          className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <PlusIcon className="h-3.5 w-3.5" />
          <span>New chat</span>
        </button>
      </div>

      {showMobileHistory ? (
        <div className="lg:hidden">
          <ConversationSidebar
            conversations={conversations}
            activeConversationId={activeConversationId}
            isLoading={isLoadingConversations}
            error={conversationsError}
            isSending={isSending}
            onSelectConversation={handleSelectConversation}
            onNewChat={handleNewChat}
            onRefresh={() => void refreshConversations()}
            onRenameConversation={renameConversation}
            onDeleteConversation={deleteConversation}
          />
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
        <div className="hidden lg:block">
          <ConversationSidebar
            conversations={conversations}
            activeConversationId={activeConversationId}
            isLoading={isLoadingConversations}
            error={conversationsError}
            isSending={isSending}
            onSelectConversation={handleSelectConversation}
            onNewChat={handleNewChat}
            onRefresh={() => void refreshConversations()}
            onRenameConversation={renameConversation}
            onDeleteConversation={deleteConversation}
          />
        </div>

        <section
          aria-label="AI assistant conversation"
          className="flex min-h-[34rem] flex-col overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/50 lg:h-[40rem]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-zinc-100">
                {activeConversation ? activeConversation.title : "New Chat"}
              </h2>
              <p className="text-[11px] text-zinc-500">
                {indexedDocumentCount}{" "}
                {indexedDocumentCount === 1
                  ? "indexed source available"
                  : "indexed sources available"}
              </p>
            </div>

            {activeConversationId ? (
              <button
                type="button"
                disabled={isLoadingThread || isSending}
                onClick={() => void selectConversation(activeConversationId)}
                aria-label="Reload active conversation"
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <RefreshIcon className="h-3 w-3" />
                <span>Reload</span>
              </button>
            ) : null}
          </div>

          <ChatMessageList
            messages={messages}
            isLoadingThread={isLoadingThread}
            threadError={threadError}
            isSending={isSending}
            pendingQuestion={pendingQuestion}
            indexedDocumentCount={indexedDocumentCount}
            onSelectStarterPrompt={(prompt) => void sendMessage(prompt)}
            onRetryLoadThread={() => {
              if (activeConversationId) {
                void selectConversation(activeConversationId);
              }
            }}
          />

          <ChatComposer
            question={draftQuestion}
            onQuestionChange={setDraftQuestion}
            matchThreshold={matchThreshold}
            onMatchThresholdChange={setMatchThreshold}
            isSending={isSending}
            sendError={sendError}
            onDismissSendError={() => setSendError(null)}
            cancelNotice={cancelNotice}
            onDismissCancelNotice={() => setCancelNotice(null)}
            isAuthExpired={isAuthExpired}
            indexedDocumentCount={indexedDocumentCount}
            onSubmit={() => void sendMessage()}
            onCancel={cancelSending}
          />
        </section>
      </div>
    </div>
  );
}
