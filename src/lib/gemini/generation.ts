import "server-only";

import type { ThinkingLevel } from "@google/genai";
import {
  CHAT_GENERATION_DEADLINE_MS,
  CHAT_GENERATION_MAX_OUTPUT_TOKENS,
  CHAT_GENERATION_MAX_RETRIES,
  CHAT_GENERATION_TEMPERATURE,
  CHAT_GENERATION_TIMEOUT_MS,
  CHAT_GENERATION_TIMEOUT_RETRY_MIN_REMAINING_MS,
  CHAT_GENERATION_TRANSIENT_RETRY_MIN_REMAINING_MS,
  RAG_GROUNDED_SYSTEM_INSTRUCTION,
} from "@/lib/chat/constants";
import {
  buildGroundedRagPrompt,
  parseGeneratedAnswerText,
} from "@/lib/chat/validation";
import { createGeminiClient, runGeminiWithRetries } from "@/lib/gemini/client";
import { getGeminiChatModel } from "@/lib/gemini/env";
import { GeminiEmbeddingError } from "@/lib/gemini/validation";
import type { ChatCitation, ChatHistoryTurn } from "@/types/chat";

export interface GenerateRagAnswerParams {
  readonly question: string;
  readonly citations: readonly ChatCitation[];
  readonly history?: readonly ChatHistoryTurn[];
  readonly deadlineMs?: number;
  readonly maxRetries?: number;
  readonly requestTimeoutMs?: number;
  readonly abortSignal?: AbortSignal;
}

export interface GeneratedRagAnswer {
  readonly answer: string;
  readonly model: string;
}

/**
 * Generates a grounded answer from retrieved `[Source N]` citations using Gemini's
 * server-side generation model (`GEMINI_CHAT_MODEL` override or `gemini-3.8-flash`).
 */
export async function generateRagAnswer(
  params: GenerateRagAnswerParams,
): Promise<GeneratedRagAnswer> {
  if (params.citations.length === 0) {
    throw new GeminiEmbeddingError({
      code: "INVALID_REQUEST",
      message:
        "Cannot invoke Gemini generation without retrieved document sources.",
      retryable: false,
      httpStatus: 400,
    });
  }

  const prompt = buildGroundedRagPrompt({
    question: params.question,
    citations: params.citations,
    history: params.history,
  });

  const ai = createGeminiClient();
  const model = getGeminiChatModel();
  const deadlineMs =
    params.deadlineMs ?? Date.now() + CHAT_GENERATION_DEADLINE_MS;

  const thinkingLevel = "LOW" as ThinkingLevel;

  const response = await runGeminiWithRetries(
    (abortSignal) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: RAG_GROUNDED_SYSTEM_INSTRUCTION,
          temperature: CHAT_GENERATION_TEMPERATURE,
          maxOutputTokens: CHAT_GENERATION_MAX_OUTPUT_TOKENS,
          thinkingConfig: {
            thinkingLevel,
          },
          abortSignal,
        },
      }),
    {
      deadlineMs,
      maxRetries: params.maxRetries ?? CHAT_GENERATION_MAX_RETRIES,
      requestTimeoutMs: params.requestTimeoutMs ?? CHAT_GENERATION_TIMEOUT_MS,
      minTimeoutRetryRemainingMs:
        CHAT_GENERATION_TIMEOUT_RETRY_MIN_REMAINING_MS,
      minTransientRetryRemainingMs:
        CHAT_GENERATION_TRANSIENT_RETRY_MIN_REMAINING_MS,
      timeoutMessage: "Gemini response generation timed out. Please retry.",
      exhaustionMessage:
        "Failed to generate a Gemini response after retries. Please try again.",
      abortSignal: params.abortSignal,
      operationType: "generation",
      model,
    },
  );

  const parsed = parseGeneratedAnswerText({
    text: response.text ?? null,
    promptFeedback: response.promptFeedback ?? null,
    candidates: response.candidates ?? null,
  });

  if (!parsed.ok) {
    throw new GeminiEmbeddingError({
      code: "INVALID_RESPONSE",
      message: parsed.error,
      retryable: false,
      httpStatus: 502,
    });
  }

  return {
    answer: parsed.data,
    model,
  };
}
