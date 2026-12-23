import type { NextRequest } from "next/server";
import { parseJsonObjectText } from "@/lib/chat/validation";

export type ReadBodyWithinLimitResult =
  | { readonly ok: true; readonly text: string }
  | {
      readonly ok: false;
      readonly status: 400 | 413;
      readonly error: string;
    };

export type ParseJsonBodyWithinLimitResult =
  | { readonly ok: true; readonly data: Record<string, unknown> }
  | {
      readonly ok: false;
      readonly status: 400 | 413;
      readonly error: string;
    };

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

/**
 * Streams and UTF-8 decodes a request body while enforcing a strict byte ceiling,
 * returning HTTP 413 before allocating unbounded memory on oversized payloads.
 */
export async function readUtf8BodyWithinLimit(
  request: NextRequest,
  maxBytes: number,
): Promise<ReadBodyWithinLimitResult> {
  const contentLength = parseContentLengthHeader(request);
  if (contentLength !== null && contentLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: "Request body exceeds the maximum allowed size.",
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
        status: 400,
        error: "Unable to read request body.",
      };
    }

    if (buffer.byteLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Request body exceeds the maximum allowed size.",
      };
    }

    try {
      return { ok: true, text: decoder.decode(buffer) };
    } catch {
      return {
        ok: false,
        status: 400,
        error: "Request body must be valid UTF-8.",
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
          status: 413,
          error: "Request body exceeds the maximum allowed size.",
        };
      }

      chunks.push(value);
    }
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Unable to read request body.",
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
      status: 400,
      error: "Request body must be valid UTF-8.",
    };
  }
}

/**
 * Reads and validates a bounded JSON object body.
 */
export async function parseJsonObjectWithinLimit(
  request: NextRequest,
  options: {
    readonly maxBytes: number;
    readonly allowEmpty?: boolean;
  },
): Promise<ParseJsonBodyWithinLimitResult> {
  const bodyRead = await readUtf8BodyWithinLimit(request, options.maxBytes);
  if (!bodyRead.ok) {
    return bodyRead;
  }

  if (options.allowEmpty && bodyRead.text.trim().length === 0) {
    return { ok: true, data: {} };
  }

  const parsed = parseJsonObjectText(bodyRead.text);
  if (!parsed.ok) {
    return {
      ok: false,
      status: 400,
      error: parsed.error,
    };
  }

  return { ok: true, data: parsed.data };
}
