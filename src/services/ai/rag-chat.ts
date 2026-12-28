import "server-only";

import {
  CHAT_GENERATION_DEADLINE_MS,
  CHAT_HISTORY_CONTEXT_LIMIT,
  CHAT_REQUEST_TOTAL_BUDGET_MS,
} from "@/lib/chat/constants";
import { SEARCH_QUERY_EMBEDDING_DEADLINE_MS } from "@/lib/search/constants";
import {
  buildMessageSourceInsertPayloads,
  buildSequentialMessageTimestamps,
  classifyChatDbError,
  classifyChatGenerationError,
  classifySearchFailureForChat,
  type ConversationRow,
  mapConversationRow,
  type MessageRow,
  normalizeChatRole,
  orderMessagesChronologically,
} from "@/lib/chat/persistence";
import {
  buildInsufficientEvidenceResponse,
  deriveConversationTitle,
  toChatCitations,
  validateAskChatRequest,
} from "@/lib/chat/validation";
import { generateRagAnswer } from "@/lib/gemini/generation";
import {
  type AuthenticatedChatContext,
  type ChatServiceResult,
  CONVERSATION_SELECT_COLUMNS,
  MESSAGE_SELECT_COLUMNS,
} from "@/services/ai/conversations";
import { getAuthenticatedContext } from "@/services/documents/queries";
import { searchUserDocuments } from "@/services/search/semantic-search";
import type {
  AskChatInput,
  AskChatResponse,
  ChatCitation,
  ChatHistoryTurn,
} from "@/types/chat";

/**
 * Executes the end-to-end authenticated RAG workflow:
 * 1. Authenticate user and validate request inputs.
 * 2. Verify existing conversation ownership and load bounded recent history.
 * 3. Retrieve relevant document chunks via Task010 `searchUserDocuments`.
 * 4. Generate a grounded Gemini response (or return insufficient-evidence fallback on 0 matches).
 * 5. Persist conversation, messages, and deduplicated citations only after generation succeeds,
 *    with compensating cleanup on partial write failures.
 */
export async function askRagAssistant(
  input: AskChatInput,
  options?: {
    readonly context?: AuthenticatedChatContext | null;
    readonly deadlineMs?: number;
    readonly abortSignal?: AbortSignal;
  },
): Promise<ChatServiceResult<AskChatResponse>> {
  const requestStartMs = Date.now();
  const sharedDeadlineMs =
    options?.deadlineMs ?? requestStartMs + CHAT_REQUEST_TOTAL_BUDGET_MS;

  const context =
    options?.context === undefined
      ? await getAuthenticatedContext()
      : options.context;
  if (!context) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "You must be signed in to chat with your documents.",
    };
  }

  const validated = validateAskChatRequest(input);
  if (!validated.ok) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_REQUEST",
      error: validated.error,
    };
  }

  const { question, conversationId, matchThreshold, matchCount } =
    validated.data;

  let existingConversation: ConversationRow | null = null;
  let history: ChatHistoryTurn[] = [];

  if (conversationId !== null) {
    const { data: convData, error: convError } = await context.supabase
      .from("conversations")
      .select(CONVERSATION_SELECT_COLUMNS)
      .eq("id", conversationId)
      .eq("user_id", context.user.id)
      .maybeSingle();

    if (convError) {
      const failure = classifyChatDbError(convError);
      return { ok: false, ...failure };
    }

    if (!convData) {
      return {
        ok: false,
        status: 404,
        code: "NOT_FOUND",
        error: "Conversation not found.",
      };
    }

    existingConversation = convData as ConversationRow;

    const { data: recentRows, error: historyError } = await context.supabase
      .from("messages")
      .select(MESSAGE_SELECT_COLUMNS)
      .eq("conversation_id", conversationId)
      .eq("user_id", context.user.id)
      .order("created_at", { ascending: false })
      .order("role", { ascending: true })
      .limit(CHAT_HISTORY_CONTEXT_LIMIT);

    if (historyError) {
      const failure = classifyChatDbError(historyError);
      return { ok: false, ...failure };
    }

    history = orderMessagesChronologically((recentRows ?? []) as MessageRow[]).map(
      (row) => ({
        role: normalizeChatRole(row.role),
        content: row.content,
      }),
    );
  }

  const searchDeadlineMs = Math.min(
    Date.now() + SEARCH_QUERY_EMBEDDING_DEADLINE_MS,
    sharedDeadlineMs,
  );

  const searchResult = await searchUserDocuments(
    {
      query: question,
      matchThreshold,
      matchCount,
    },
    {
      context,
      deadlineMs: searchDeadlineMs,
      abortSignal: options?.abortSignal,
    },
  );

  if (!searchResult.ok) {
    const failure = classifySearchFailureForChat(searchResult);
    return { ok: false, ...failure };
  }

  const citations = toChatCitations(searchResult.data.matches);

  let assistantText: string;
  if (citations.length === 0) {
    assistantText = buildInsufficientEvidenceResponse();
  } else {
    try {
      const generationDeadlineMs = Math.min(
        Date.now() + CHAT_GENERATION_DEADLINE_MS,
        sharedDeadlineMs,
      );
      const generated = await generateRagAnswer({
        question,
        citations,
        history,
        deadlineMs: generationDeadlineMs,
        abortSignal: options?.abortSignal,
      });
      assistantText = generated.answer;
    } catch (error) {
      const failure = classifyChatGenerationError(error);
      return { ok: false, ...failure };
    }
  }

  // Persist only after retrieval and answer synthesis have succeeded.
  let createdConversationId: string | null = null;
  const createdMessageIds: string[] = [];

  const compensatePartialWrites = async () => {
    try {
      if (createdConversationId) {
        await context.supabase
          .from("conversations")
          .delete()
          .eq("id", createdConversationId)
          .eq("user_id", context.user.id);
      } else if (createdMessageIds.length > 0) {
        await context.supabase
          .from("messages")
          .delete()
          .in("id", createdMessageIds)
          .eq("user_id", context.user.id);
      }
    } catch {
      // Best-effort compensation when cleanup itself encounters a network error.
    }
  };

  let activeConversation = existingConversation;

  if (!activeConversation) {
    const { data: insertedConv, error: createConvError } =
      await context.supabase
        .from("conversations")
        .insert({
          user_id: context.user.id,
          title: deriveConversationTitle(question),
        })
        .select(CONVERSATION_SELECT_COLUMNS)
        .single();

    if (createConvError || !insertedConv) {
      const failure = classifyChatDbError(createConvError ?? undefined);
      return { ok: false, ...failure };
    }

    activeConversation = insertedConv as ConversationRow;
    createdConversationId = activeConversation.id;
  }

  const { userCreatedAt, assistantCreatedAt } =
    buildSequentialMessageTimestamps();

  const { data: insertedUserMsg, error: userMsgError } = await context.supabase
    .from("messages")
    .insert({
      conversation_id: activeConversation.id,
      user_id: context.user.id,
      role: "user",
      content: question,
      created_at: userCreatedAt,
    })
    .select(MESSAGE_SELECT_COLUMNS)
    .single();

  if (userMsgError || !insertedUserMsg) {
    await compensatePartialWrites();
    const failure = classifyChatDbError(userMsgError ?? undefined);
    return { ok: false, ...failure };
  }

  const userRow = insertedUserMsg as MessageRow;
  createdMessageIds.push(userRow.id);

  const { data: insertedAssistantMsg, error: assistantMsgError } =
    await context.supabase
      .from("messages")
      .insert({
        conversation_id: activeConversation.id,
        user_id: context.user.id,
        role: "assistant",
        content: assistantText,
        created_at: assistantCreatedAt,
      })
      .select(MESSAGE_SELECT_COLUMNS)
      .single();

  if (assistantMsgError || !insertedAssistantMsg) {
    await compensatePartialWrites();
    const failure = classifyChatDbError(assistantMsgError ?? undefined);
    return { ok: false, ...failure };
  }

  const assistantRow = insertedAssistantMsg as MessageRow;
  createdMessageIds.push(assistantRow.id);

  let persistedCitations: ChatCitation[] = citations;

  if (citations.length > 0) {
    const sourcePayloads = buildMessageSourceInsertPayloads({
      messageId: assistantRow.id,
      userId: context.user.id,
      citations,
    });

    const { data: insertedSources, error: sourcesError } =
      await context.supabase
        .from("message_sources")
        .insert(sourcePayloads)
        .select("id, chunk_id");

    if (sourcesError) {
      await compensatePartialWrites();
      const failure = classifyChatDbError(sourcesError);
      return { ok: false, ...failure };
    }

    const sourceIdByChunkId = new Map<string, string>(
      ((insertedSources ?? []) as { id: string; chunk_id: string }[]).map(
        (row) => [row.chunk_id, row.id],
      ),
    );

    persistedCitations = citations.map((citation) => ({
      ...citation,
      sourceId: sourceIdByChunkId.get(citation.chunkId),
    }));
  }

  if (existingConversation !== null) {
    const { data: touchedConv } = await context.supabase
      .from("conversations")
      .update({ updated_at: assistantCreatedAt })
      .eq("id", activeConversation.id)
      .eq("user_id", context.user.id)
      .select(CONVERSATION_SELECT_COLUMNS)
      .maybeSingle();

    if (touchedConv) {
      activeConversation = touchedConv as ConversationRow;
    }
  }

  return {
    ok: true,
    data: {
      conversation: mapConversationRow(activeConversation),
      userMessage: {
        id: userRow.id,
        conversationId: userRow.conversation_id,
        role: "user",
        content: userRow.content,
        createdAt: userRow.created_at,
        sources: [],
      },
      assistantMessage: {
        id: assistantRow.id,
        conversationId: assistantRow.conversation_id,
        role: "assistant",
        content: assistantRow.content,
        createdAt: assistantRow.created_at,
        sources: persistedCitations,
      },
      groundedMatchCount: persistedCitations.length,
    },
  };
}
