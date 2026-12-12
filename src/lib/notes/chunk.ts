import { createHash } from "node:crypto";
import type {
  ChunkNoteOptions,
  ChunkNoteResult,
  NoteChunkItem,
} from "../../types/notes";
import {
  ChunkingError,
  chunkNormalizedText,
  estimateChunkTokens,
} from "../documents/chunk";
import {
  CHUNK_MAX_CHARS,
  CHUNK_OVERLAP_CHARS,
  CHUNK_TARGET_CHARS,
} from "../documents/constants";
import {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
} from "../gemini/constants";
import { NOTE_CHUNKER_VERSION, NOTE_MAX_CHUNKS } from "./constants";

const NUL_BYTE_REGEX = /\u0000/g;
const CRLF_REGEX = /\r\n?/g;
const EXCESS_NEWLINES_REGEX = /\n{3,}/g;
const WHITESPACE_ONLY_REGEX = /^\s*$/;

/**
 * Normalizes Markdown text for chunking while preserving code-block
 * indentation, list nesting, tables, headings, and meaningful line breaks.
 */
export function normalizeNoteChunkText(raw: string): string {
  return raw
    .replace(NUL_BYTE_REGEX, "")
    .replace(CRLF_REGEX, "\n")
    .replace(EXCESS_NEWLINES_REGEX, "\n\n")
    .trim();
}

export function computeNoteChunkSpecHash(
  title: string,
  content: string,
  options: Required<
    Pick<ChunkNoteOptions, "targetChars" | "maxChars" | "overlapChars">
  >,
): string {
  const hash = createHash("sha256");
  hash.update(
    JSON.stringify({
      chunkerVersion: NOTE_CHUNKER_VERSION,
      model: GEMINI_EMBEDDING_MODEL,
      dimensions: GEMINI_EMBEDDING_DIMENSIONS,
      targetChars: options.targetChars,
      maxChars: options.maxChars,
      overlapChars: options.overlapChars,
      title: title.trim() || "none",
      content: normalizeNoteChunkText(content),
    }),
  );
  return hash.digest("hex");
}

/**
 * Splits a Markdown note into deterministic chunks using shared recursive
 * boundary splitting and overlap logic without PDF page numbers.
 */
export function chunkNoteContent(
  title: string,
  content: string,
  options: ChunkNoteOptions = {},
): ChunkNoteResult {
  const targetChars = options.targetChars ?? CHUNK_TARGET_CHARS;
  const maxChars = options.maxChars ?? CHUNK_MAX_CHARS;
  const overlapChars = options.overlapChars ?? CHUNK_OVERLAP_CHARS;
  const maxChunks = options.maxChunks ?? NOTE_MAX_CHUNKS;

  const normalized = normalizeNoteChunkText(content);
  if (normalized.length === 0 || WHITESPACE_ONLY_REGEX.test(normalized)) {
    throw new ChunkingError(
      "EMPTY_CHUNKS",
      "Add content to this note before indexing it.",
    );
  }

  const rawChunks = chunkNormalizedText(normalized, {
    targetChars,
    maxChars,
    overlapChars,
    preserveSeparators: true,
  });

  const chunks: NoteChunkItem[] = [];
  let totalEstimatedTokens = 0;

  for (const chunkText of rawChunks) {
    if (chunkText.length === 0 || WHITESPACE_ONLY_REGEX.test(chunkText)) {
      continue;
    }

    if (chunks.length >= maxChunks) {
      throw new ChunkingError(
        "TOO_MANY_CHUNKS",
        `This note generates more than ${maxChunks} text chunks, which exceeds the current indexing limit.`,
      );
    }

    const tokenCount = estimateChunkTokens(chunkText);
    totalEstimatedTokens += tokenCount;

    chunks.push({
      chunkIndex: chunks.length,
      content: chunkText,
      tokenCount,
    });
  }

  if (chunks.length === 0) {
    throw new ChunkingError(
      "EMPTY_CHUNKS",
      "Add content to this note before indexing it.",
    );
  }

  const chunkSpecHash = computeNoteChunkSpecHash(title, normalized, {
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
