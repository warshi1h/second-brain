"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CHAT_DEFAULT_MATCH_COUNT,
  CHAT_DEFAULT_MATCH_THRESHOLD,
} from "@/lib/chat/constants";
import {
  formatChatApiError,
  sortConversationsByUpdatedAt,
  upsertConversationSummary,
} from "@/lib/chat/ui";
import {
  validateAskChatRequest,
  validateConversationTitle,
} from "@/lib/chat/validation";
import type {
  AskChatResponse,
  ChatMessageRecord,
  ConversationDetail,
  ConversationSummary,
} from "@/types/chat";

const ACTIVE_CONVERSATION_STORAGE_KEY = "second-brain:active-chat-id";

function readStoredConversationId(): string | null {
  try {
    return window.sessionStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredConversationId(conversationId: string | null): void {
  try {
    if (conversationId) {
      window.sessionStorage.setItem(
        ACTIVE_CONVERSATION_STORAGE_KEY,
        conversationId,
      );
    } else {
      window.sessionStorage.removeItem(ACTIVE_CONVERSATION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures in restricted browsing contexts.
  }
}

interface UseRagChatOptions {
  readonly initialConversations: readonly ConversationSummary[];
  readonly initialConversationDetail: ConversationDetail | null;
  readonly initialRequestedConversationId: string | null;
  readonly initialError: string | null;
}

export function useRagChat({
  initialConversations,
  initialConversationDetail,
  initialRequestedConversationId,
  initialError,
}: UseRagChatOptions) {
  const router = useRouter();

  const [conversations, setConversations] = useState<ConversationSummary[]>(() =>
    sortConversationsByUpdatedAt(initialConversations),
  );
  const [isLoadingConversations, setIsLoadingConversations] = useState(false);
  const [conversationsError, setConversationsError] = useState<string | null>(
    null,
  );

  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(() => initialConversationDetail?.conversation.id ?? null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>(() =>
    initialConversationDetail?.messages
      ? [...initialConversationDetail.messages]
      : [],
  );
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(initialError);

  const [draftQuestion, setDraftQuestion] = useState("");
  const [matchThreshold, setMatchThreshold] = useState<number>(
    CHAT_DEFAULT_MATCH_THRESHOLD,
  );
  const [matchCount] = useState<number>(CHAT_DEFAULT_MATCH_COUNT);

  const [isSending, setIsSending] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  const [isAuthExpired, setIsAuthExpired] = useState(false);

  const listAbortRef = useRef<AbortController | null>(null);
  const listRequestIdRef = useRef(0);
  const threadAbortRef = useRef<AbortController | null>(null);
  const threadRequestIdRef = useRef(0);
  const sendAbortRef = useRef<AbortController | null>(null);
  const sendRequestIdRef = useRef(0);
  const hasRestoredFallbackRef = useRef(false);

  useEffect(() => {
    return () => {
      listRequestIdRef.current += 1;
      threadRequestIdRef.current += 1;
      sendRequestIdRef.current += 1;
      listAbortRef.current?.abort();
      threadAbortRef.current?.abort();
      sendAbortRef.current?.abort();
    };
  }, []);

  const syncConversationRoute = useCallback(
    (conversationId: string | null) => {
      writeStoredConversationId(conversationId);
      const targetUrl = conversationId
        ? `/dashboard/chat?c=${encodeURIComponent(conversationId)}`
        : "/dashboard/chat";
      router.replace(targetUrl, { scroll: false });
    },
    [router],
  );

  const refreshConversations = useCallback(async () => {
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const requestId = ++listRequestIdRef.current;

    setIsLoadingConversations(true);
    setConversationsError(null);

    try {
      const res = await fetch("/api/ai/conversations", {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });

      const payload = (await res.json().catch(() => null)) as
        | { readonly conversations?: ConversationSummary[] }
        | { readonly error?: unknown }
        | null;

      if (controller.signal.aborted || requestId !== listRequestIdRef.current) {
        return;
      }

      if (!res.ok) {
        if (res.status === 401) {
          setIsAuthExpired(true);
        }
        setConversationsError(
          formatChatApiError(
            res.status,
            payload,
            "Unable to load conversation history.",
          ),
        );
        return;
      }

      if (
        !payload ||
        typeof payload !== "object" ||
        !("conversations" in payload) ||
        !Array.isArray(payload.conversations)
      ) {
        setConversationsError("Received an unexpected conversation list.");
        return;
      }

      setConversations(sortConversationsByUpdatedAt(payload.conversations));
    } catch (caught) {
      if (
        controller.signal.aborted ||
        requestId !== listRequestIdRef.current ||
        (caught instanceof DOMException && caught.name === "AbortError")
      ) {
        return;
      }

      setConversationsError(
        "Network error while loading your conversations. Please retry.",
      );
    } finally {
      if (listAbortRef.current === controller) {
        listAbortRef.current = null;
      }
      if (requestId === listRequestIdRef.current) {
        setIsLoadingConversations(false);
      }
    }
  }, []);

  const selectConversation = useCallback(
    async (
      conversationId: string,
      options?: { readonly syncUrl?: boolean },
    ) => {
      threadAbortRef.current?.abort();
      const controller = new AbortController();
      threadAbortRef.current = controller;
      const requestId = ++threadRequestIdRef.current;

      setActiveConversationId(conversationId);
      setIsLoadingThread(true);
      setThreadError(null);
      setSendError(null);
      setCancelNotice(null);

      if (options?.syncUrl !== false) {
        syncConversationRoute(conversationId);
      } else {
        writeStoredConversationId(conversationId);
      }

      try {
        const res = await fetch(
          `/api/ai/conversations/${encodeURIComponent(conversationId)}`,
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const payload = (await res.json().catch(() => null)) as
          | ConversationDetail
          | { readonly error?: unknown }
          | null;

        if (
          controller.signal.aborted ||
          requestId !== threadRequestIdRef.current
        ) {
          return;
        }

        if (!res.ok) {
          if (res.status === 401) {
            setIsAuthExpired(true);
          }
          if (res.status === 404) {
            writeStoredConversationId(null);
          }
          setMessages([]);
          setThreadError(
            formatChatApiError(
              res.status,
              payload,
              "Unable to load this conversation.",
            ),
          );
          return;
        }

        if (
          !payload ||
          typeof payload !== "object" ||
          !("conversation" in payload) ||
          !("messages" in payload) ||
          !Array.isArray(payload.messages)
        ) {
          setMessages([]);
          setThreadError("Received an unexpected conversation format.");
          return;
        }

        setConversations((prev) =>
          upsertConversationSummary(prev, payload.conversation),
        );
        setMessages([...payload.messages]);
      } catch (caught) {
        if (
          controller.signal.aborted ||
          requestId !== threadRequestIdRef.current ||
          (caught instanceof DOMException && caught.name === "AbortError")
        ) {
          return;
        }

        setThreadError(
          "Network error while loading conversation messages. Please retry.",
        );
      } finally {
        if (threadAbortRef.current === controller) {
          threadAbortRef.current = null;
        }
        if (requestId === threadRequestIdRef.current) {
          setIsLoadingThread(false);
        }
      }
    },
    [syncConversationRoute],
  );

  // Use sessionStorage strictly as a validated fallback when returning to
  // /dashboard/chat without an explicit ?c=<uuid> query parameter.
  useEffect(() => {
    if (hasRestoredFallbackRef.current) {
      return;
    }
    hasRestoredFallbackRef.current = true;

    if (initialConversationDetail) {
      writeStoredConversationId(initialConversationDetail.conversation.id);
      return;
    }

    if (initialRequestedConversationId !== null) {
      return;
    }

    const storedId = readStoredConversationId();
    if (!storedId) {
      return;
    }

    const existsForUser = initialConversations.some((c) => c.id === storedId);
    if (!existsForUser) {
      writeStoredConversationId(null);
      return;
    }

    const timerId = window.setTimeout(() => {
      void selectConversation(storedId, { syncUrl: true });
    }, 0);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [
    initialConversationDetail,
    initialConversations,
    initialRequestedConversationId,
    selectConversation,
  ]);

  const startNewChat = useCallback(() => {
    threadAbortRef.current?.abort();
    threadRequestIdRef.current += 1;
    sendAbortRef.current?.abort();
    sendRequestIdRef.current += 1;

    setIsSending(false);
    setPendingQuestion(null);
    setIsLoadingThread(false);
    setActiveConversationId(null);
    setMessages([]);
    setThreadError(null);
    setSendError(null);
    setCancelNotice(null);
    syncConversationRoute(null);
  }, [syncConversationRoute]);

  const sendMessage = useCallback(
    async (questionOverride?: string) => {
      if (isSending) {
        return;
      }

      const rawQuestion = questionOverride ?? draftQuestion;
      const validated = validateAskChatRequest({
        question: rawQuestion,
        conversationId: activeConversationId,
        matchThreshold,
        matchCount,
      });

      if (!validated.ok) {
        setSendError(validated.error);
        return;
      }

      sendAbortRef.current?.abort();
      const controller = new AbortController();
      sendAbortRef.current = controller;
      const requestId = ++sendRequestIdRef.current;

      const submittedQuestion = validated.data.question;
      const targetConversationId = validated.data.conversationId;

      setIsSending(true);
      setPendingQuestion(submittedQuestion);
      setSendError(null);
      setThreadError(null);
      setCancelNotice(null);

      try {
        const res = await fetch("/api/ai/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(validated.data),
          cache: "no-store",
          signal: controller.signal,
        });

        const payload = (await res.json().catch(() => null)) as
          | AskChatResponse
          | { readonly error?: unknown }
          | null;

        if (
          controller.signal.aborted ||
          requestId !== sendRequestIdRef.current
        ) {
          return;
        }

        if (!res.ok) {
          if (res.status === 401) {
            setIsAuthExpired(true);
          }
          setSendError(
            formatChatApiError(
              res.status,
              payload,
              "Unable to generate an answer right now. Please try again.",
            ),
          );
          return;
        }

        if (
          !payload ||
          typeof payload !== "object" ||
          !("conversation" in payload) ||
          !("userMessage" in payload) ||
          !("assistantMessage" in payload)
        ) {
          setSendError("Received an unexpected response from the chat server.");
          return;
        }

        setDraftQuestion("");
        setConversations((prev) =>
          upsertConversationSummary(prev, payload.conversation),
        );
        setActiveConversationId(payload.conversation.id);

        if (targetConversationId === null) {
          setMessages([payload.userMessage, payload.assistantMessage]);
          syncConversationRoute(payload.conversation.id);
        } else {
          setMessages((prev) => [
            ...prev,
            payload.userMessage,
            payload.assistantMessage,
          ]);
          writeStoredConversationId(payload.conversation.id);
        }
      } catch (caught) {
        if (
          controller.signal.aborted ||
          requestId !== sendRequestIdRef.current ||
          (caught instanceof DOMException && caught.name === "AbortError")
        ) {
          return;
        }

        setSendError(
          "Network error while contacting AI Assistant. Please retry.",
        );
      } finally {
        if (sendAbortRef.current === controller) {
          sendAbortRef.current = null;
        }
        if (requestId === sendRequestIdRef.current) {
          setIsSending(false);
          setPendingQuestion(null);
        }
      }
    },
    [
      activeConversationId,
      draftQuestion,
      isSending,
      matchCount,
      matchThreshold,
      syncConversationRoute,
    ],
  );

  const cancelSending = useCallback(() => {
    if (!isSending) {
      return;
    }

    sendRequestIdRef.current += 1;
    sendAbortRef.current?.abort();
    sendAbortRef.current = null;

    setIsSending(false);
    setPendingQuestion(null);
    setCancelNotice(
      "Stopped waiting in your browser. If processing had already started on the server, reload this conversation in a moment to check whether a response was saved.",
    );
  }, [isSending]);

  const renameConversation = useCallback(
    async (
      conversationId: string,
      newTitle: string,
    ): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> => {
      const validated = validateConversationTitle(newTitle);
      if (!validated.ok) {
        return { ok: false, error: validated.error };
      }

      try {
        const res = await fetch(
          `/api/ai/conversations/${encodeURIComponent(conversationId)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: validated.data }),
            cache: "no-store",
          },
        );

        const payload = (await res.json().catch(() => null)) as
          | { readonly conversation?: ConversationSummary }
          | { readonly error?: unknown }
          | null;

        if (!res.ok) {
          if (res.status === 401) {
            setIsAuthExpired(true);
          }
          return {
            ok: false,
            error: formatChatApiError(
              res.status,
              payload,
              "Unable to rename conversation.",
            ),
          };
        }

        if (
          payload &&
          typeof payload === "object" &&
          "conversation" in payload &&
          payload.conversation
        ) {
          setConversations((prev) =>
            upsertConversationSummary(prev, payload.conversation!),
          );
        }

        return { ok: true };
      } catch {
        return {
          ok: false,
          error: "Network error while renaming conversation.",
        };
      }
    },
    [],
  );

  const deleteConversation = useCallback(
    async (
      conversationId: string,
    ): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> => {
      try {
        const res = await fetch(
          `/api/ai/conversations/${encodeURIComponent(conversationId)}`,
          {
            method: "DELETE",
            cache: "no-store",
          },
        );

        const payload = (await res.json().catch(() => null)) as
          | { readonly deletedId?: string }
          | { readonly error?: unknown }
          | null;

        if (!res.ok) {
          if (res.status === 401) {
            setIsAuthExpired(true);
          }
          return {
            ok: false,
            error: formatChatApiError(
              res.status,
              payload,
              "Unable to delete conversation.",
            ),
          };
        }

        setConversations((prev) =>
          prev.filter((item) => item.id !== conversationId),
        );

        if (activeConversationId === conversationId) {
          setActiveConversationId(null);
          setMessages([]);
          setThreadError(null);
          setSendError(null);
          syncConversationRoute(null);
        }

        return { ok: true };
      } catch {
        return {
          ok: false,
          error: "Network error while deleting conversation.",
        };
      }
    },
    [activeConversationId, syncConversationRoute],
  );

  return {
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
  };
}
