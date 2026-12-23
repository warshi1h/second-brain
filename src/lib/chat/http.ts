import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { parseJsonObjectWithinLimit } from "@/lib/http/request-body";
import type { ChatServiceResult } from "@/services/ai/conversations";
import type { ChatErrorCode } from "@/types/chat";

export const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;
const CHAT_MAX_REQUEST_BODY_BYTES = 32_768;

export function chatJsonError(
  status: number,
  code: ChatErrorCode,
  error: string,
): NextResponse {
  return NextResponse.json(
    { error, code },
    { status, headers: NO_STORE_HEADERS },
  );
}

export function chatUnauthorizedResponse(message?: string): NextResponse {
  return chatJsonError(
    401,
    "UNAUTHORIZED",
    message ?? "Authentication required.",
  );
}

export async function parseJsonObjectBody(
  request: NextRequest,
): Promise<
  | { readonly ok: true; readonly data: Record<string, unknown> }
  | { readonly ok: false; readonly response: NextResponse }
> {
  const parsed = await parseJsonObjectWithinLimit(request, {
    maxBytes: CHAT_MAX_REQUEST_BODY_BYTES,
  });
  if (!parsed.ok) {
    return {
      ok: false,
      response: chatJsonError(parsed.status, "INVALID_REQUEST", parsed.error),
    };
  }
  return { ok: true, data: parsed.data };
}

export function chatServiceResultToResponse<T>(
  result: ChatServiceResult<T>,
  okStatus: number = 200,
): NextResponse {
  if (!result.ok) {
    return chatJsonError(result.status, result.code, result.error);
  }

  return NextResponse.json(result.data, {
    status: okStatus,
    headers: NO_STORE_HEADERS,
  });
}
