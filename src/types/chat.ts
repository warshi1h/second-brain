import type { SearchSourceType } from "./search";

export type ChatRole = "user" | "assistant";

export type ChatErrorCode =
  | "UNAUTHORIZED"
  | "INVALID_REQUEST"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "AI_UNAVAILABLE"
  | "CHAT_FAILED";

export interface ChatCitation {
  readonly citationNumber: number;
  readonly sourceId?: string;
  readonly chunkId: string;
  readonly documentId: string;
  readonly documentTitle: string;
  readonly fileName: string;
  readonly sourceType: SearchSourceType;
  readonly noteId: string | null;
  readonly chunkIndex: number;
  readonly pageNumber: number | null;
  readonly content: string;
  readonly similarity: number | null;
}

export interface ChatMessageRecord {
  readonly id: string;
  readonly conversationId: string;
  readonly role: ChatRole;
  readonly content: string;
  readonly createdAt: string;
  readonly sources: readonly ChatCitation[];
}

export interface ConversationSummary {
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ConversationDetail {
  readonly conversation: ConversationSummary;
  readonly messages: readonly ChatMessageRecord[];
}

export interface ChatHistoryTurn {
  readonly role: ChatRole;
  readonly content: string;
}

export interface AskChatInput {
  readonly question: unknown;
  readonly conversationId?: unknown;
  readonly matchThreshold?: unknown;
  readonly matchCount?: unknown;
}

export interface ValidatedAskChatParams {
  readonly question: string;
  readonly conversationId: string | null;
  readonly matchThreshold: number;
  readonly matchCount: number;
}

export interface AskChatResponse {
  readonly conversation: ConversationSummary;
  readonly userMessage: ChatMessageRecord;
  readonly assistantMessage: ChatMessageRecord;
  readonly groundedMatchCount: number;
}
