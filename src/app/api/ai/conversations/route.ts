import { NextResponse } from "next/server";
import {
  chatJsonError,
  chatUnauthorizedResponse,
  NO_STORE_HEADERS,
} from "@/lib/chat/http";
import { listUserConversations } from "@/services/ai/conversations";
import { getAuthenticatedContext } from "@/services/documents/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  const context = await getAuthenticatedContext();
  if (!context) {
    return chatUnauthorizedResponse(
      "You must be signed in to view your conversations.",
    );
  }

  const result = await listUserConversations({ context });
  if (!result.ok) {
    return chatJsonError(result.status, result.code, result.error);
  }

  return NextResponse.json(
    { conversations: result.data },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
