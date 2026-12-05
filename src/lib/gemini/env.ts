import "server-only";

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
