import { type NextRequest } from "next/server";
import {
  chatServiceResultToResponse,
  chatUnauthorizedResponse,
  parseJsonObjectBody,
} from "@/lib/chat/http";
import { askRagAssistant } from "@/services/ai/rag-chat";
import { getAuthenticatedContext } from "@/services/documents/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const context = await getAuthenticatedContext();
  if (!context) {
    return chatUnauthorizedResponse(
      "You must be signed in to chat with your documents.",
    );
  }

  const bodyResult = await parseJsonObjectBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const result = await askRagAssistant(
    {
      question: bodyResult.data.question,
      conversationId: bodyResult.data.conversationId,
      matchThreshold: bodyResult.data.matchThreshold,
      matchCount: bodyResult.data.matchCount,
    },
    {
      context,
      abortSignal: request.signal,
    },
  );

  return chatServiceResultToResponse(result);
}
