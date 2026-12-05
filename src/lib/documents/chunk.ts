import { createHash } from "node:crypto";
import {
  CHUNK_MAX_CHARS,
  CHUNK_OVERLAP_CHARS,
  CHUNK_TARGET_CHARS,
  MAX_CHUNKS_PER_DOCUMENT,
} from "./constants";
import {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
} from "../gemini/constants";

export const CHUNKER_VERSION = "page-recursive-v1" as const;

export interface ChunkablePageInput {
  readonly pageNumber: number;
  readonly content: string;
}

export interface DocumentChunkItem {
  readonly chunkIndex: number;
  readonly pageNumber: number;
  readonly content: string;
  readonly tokenCount: number;
}

export interface ChunkDocumentOptions {
  readonly targetChars?: number;
  readonly maxChars?: number;
  readonly overlapChars?: number;
  readonly maxChunks?: number;
}

export interface ChunkDocumentResult {
  readonly chunks: readonly DocumentChunkItem[];
  readonly totalEstimatedTokens: number;
  readonly chunkSpecHash: string;
}

export type ChunkingErrorCode = "EMPTY_CHUNKS" | "TOO_MANY_CHUNKS";

export class ChunkingError extends Error {
  readonly code: ChunkingErrorCode;

  constructor(code: ChunkingErrorCode, message: string) {
    super(message);
    this.name = "ChunkingError";
    this.code = code;
  }
}

const NUL_BYTE_REGEX = /\u0000/g;
const CRLF_REGEX = /\r\n?/g;
const HORIZONTAL_SPACE_REGEX = /[ \t]+/g;
const EXCESS_NEWLINES_REGEX = /\n{3,}/g;
const WHITESPACE_ONLY_REGEX = /^\s*$/;

const SPLIT_SEPARATORS: readonly string[] = [
  "\n\n",
  "\n",
  ". ",
  "? ",
  "! ",
  "; ",
  ", ",
  " ",
  "",
];

export function normalizeChunkSourceText(raw: string): string {
  return raw
    .replace(NUL_BYTE_REGEX, "")
    .replace(CRLF_REGEX, "\n")
    .replace(HORIZONTAL_SPACE_REGEX, " ")
    .replace(EXCESS_NEWLINES_REGEX, "\n\n")
    .trim();
}

/**
 * Deterministic local token estimate (~4 characters per token) used for
 * `document_chunks.token_count` prompt-budget metadata. Actual Gemini input
 * limit enforcement uses Google's official `countTokens` API.
 */
export function estimateChunkTokens(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return 0;
  }
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

function splitKeepingBoundary(text: string, separator: string): string[] {
  if (separator === "") {
    return Array.from(text);
  }

  const keepWithLeft =
    separator === ". " ||
    separator === "? " ||
    separator === "! " ||
    separator === "; " ||
    separator === ", ";

  const rawParts = text.split(separator);
  if (rawParts.length <= 1) {
    return [text];
  }

  const pieces: string[] = [];
  for (let i = 0; i < rawParts.length; i += 1) {
    const part = rawParts[i] ?? "";
    const isLast = i === rawParts.length - 1;
    const candidate =
      !isLast && keepWithLeft ? `${part}${separator.trimEnd()}` : part;
    const cleaned = candidate.trim();
    if (cleaned.length > 0) {
      pieces.push(cleaned);
    }
  }
  return pieces;
}

function splitTextRecursively(
  text: string,
  maxSegmentChars: number,
  separatorIndex = 0,
): string[] {
  const cleaned = text.trim();
  if (cleaned.length === 0) {
    return [];
  }
  if (cleaned.length <= maxSegmentChars) {
    return [cleaned];
  }

  for (let idx = separatorIndex; idx < SPLIT_SEPARATORS.length; idx += 1) {
    const separator = SPLIT_SEPARATORS[idx] ?? "";
    if (separator === "") {
      const codePoints = Array.from(cleaned);
      const slices: string[] = [];
      for (let start = 0; start < codePoints.length; start += maxSegmentChars) {
        const piece = codePoints
          .slice(start, start + maxSegmentChars)
          .join("")
          .trim();
        if (piece.length > 0) {
          slices.push(piece);
        }
      }
      return slices;
    }

    if (!cleaned.includes(separator)) {
      continue;
    }

    const parts = splitKeepingBoundary(cleaned, separator);
    if (parts.length <= 1) {
      continue;
    }

    const result: string[] = [];
    let buffer = "";

    const joiner = separator === "\n\n" ? "\n\n" : separator === "\n" ? "\n" : " ";

    for (const part of parts) {
      if (part.length > maxSegmentChars) {
        if (buffer.length > 0) {
          result.push(buffer);
          buffer = "";
        }
        result.push(...splitTextRecursively(part, maxSegmentChars, idx + 1));
        continue;
      }

      if (buffer.length === 0) {
        buffer = part;
      } else if (buffer.length + joiner.length + part.length <= maxSegmentChars) {
        buffer = `${buffer}${joiner}${part}`;
      } else {
        result.push(buffer);
        buffer = part;
      }
    }

    if (buffer.length > 0) {
      result.push(buffer);
    }

    if (result.length > 0) {
      return result;
    }
  }

  return [cleaned];
}

function extractWordAlignedTail(text: string, maxOverlapChars: number): string {
  if (maxOverlapChars <= 0 || text.length === 0) {
    return "";
  }
  if (text.length <= maxOverlapChars) {
    return text;
  }

  const sliceStart = text.length - maxOverlapChars;
  const rawTail = text.slice(sliceStart);
  const firstSpace = rawTail.search(/\s/);

  if (firstSpace !== -1 && firstSpace < rawTail.length - 1) {
    const aligned = rawTail.slice(firstSpace + 1).trim();
    if (aligned.length > 0) {
      return aligned;
    }
  }

  return rawTail.trim();
}

function chunkNormalizedPage(
  pageText: string,
  targetChars: number,
  maxChars: number,
  overlapChars: number,
): string[] {
  if (pageText.length <= maxChars) {
    return [pageText];
  }

  const segments = splitTextRecursively(
    pageText,
    Math.max(100, Math.min(targetChars, maxChars - Math.min(overlapChars, 300))),
  );

  if (segments.length <= 1) {
    return segments;
  }

  const chunks: string[] = [];
  let segCursor = 0;
  let carryPrefix = "";

  while (segCursor < segments.length) {
    let current = carryPrefix;
    const startCursor = segCursor;

    while (segCursor < segments.length) {
      const seg = segments[segCursor] ?? "";
      const candidate = current.length === 0 ? seg : `${current} ${seg}`;

      if (
        current.length === 0 ||
        candidate.length <= targetChars ||
        (segCursor === startCursor && candidate.length <= maxChars)
      ) {
        current = candidate;
        segCursor += 1;
        if (current.length >= targetChars) {
          break;
        }
      } else {
        break;
      }
    }

    // Guarantee forward progress if carryPrefix alone blocked the first new segment.
    if (segCursor === startCursor) {
      const seg = segments[segCursor] ?? "";
      current = seg.slice(0, maxChars).trim();
      segCursor += 1;
    }

    const finalized = current.trim();
    if (finalized.length > 0) {
      chunks.push(finalized);
    }

    if (segCursor >= segments.length) {
      break;
    }

    const nextSegLen = (segments[segCursor] ?? "").length;
    const maxAllowedCarry = Math.max(0, maxChars - nextSegLen - 1);
    const desiredOverlap = Math.min(overlapChars, maxAllowedCarry);
    carryPrefix = extractWordAlignedTail(finalized, desiredOverlap);
  }

  return chunks;
}

export function computeChunkSpecHash(
  title: string,
  pages: readonly ChunkablePageInput[],
  options: Required<
    Pick<ChunkDocumentOptions, "targetChars" | "maxChars" | "overlapChars">
  >,
): string {
  const hash = createHash("sha256");
  hash.update(
    JSON.stringify({
      chunkerVersion: CHUNKER_VERSION,
      model: GEMINI_EMBEDDING_MODEL,
      dimensions: GEMINI_EMBEDDING_DIMENSIONS,
      targetChars: options.targetChars,
      maxChars: options.maxChars,
      overlapChars: options.overlapChars,
      title: title.trim() || "none",
      pages: [...pages]
        .sort((a, b) => a.pageNumber - b.pageNumber)
        .map((p) => [p.pageNumber, normalizeChunkSourceText(p.content)]),
    }),
  );
  return hash.digest("hex");
}

/**
 * Splits extracted PDF pages into deterministic, page-bounded chunks while
 * preserving page numbers and contiguous zero-based chunk ordering.
 */
export function chunkDocumentPages(
  title: string,
  pages: readonly ChunkablePageInput[],
  options: ChunkDocumentOptions = {},
): ChunkDocumentResult {
  const targetChars = options.targetChars ?? CHUNK_TARGET_CHARS;
  const maxChars = options.maxChars ?? CHUNK_MAX_CHARS;
  const overlapChars = options.overlapChars ?? CHUNK_OVERLAP_CHARS;
  const maxChunks = options.maxChunks ?? MAX_CHUNKS_PER_DOCUMENT;

  const sortedPages = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const chunks: DocumentChunkItem[] = [];
  let totalEstimatedTokens = 0;

  for (const page of sortedPages) {
    if (!Number.isInteger(page.pageNumber) || page.pageNumber < 1) {
      continue;
    }

    const normalized = normalizeChunkSourceText(page.content);
    if (normalized.length === 0 || WHITESPACE_ONLY_REGEX.test(normalized)) {
      continue;
    }

    const pageChunks = chunkNormalizedPage(
      normalized,
      targetChars,
      maxChars,
      overlapChars,
    );

    for (const content of pageChunks) {
      if (content.length === 0 || WHITESPACE_ONLY_REGEX.test(content)) {
        continue;
      }

      if (chunks.length >= maxChunks) {
        throw new ChunkingError(
          "TOO_MANY_CHUNKS",
          `This document generates more than ${maxChunks} text chunks, which exceeds the current indexing limit.`,
        );
      }

      const tokenCount = estimateChunkTokens(content);
      totalEstimatedTokens += tokenCount;

      chunks.push({
        chunkIndex: chunks.length,
        pageNumber: page.pageNumber,
        content,
        tokenCount,
      });
    }
  }

  if (chunks.length === 0) {
    throw new ChunkingError(
      "EMPTY_CHUNKS",
      "This PDF does not contain enough usable text to index.",
    );
  }

  const chunkSpecHash = computeChunkSpecHash(title, sortedPages, {
    targetChars,
    maxChars,
    overlapChars,
  });

  return {
    chunks,
    totalEstimatedTokens,
    chunkSpecHash,
  };
}
