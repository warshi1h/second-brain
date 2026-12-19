import "server-only";

import { ChunkingError } from "@/lib/documents/chunk";
import {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
} from "@/lib/gemini/constants";
import { chunkNoteContent } from "@/lib/notes/chunk";
import { NOTE_EMBEDDING_SLICE_BUDGET_MS } from "@/lib/notes/constants";
import {
  embedNoteChunksInBatches,
  type EmbedNoteBatchesResult,
} from "@/lib/notes/embedding";
import {
  buildClaimNoteEmbeddingRpcArgs,
  buildFailNoteEmbeddingRpcArgs,
  buildPublishNoteChunksPayload,
  buildPublishNoteChunksRpcArgs,
  classifyNoteDbError,
  classifyNoteEmbeddingError,
  mapNoteJoinedRowToRecord,
  parseClaimNoteEmbeddingRpcRow,
  parseNoteJoinedRow,
} from "@/lib/notes/rpc";
import { validateEmbedNoteInput, validateNoteId } from "@/lib/notes/validation";
import { getAuthenticatedContext } from "@/services/documents/queries";
import {
  type AuthenticatedNoteContext,
  getUserNoteById,
  NOTE_JOINED_SELECT_COLUMNS,
  type NoteServiceResult,
} from "@/services/notes/queries";
import type { EmbedNoteInput, EmbedNoteResult, NoteRecord } from "@/types/notes";

export type EmbedNoteChunksFn = (
  title: string,
  chunks: ReturnType<typeof chunkNoteContent>["chunks"],
  options?: {
    readonly deadlineMs?: number;
    readonly batchSize?: number;
  },
) => Promise<EmbedNoteBatchesResult>;

async function failNoteAttemptSafe(
  context: AuthenticatedNoteContext,
  noteId: string,
  attemptId: string,
  errorMessage: string,
): Promise<void> {
  try {
    await context.supabase.rpc(
      "fail_note_embedding",
      buildFailNoteEmbeddingRpcArgs(noteId, attemptId, errorMessage),
    );
  } catch {
    // Best-effort status update; attempt fencing prevents clobbering newer claims.
  }
}

/**
 * Generates and atomically publishes 768-dimensional Gemini Embedding 2 vectors
 * for an authenticated user's Markdown note with optimistic version and attempt fencing.
 */
export async function embedUserNote(
  noteId: string,
  input: EmbedNoteInput = {},
  options?: {
    readonly context?: AuthenticatedNoteContext | null;
    readonly embedChunks?: EmbedNoteChunksFn;
  },
): Promise<NoteServiceResult<EmbedNoteResult>> {
  try {
    const context =
      options?.context === undefined
        ? await getAuthenticatedContext()
        : options.context;
    if (!context) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "You must be signed in to index notes.",
      };
    }

    const idResult = validateNoteId(noteId);
    if (!idResult.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_REQUEST",
        error: idResult.error,
      };
    }

    const inputResult = validateEmbedNoteInput(input);
    if (!inputResult.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_REQUEST",
        error: inputResult.error,
      };
    }

    const normalizedId = idResult.data;
    const { expectedContentVersion, force } = inputResult.data;

    const { data: noteData, error: fetchError } = await context.supabase
      .from("notes")
      .select(NOTE_JOINED_SELECT_COLUMNS)
      .eq("id", normalizedId)
      .eq("user_id", context.user.id)
      .eq("documents.source_type", "note")
      .maybeSingle();

    if (fetchError) {
      const failure = classifyNoteDbError(fetchError, "claim");
      return { ok: false, ...failure };
    }

    if (!noteData) {
      return {
        ok: false,
        status: 404,
        code: "NOT_FOUND",
        error: "Note not found.",
      };
    }

    const noteRow = parseNoteJoinedRow(noteData);
    if (!noteRow) {
      return {
        ok: false,
        status: 500,
        code: "NOTE_FAILED",
        error: "Unexpected response while loading note for indexing.",
      };
    }

    if (noteRow.content.trim().length === 0) {
      return {
        ok: false,
        status: 422,
        code: "EMPTY_NOTE",
        error: "Add content to this note before indexing it.",
      };
    }

    if (
      expectedContentVersion !== null &&
      noteRow.content_version !== expectedContentVersion
    ) {
      return {
        ok: false,
        status: 409,
        code: "VERSION_CONFLICT",
        error:
          "Note content changed before indexing started. Retry indexing on the latest version.",
      };
    }

    let chunked: ReturnType<typeof chunkNoteContent>;
    try {
      chunked = chunkNoteContent(noteRow.title, noteRow.content);
    } catch (error) {
      if (error instanceof ChunkingError) {
        const failure = classifyNoteEmbeddingError(error);
        return { ok: false, ...failure };
      }
      return {
        ok: false,
        status: 500,
        code: "NOTE_FAILED",
        error: "Failed to chunk note content for indexing.",
      };
    }

    const { chunks, chunkSpecHash } = chunked;

    const { data: claimData, error: claimError } = await context.supabase.rpc(
      "claim_note_embedding",
      buildClaimNoteEmbeddingRpcArgs({
        noteId: normalizedId,
        chunkSpecHash,
        expectedChunkCount: chunks.length,
        expectedContentVersion: noteRow.content_version,
        expectedContentHash: noteRow.content_hash,
        force,
      }),
    );

    if (claimError) {
      const failure = classifyNoteDbError(claimError, "claim");
      return { ok: false, ...failure };
    }

    const claimRow = parseClaimNoteEmbeddingRpcRow(claimData);
    if (!claimRow) {
      return {
        ok: false,
        status: 500,
        code: "NOTE_FAILED",
        error: "Unexpected response while claiming note indexing.",
      };
    }

    if (claimRow.already_ready) {
      return {
        ok: true,
        data: {
          note: mapNoteJoinedRowToRecord(noteRow),
          done: true,
          attemptId: null,
          processedChunks: chunks.length,
          totalChunks: chunks.length,
          model: GEMINI_EMBEDDING_MODEL,
          dimensions: GEMINI_EMBEDDING_DIMENSIONS,
        },
      };
    }

    const attemptId = claimRow.attempt_id;
    if (!attemptId) {
      return {
        ok: false,
        status: 500,
        code: "NOTE_FAILED",
        error: "Missing note indexing attempt identifier.",
      };
    }

    const embedChunks = options?.embedChunks ?? embedNoteChunksInBatches;
    let embedded: EmbedNoteBatchesResult;
    try {
      embedded = await embedChunks(noteRow.title, chunks, {
        deadlineMs: Date.now() + NOTE_EMBEDDING_SLICE_BUDGET_MS,
      });
    } catch (error) {
      const failure = classifyNoteEmbeddingError(error);
      await failNoteAttemptSafe(context, normalizedId, attemptId, failure.error);
      return { ok: false, ...failure };
    }

    let publishPayload: ReturnType<typeof buildPublishNoteChunksPayload>;
    try {
      publishPayload = buildPublishNoteChunksPayload(chunks, embedded.vectors);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Generated note embeddings failed validation.";
      await failNoteAttemptSafe(context, normalizedId, attemptId, message);
      return {
        ok: false,
        status: 502,
        code: "EMBEDDING_UNAVAILABLE",
        error: "Generated note embeddings failed validation.",
      };
    }

    const { error: publishError } = await context.supabase.rpc(
      "publish_note_chunks",
      buildPublishNoteChunksRpcArgs({
        noteId: normalizedId,
        attemptId,
        chunkSpecHash,
        expectedContentVersion: claimRow.content_version,
        expectedContentHash: claimRow.content_hash,
        chunks: publishPayload,
      }),
    );

    if (publishError) {
      const failure = classifyNoteDbError(publishError, "publish");
      if (failure.code !== "VERSION_CONFLICT") {
        await failNoteAttemptSafe(
          context,
          normalizedId,
          attemptId,
          failure.error,
        );
      }
      return { ok: false, ...failure };
    }

    const refreshed = await getUserNoteById(normalizedId, { context });
    const updatedNote: NoteRecord = refreshed.ok
      ? refreshed.data
      : {
          ...mapNoteJoinedRowToRecord(noteRow),
          embeddingStatus: "ready",
          indexingState: "ready",
          embeddingError: null,
          chunkCount: chunks.length,
          embeddedAt: new Date().toISOString(),
        };

    return {
      ok: true,
      data: {
        note: updatedNote,
        done: true,
        attemptId,
        processedChunks: chunks.length,
        totalChunks: chunks.length,
        model: embedded.model,
        dimensions: embedded.dimensions,
      },
    };
  } catch {
    return {
      ok: false,
      status: 500,
      code: "NOTE_FAILED",
      error: "Failed to index note. Please try again.",
    };
  }
}
