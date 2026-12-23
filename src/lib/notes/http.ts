import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { parseJsonObjectText } from "@/lib/chat/validation";
import { readUtf8BodyWithinLimit } from "@/lib/http/request-body";
import { NOTE_MAX_REQUEST_BODY_BYTES } from "@/lib/notes/constants";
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
  options?: {
    readonly allowEmpty?: boolean;
    readonly maxBytes?: number;
    readonly allowedKeys?: readonly string[];
  },
): Promise<
  | { readonly ok: true; readonly data: Record<string, unknown> }
  | { readonly ok: false; readonly response: NextResponse }
> {
  const maxBytes = options?.maxBytes ?? NOTE_MAX_REQUEST_BODY_BYTES;
  const bodyRead = await readUtf8BodyWithinLimit(request, maxBytes);
  if (!bodyRead.ok) {
    return {
      ok: false,
      response: notesJsonError(
        bodyRead.status,
        bodyRead.status === 413 ? "PAYLOAD_TOO_LARGE" : "INVALID_REQUEST",
        bodyRead.error,
      ),
    };
  }

  const rawBody = bodyRead.text;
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

  if (options?.allowedKeys) {
    const allowedSet = new Set(options.allowedKeys);
    const hasUnsupportedKey = Object.keys(parsed.data).some(
      (key) => !allowedSet.has(key),
    );
    if (hasUnsupportedKey) {
      return {
        ok: false,
        response: notesJsonError(
          400,
          "INVALID_REQUEST",
          "Request body contains an unsupported field.",
        ),
      };
    }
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
