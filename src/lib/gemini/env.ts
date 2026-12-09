import "server-only";

import { GEMINI_CHAT_DEFAULT_MODEL } from "@/lib/gemini/constants";

export class GeminiConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiConfigurationError";
  }
}

export function getGeminiApiKey(): string | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  return apiKey;
}

export function requireGeminiApiKey(): string {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new GeminiConfigurationError(
      "GEMINI_API_KEY is missing on the server. Configure GEMINI_API_KEY in your environment to generate embeddings.",
    );
  }
  return apiKey;
}

export function getGeminiChatModel(): string {
  const override = process.env.GEMINI_CHAT_MODEL?.trim();
  return override && override.length > 0
    ? override
    : GEMINI_CHAT_DEFAULT_MODEL;
}
