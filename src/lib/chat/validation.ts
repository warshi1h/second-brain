import type {
  AskChatInput,
  ChatCitation,
  ChatHistoryTurn,
  ValidatedAskChatParams,
} from "../../types/chat";
import type { SearchMatch } from "../../types/search";
import { UUID_REGEX } from "../documents/constants";
import type { ValidationResult } from "../documents/validation";
import {
  validateMatchCount,
  validateMatchThreshold,
} from "../search/validation";
import {
  CHAT_DEFAULT_MATCH_COUNT,
  CHAT_HISTORY_CONTEXT_LIMIT,
  CHAT_HISTORY_MAX_CHARS,
  CHAT_MAX_MATCH_COUNT,
  CHAT_QUESTION_MAX_LENGTH,
  CHAT_QUESTION_MIN_LENGTH,
  CONVERSATION_TITLE_MAX_LENGTH,
  DEFAULT_CONVERSATION_TITLE,
  NO_RELEVANT_DOCUMENTS_RESPONSE,
} from "./constants";

const DERIVED_TITLE_MAX_LENGTH = 80;
const BLOCKED_FINISH_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
]);

/**
 * Strips NUL bytes and normalizes line endings and excess blank lines in a user chat question.
 */
export function normalizeChatQuestion(rawQuestion: string): string {
  return rawQuestion
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Strips NUL bytes and collapses whitespace to a single line for conversation titles.
 */
export function normalizeConversationTitle(rawTitle: string): string {
  return rawTitle.replace(/\u0000/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Validates and normalizes a user chat question (`2..2000` characters).
 */
export function validateChatQuestion(
  rawQuestion: unknown,
): ValidationResult<string> {
  if (typeof rawQuestion !== "string") {
    return { ok: false, error: "Question must be a string." };
  }

  const normalized = normalizeChatQuestion(rawQuestion);
  if (normalized.length === 0) {
    return { ok: false, error: "Please enter a question." };
  }

  if (normalized.length < CHAT_QUESTION_MIN_LENGTH) {
    return {
      ok: false,
      error: `Question must be at least ${CHAT_QUESTION_MIN_LENGTH} characters.`,
    };
  }

  if (normalized.length > CHAT_QUESTION_MAX_LENGTH) {
    return {
      ok: false,
      error: `Question must not exceed ${CHAT_QUESTION_MAX_LENGTH} characters.`,
    };
  }

  return { ok: true, data: normalized };
}

/**
 * Validates an optional conversation UUID, treating null/undefined/blank string as new thread creation.
 */
export function validateConversationId(
  rawId: unknown,
): ValidationResult<string | null> {
  if (rawId === undefined || rawId === null) {
    return { ok: true, data: null };
  }

  if (typeof rawId !== "string") {
    return { ok: false, error: "Conversation identifier must be a string." };
  }

  const trimmed = rawId.trim();
  if (trimmed.length === 0) {
    return { ok: true, data: null };
  }

  if (!UUID_REGEX.test(trimmed)) {
    return { ok: false, error: "Invalid conversation identifier." };
  }

  return { ok: true, data: trimmed.toLowerCase() };
}

/**
 * Validates a user-provided conversation title (`1..120` characters).
 */
export function validateConversationTitle(
  rawTitle: unknown,
): ValidationResult<string> {
  if (typeof rawTitle !== "string") {
    return { ok: false, error: "Conversation title must be a string." };
  }

  const normalized = normalizeConversationTitle(rawTitle);
  if (normalized.length === 0) {
    return { ok: false, error: "Conversation title cannot be empty." };
  }

  if (normalized.length > CONVERSATION_TITLE_MAX_LENGTH) {
    return {
      ok: false,
      error: `Conversation title must not exceed ${CONVERSATION_TITLE_MAX_LENGTH} characters.`,
    };
  }

  return { ok: true, data: normalized };
}

/**
 * Derives a concise display title from the first question of a new conversation.
 */
export function deriveConversationTitle(question: string): string {
  const singleLine = normalizeConversationTitle(question);
  if (singleLine.length === 0) {
    return DEFAULT_CONVERSATION_TITLE;
  }

  if (singleLine.length <= DERIVED_TITLE_MAX_LENGTH) {
    return singleLine;
  }

  const slice = singleLine.slice(0, DERIVED_TITLE_MAX_LENGTH - 3);
  const lastSpace = slice.lastIndexOf(" ");
  const cutIndex =
    lastSpace > (DERIVED_TITLE_MAX_LENGTH - 3) * 0.6
      ? lastSpace
      : DERIVED_TITLE_MAX_LENGTH - 3;

  return `${slice.slice(0, cutIndex).trimEnd()}...`;
}

/**
 * Validates all `POST /api/ai/ask` request parameters sequentially while reusing
 * Task010 threshold/count bounds.
 */
export function validateAskChatRequest(
  input: AskChatInput,
): ValidationResult<ValidatedAskChatParams> {
  const questionResult = validateChatQuestion(input.question);
  if (!questionResult.ok) {
    return questionResult;
  }

  const conversationIdResult = validateConversationId(input.conversationId);
  if (!conversationIdResult.ok) {
    return conversationIdResult;
  }

  const thresholdResult = validateMatchThreshold(input.matchThreshold);
  if (!thresholdResult.ok) {
    return thresholdResult;
  }

  const hasExplicitCount =
    input.matchCount !== undefined &&
    input.matchCount !== null &&
    !(typeof input.matchCount === "string" && input.matchCount.trim() === "");

  const countResult = hasExplicitCount
    ? validateMatchCount(input.matchCount)
    : ({ ok: true, data: CHAT_DEFAULT_MATCH_COUNT } as const);

  if (!countResult.ok) {
    return countResult;
  }

  if (countResult.data > CHAT_MAX_MATCH_COUNT) {
    return {
      ok: false,
      error: `Context chunk limit must be between 1 and ${CHAT_MAX_MATCH_COUNT}.`,
    };
  }

  return {
    ok: true,
    data: {
      question: questionResult.data,
      conversationId: conversationIdResult.data,
      matchThreshold: thresholdResult.data,
      matchCount: countResult.data,
    },
  };
}

/**
 * Deduplicates retrieved semantic search chunks by `chunkId` while preserving
 * descending relevance order (matching `public.message_sources` uniqueness).
 */
export function deduplicateSearchMatches(
  matches: readonly SearchMatch[],
): SearchMatch[] {
  const seen = new Set<string>();
  const unique: SearchMatch[] = [];

  for (const match of matches) {
    if (!seen.has(match.chunkId)) {
      seen.add(match.chunkId);
      unique.push(match);
    }
  }

  return unique;
}

/**
 * Maps ranked retrieved chunks to 1-indexed `ChatCitation` descriptors.
 */
export function toChatCitations(
  matches: readonly SearchMatch[],
): ChatCitation[] {
  return deduplicateSearchMatches(matches).map((match, idx) => ({
    citationNumber: idx + 1,
    chunkId: match.chunkId,
    documentId: match.documentId,
    documentTitle: match.documentTitle,
    fileName: match.fileName,
    sourceType: match.sourceType,
    noteId: match.noteId,
    chunkIndex: match.chunkIndex,
    pageNumber: match.pageNumber,
    content: match.content,
    similarity: match.similarity,
  }));
}

/**
 * Returns the deterministic insufficient-evidence response when semantic retrieval
 * yields zero qualifying passages (no Gemini generation call required).
 */
export function buildInsufficientEvidenceResponse(): string {
  return NO_RELEVANT_DOCUMENTS_RESPONSE;
}

/**
 * Formats bounded prior conversation history, numbered `[Source N]` context blocks,
 * and the current user question into a grounded generation prompt.
 */
export function buildGroundedRagPrompt(params: {
  readonly question: string;
  readonly citations: readonly ChatCitation[];
  readonly history?: readonly ChatHistoryTurn[];
}): string {
  if (params.citations.length === 0) {
    throw new Error(
      "Cannot build a grounded RAG prompt without at least one retrieved citation.",
    );
  }

  const sections: string[] = [];

  const recentHistory = (params.history ?? [])
    .slice(-CHAT_HISTORY_CONTEXT_LIMIT)
    .filter((turn) => turn.content.trim().length > 0);

  if (recentHistory.length > 0) {
    const formattedReversed: string[] = [];
    let usedChars = 0;

    for (let idx = recentHistory.length - 1; idx >= 0; idx -= 1) {
      const turn = recentHistory[idx]!;
      const label = turn.role === "user" ? "User" : "Assistant";
      const line = `${label}: ${turn.content.trim()}`;
      const separatorCost = formattedReversed.length > 0 ? 1 : 0;

      if (usedChars + separatorCost + line.length <= CHAT_HISTORY_MAX_CHARS) {
        formattedReversed.push(line);
        usedChars += separatorCost + line.length;
        continue;
      }

      if (formattedReversed.length === 0) {
        const prefix = `${label}: `;
        const maxContentChars = Math.max(
          0,
          CHAT_HISTORY_MAX_CHARS - prefix.length - 3,
        );
        const clipped =
          maxContentChars > 0
            ? `${prefix}${turn.content.trim().slice(0, maxContentChars).trimEnd()}...`
            : line.slice(0, CHAT_HISTORY_MAX_CHARS);
        formattedReversed.push(clipped);
      }
      break;
    }

    const historyLines = formattedReversed.reverse();
    if (historyLines.length > 0) {
      sections.push(`CONVERSATION HISTORY:\n${historyLines.join("\n")}`);
    }
  }

  const sourceBlocks = params.citations.map((citation) => {
    const similarityLabel =
      citation.similarity !== null
        ? ` | Similarity: ${Math.round(citation.similarity * 100)}%`
        : "";

    const metadataLine =
      citation.sourceType === "note"
        ? `Type: Note | Title: ${citation.documentTitle} | Note ID: ${citation.noteId ?? citation.documentId} | Chunk ${citation.chunkIndex}${similarityLabel}`
        : `Type: PDF | Title: ${citation.documentTitle} | File: ${citation.fileName} | ${
            citation.pageNumber !== null
              ? `Page ${citation.pageNumber}`
              : "Page N/A"
          } | Chunk ${citation.chunkIndex}${similarityLabel}`;

    return [
      `[Source ${citation.citationNumber}]`,
      metadataLine,
      "--- EXCERPT START ---",
      citation.content,
      "--- EXCERPT END ---",
    ].join("\n");
  });

  sections.push(`RETRIEVED SOURCES:\n${sourceBlocks.join("\n\n")}`);
  sections.push(`USER QUESTION:\n${params.question}`);

  return sections.join("\n\n");
}

/**
 * Validates and extracts text from a Gemini `generateContent` response, rejecting
 * safety-blocked or empty outputs cleanly.
 */
export function parseGeneratedAnswerText(response: {
  readonly text?: string | null;
  readonly promptFeedback?: { readonly blockReason?: string | null } | null;
  readonly candidates?:
    | readonly ({ readonly finishReason?: string | null } | null | undefined)[]
    | null;
}): ValidationResult<string> {
  const blockReason = response.promptFeedback?.blockReason?.trim();
  if (blockReason) {
    return {
      ok: false,
      error: `Gemini blocked the response (${blockReason}).`,
    };
  }

  const finishReason = response.candidates?.[0]?.finishReason?.trim();
  if (finishReason && BLOCKED_FINISH_REASONS.has(finishReason)) {
    return {
      ok: false,
      error: `Gemini stopped generating due to content policy (${finishReason}).`,
    };
  }

  const text = typeof response.text === "string" ? response.text.trim() : "";
  if (text.length === 0) {
    return {
      ok: false,
      error: "Gemini returned an empty response.",
    };
  }

  return { ok: true, data: text };
}

/**
 * Parses a raw JSON string into a plain non-array JSON object.
 */
export function parseJsonObjectText(
  rawBody: string,
): ValidationResult<Record<string, unknown>> {
  if (rawBody.trim().length === 0) {
    return { ok: false, error: "Request body is required." };
  }

  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Invalid request payload." };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, error: "Malformed JSON request body." };
  }
}
