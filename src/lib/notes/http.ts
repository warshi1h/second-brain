import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { parseJsonObjectText } from "@/lib/chat/validation";
import type { NoteErrorCode } from "@/types/notes";

export const NOTES_NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export type NoteHttpResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: NoteErrorCode;
      readonly error: string;
    };

export function notesJsonError(
  status: number,
  code: NoteErrorCode,
  error: string,
): NextResponse {
  return NextResponse.json(
    { error, code },
    { status, headers: NOTES_NO_STORE_HEADERS },
  );
}

export function notesUnauthorizedResponse(message?: string): NextResponse {
  return notesJsonError(
    401,
    "UNAUTHORIZED",
    message ?? "Authentication required.",
  );
}

export async function parseNotesJsonObjectBody(
  request: NextRequest,
  options?: { readonly allowEmpty?: boolean },
): Promise<
  | { readonly ok: true; readonly data: Record<string, unknown> }
  | { readonly ok: false; readonly response: NextResponse }
> {
  const rawBody = await request.text();
  if (options?.allowEmpty && rawBody.trim().length === 0) {
    return { ok: true, data: {} };
  }

  const parsed = parseJsonObjectText(rawBody);
  if (!parsed.ok) {
    return {
      ok: false,
      response: notesJsonError(400, "INVALID_REQUEST", parsed.error),
    };
  }

  return { ok: true, data: parsed.data };
}

export function notesServiceResultToResponse<T>(
  result: NoteHttpResult<T>,
  okStatus: number = 200,
): NextResponse {
  if (!result.ok) {
    return notesJsonError(result.status, result.code, result.error);
  }

  return NextResponse.json(result.data, {
    status: okStatus,
    headers: NOTES_NO_STORE_HEADERS,
  });
}
