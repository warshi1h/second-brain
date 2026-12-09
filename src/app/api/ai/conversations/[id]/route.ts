import { NextResponse, type NextRequest } from "next/server";
import {
  chatJsonError,
  chatServiceResultToResponse,
  chatUnauthorizedResponse,
  NO_STORE_HEADERS,
  parseJsonObjectBody,
} from "@/lib/chat/http";
import {
  deleteUserConversation,
  getConversationWithMessages,
  renameUserConversation,
} from "@/services/ai/conversations";
import { getAuthenticatedContext } from "@/services/documents/queries";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const authContext = await getAuthenticatedContext();
  if (!authContext) {
    return chatUnauthorizedResponse(
      "You must be signed in to view this conversation.",
    );
  }

  const { id } = await context.params;
  const result = await getConversationWithMessages(id, {
    context: authContext,
  });

  return chatServiceResultToResponse(result);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const authContext = await getAuthenticatedContext();
  if (!authContext) {
    return chatUnauthorizedResponse(
      "You must be signed in to rename conversations.",
    );
  }

  const { id } = await context.params;
  const bodyResult = await parseJsonObjectBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const result = await renameUserConversation(id, bodyResult.data.title, {
    context: authContext,
  });

  if (!result.ok) {
    return chatJsonError(result.status, result.code, result.error);
  }

  return NextResponse.json(
    { conversation: result.data },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const authContext = await getAuthenticatedContext();
  if (!authContext) {
    return chatUnauthorizedResponse(
      "You must be signed in to delete conversations.",
    );
  }

  const { id } = await context.params;
  const result = await deleteUserConversation(id, { context: authContext });

  return chatServiceResultToResponse(result);
}
