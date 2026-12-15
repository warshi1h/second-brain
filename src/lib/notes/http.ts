import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { parseJsonObjectText } from "@/lib/chat/validation";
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

function parseContentLengthHeader(request: NextRequest): number | null {
  const raw = request.headers.get("content-length");
  if (!raw) {
    return null;
  }

  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function concatUint8Arrays(
  chunks: readonly Uint8Array[],
  totalBytes: number,
): Uint8Array {
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function readUtf8BodyWithinLimit(
  request: NextRequest,
  maxBytes: number,
): Promise<
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly response: NextResponse }
> {
  const contentLength = parseContentLengthHeader(request);
  if (contentLength !== null && contentLength > maxBytes) {
    return {
      ok: false,
      response: notesJsonError(
        413,
        "PAYLOAD_TOO_LARGE",
        "Request body exceeds the maximum allowed size.",
      ),
    };
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });

  if (!request.body) {
    let buffer: ArrayBuffer;
    try {
      buffer = await request.arrayBuffer();
    } catch {
      return {
        ok: false,
        response: notesJsonError(
          400,
          "INVALID_REQUEST",
          "Unable to read request body.",
        ),
      };
    }

    if (buffer.byteLength > maxBytes) {
      return {
        ok: false,
        response: notesJsonError(
          413,
          "PAYLOAD_TOO_LARGE",
          "Request body exceeds the maximum allowed size.",
        ),
      };
    }

    try {
      return { ok: true, text: decoder.decode(buffer) };
    } catch {
      return {
        ok: false,
        response: notesJsonError(
          400,
          "INVALID_REQUEST",
          "Request body must be valid UTF-8.",
        ),
      };
    }
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      if (!value || value.byteLength === 0) {
        continue;
      }

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return {
          ok: false,
          response: notesJsonError(
            413,
            "PAYLOAD_TOO_LARGE",
            "Request body exceeds the maximum allowed size.",
          ),
        };
      }

      chunks.push(value);
    }
  } catch {
    return {
      ok: false,
      response: notesJsonError(
        400,
        "INVALID_REQUEST",
        "Unable to read request body.",
      ),
    };
  } finally {
    reader.releaseLock();
  }

  try {
    const merged = concatUint8Arrays(chunks, totalBytes);
    return { ok: true, text: decoder.decode(merged) };
  } catch {
    return {
      ok: false,
      response: notesJsonError(
        400,
        "INVALID_REQUEST",
        "Request body must be valid UTF-8.",
      ),
    };
  }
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
    return bodyRead;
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
