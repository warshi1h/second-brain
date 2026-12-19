import "server-only";

import {
  classifyChatDbError,
  type ConversationRow,
  mapConversationRow,
  mapMessageSourceJoinedRow,
  type MessageRow,
  type MessageSourceJoinedRow,
  normalizeChatRole,
  orderMessagesChronologically,
} from "@/lib/chat/persistence";
import { validateConversationTitle } from "@/lib/chat/validation";
import { isValidUuid } from "@/lib/documents/validation";
import { getAuthenticatedContext } from "@/services/documents/queries";
import type {
  ChatCitation,
  ChatErrorCode,
  ChatMessageRecord,
  ConversationDetail,
  ConversationSummary,
} from "@/types/chat";

export type AuthenticatedChatContext = NonNullable<
  Awaited<ReturnType<typeof getAuthenticatedContext>>
>;

export type ChatServiceResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: ChatErrorCode;
      readonly error: string;
    };

export const CONVERSATION_SELECT_COLUMNS = "id, title, created_at, updated_at";
export const MESSAGE_SELECT_COLUMNS =
  "id, conversation_id, role, content, created_at";

async function resolveChatContext(
  providedContext?: AuthenticatedChatContext | null,
): Promise<AuthenticatedChatContext | null> {
  return providedContext === undefined
    ? getAuthenticatedContext()
    : providedContext;
}

export async function getUserConversationCount(options?: {
  readonly context?: AuthenticatedChatContext | null;
}): Promise<number> {
  const context = await resolveChatContext(options?.context);
  if (!context) {
    return 0;
  }

  const { count, error } = await context.supabase
    .from("conversations")
    .select("id", { count: "exact", head: true })
    .eq("user_id", context.user.id);

  if (error) {
    return 0;
  }

  return count ?? 0;
}

export async function listUserConversations(options?: {
  readonly limit?: number;
  readonly context?: AuthenticatedChatContext | null;
}): Promise<ChatServiceResult<ConversationSummary[]>> {
  const context = await resolveChatContext(options?.context);
  if (!context) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "You must be signed in to view your conversations.",
    };
  }

  const safeLimit =
    typeof options?.limit === "number" &&
    Number.isInteger(options.limit) &&
    options.limit > 0
      ? Math.min(options.limit, 100)
      : 50;

  const { data, error } = await context.supabase
    .from("conversations")
    .select(CONVERSATION_SELECT_COLUMNS)
    .eq("user_id", context.user.id)
    .order("updated_at", { ascending: false })
    .limit(safeLimit);

  if (error) {
    const failure = classifyChatDbError(error);
    return { ok: false, ...failure };
  }

  const rows = (data ?? []) as ConversationRow[];
  return {
    ok: true,
    data: rows.map(mapConversationRow),
  };
}

export async function getConversationWithMessages(
  conversationId: string,
  options?: {
    readonly context?: AuthenticatedChatContext | null;
  },
): Promise<ChatServiceResult<ConversationDetail>> {
  const context = await resolveChatContext(options?.context);
  if (!context) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "You must be signed in to view this conversation.",
    };
  }

  if (!isValidUuid(conversationId)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_REQUEST",
      error: "Invalid conversation identifier.",
    };
  }

  const normalizedId = conversationId.trim().toLowerCase();

  const { data: convData, error: convError } = await context.supabase
    .from("conversations")
    .select(CONVERSATION_SELECT_COLUMNS)
    .eq("id", normalizedId)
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

  const { data: msgData, error: msgError } = await context.supabase
    .from("messages")
    .select(MESSAGE_SELECT_COLUMNS)
    .eq("conversation_id", normalizedId)
    .eq("user_id", context.user.id)
    .order("created_at", { ascending: true })
    .order("role", { ascending: false });

  if (msgError) {
    const failure = classifyChatDbError(msgError);
    return { ok: false, ...failure };
  }

  const orderedMessageRows = orderMessagesChronologically(
    (msgData ?? []) as MessageRow[],
  );

  const sourcesByMessageId = new Map<string, ChatCitation[]>();

  if (orderedMessageRows.length > 0) {
    const messageIds = orderedMessageRows.map((row) => row.id);
    const { data: sourceData, error: sourceError } = await context.supabase
      .from("message_sources")
      .select(
        "id, message_id, document_id, chunk_id, page_number, chunk_index, similarity_score, documents(title, file_name, source_type, note_id), document_chunks(content)",
      )
      .eq("user_id", context.user.id)
      .in("message_id", messageIds)
      .order("similarity_score", { ascending: false, nullsFirst: false })
      .order("chunk_index", { ascending: true });

    if (sourceError) {
      const failure = classifyChatDbError(sourceError);
      return { ok: false, ...failure };
    }

    const joinedRows = (sourceData ?? []) as MessageSourceJoinedRow[];
    for (const row of joinedRows) {
      const list = sourcesByMessageId.get(row.message_id) ?? [];
      const mapped = mapMessageSourceJoinedRow(row, list.length + 1);
      if (mapped) {
        list.push(mapped);
        sourcesByMessageId.set(row.message_id, list);
      }
    }
  }

  const messages: ChatMessageRecord[] = orderedMessageRows.map((row) => ({
    id: row.id,
    conversationId: row.conversation_id,
    role: normalizeChatRole(row.role),
    content: row.content,
    createdAt: row.created_at,
    sources: sourcesByMessageId.get(row.id) ?? [],
  }));

  return {
    ok: true,
    data: {
      conversation: mapConversationRow(convData as ConversationRow),
      messages,
    },
  };
}

export async function renameUserConversation(
  conversationId: string,
  title: unknown,
  options?: {
    readonly context?: AuthenticatedChatContext | null;
  },
): Promise<ChatServiceResult<ConversationSummary>> {
  const context = await resolveChatContext(options?.context);
  if (!context) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "You must be signed in to rename conversations.",
    };
  }

  if (!isValidUuid(conversationId)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_REQUEST",
      error: "Invalid conversation identifier.",
    };
  }

  const validatedTitle = validateConversationTitle(title);
  if (!validatedTitle.ok) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_REQUEST",
      error: validatedTitle.error,
    };
  }

  const normalizedId = conversationId.trim().toLowerCase();

  const { data, error } = await context.supabase
    .from("conversations")
    .update({ title: validatedTitle.data })
    .eq("id", normalizedId)
    .eq("user_id", context.user.id)
    .select(CONVERSATION_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    const failure = classifyChatDbError(error);
    return { ok: false, ...failure };
  }

  if (!data) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Conversation not found.",
    };
  }

  return {
    ok: true,
    data: mapConversationRow(data as ConversationRow),
  };
}

export async function deleteUserConversation(
  conversationId: string,
  options?: {
    readonly context?: AuthenticatedChatContext | null;
  },
): Promise<ChatServiceResult<{ readonly deletedId: string }>> {
  const context = await resolveChatContext(options?.context);
  if (!context) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "You must be signed in to delete conversations.",
    };
  }

  if (!isValidUuid(conversationId)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_REQUEST",
      error: "Invalid conversation identifier.",
    };
  }

  const normalizedId = conversationId.trim().toLowerCase();

  const { data, error } = await context.supabase
    .from("conversations")
    .delete()
    .eq("id", normalizedId)
    .eq("user_id", context.user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    const failure = classifyChatDbError(error);
    return { ok: false, ...failure };
  }

  if (!data) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Conversation not found.",
    };
  }

  return {
    ok: true,
    data: { deletedId: normalizedId },
  };
}
