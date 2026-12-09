import type {
  ChatMessageRecord,
  ConversationSummary,
} from "../../types/chat";
import { NO_RELEVANT_DOCUMENTS_RESPONSE } from "./constants";

const SOURCE_REFERENCE_REGEX = /\[Source\s+\d+\]/i;

/**
 * Sorts conversation summaries newest-first by `updatedAt`, breaking ties by `createdAt` and `id`.
 */
export function sortConversationsByUpdatedAt(
  conversations: readonly ConversationSummary[],
): ConversationSummary[] {
  return [...conversations].sort((a, b) => {
    const updatedDiff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    if (updatedDiff !== 0) {
      return updatedDiff;
    }
    const createdDiff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    if (createdDiff !== 0) {
      return createdDiff;
    }
    return a.id.localeCompare(b.id);
  });
}

/**
 * Inserts or updates a conversation summary in the sidebar list while preserving newest-first order.
 */
export function upsertConversationSummary(
  conversations: readonly ConversationSummary[],
  target: ConversationSummary,
): ConversationSummary[] {
  const withoutTarget = conversations.filter((item) => item.id !== target.id);
  return sortConversationsByUpdatedAt([target, ...withoutTarget]);
}

/**
 * Identifies deterministic zero-match insufficient-evidence fallback messages returned
 * when semantic search yields zero qualifying passages.
 */
export function isInsufficientEvidenceMessage(
  message: Pick<ChatMessageRecord, "role" | "content" | "sources">,
): boolean {
  return (
    message.role === "assistant" &&
    message.sources.length === 0 &&
    message.content.trim() === NO_RELEVANT_DOCUMENTS_RESPONSE
  );
}

/**
 * Detects historical grounded assistant messages whose linked `message_sources` rows
 * are no longer present because the referenced PDF was deleted or re-indexed.
 */
export function hasMissingHistoricalSources(
  message: Pick<ChatMessageRecord, "role" | "content" | "sources">,
): boolean {
  return (
    message.role === "assistant" &&
    message.sources.length === 0 &&
    !isInsufficientEvidenceMessage(message) &&
    SOURCE_REFERENCE_REGEX.test(message.content)
  );
}

/**
 * Builds a clean word-boundary snippet preview for cited chunk text.
 */
export function buildCitationPreview(
  content: string,
  maxChars: number = 220,
): {
  readonly preview: string;
  readonly isTruncated: boolean;
} {
  if (content.length <= maxChars) {
    return { preview: content, isTruncated: false };
  }

  const slice = content.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  const cutIndex = lastSpace > maxChars * 0.65 ? lastSpace : maxChars;

  return {
    preview: `${content.slice(0, cutIndex).trimEnd()}...`,
    isTruncated: true,
  };
}

/**
 * Extracts a safe user-facing error message from chat API error responses without
 * exposing raw database or server internals.
 */
export function formatChatApiError(
  status: number,
  payload: unknown,
  fallbackMessage: string,
): string {
  if (status === 401) {
    return "Your session has expired. Please sign in again to continue.";
  }

  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof payload.error === "string" &&
    payload.error.trim().length > 0
  ) {
    return payload.error.trim();
  }

  return fallbackMessage;
}
