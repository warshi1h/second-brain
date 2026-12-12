import "server-only";

import {
  chunkDocumentPages,
  ChunkingError,
  type ChunkablePageInput,
} from "@/lib/documents/chunk";
import {
  EMBEDDING_BATCH_SIZE,
  EMBEDDING_SLICE_BUDGET_MS,
  MAX_EMBEDDING_BATCHES_PER_REQUEST,
} from "@/lib/documents/constants";
import {
  buildStagedChunkPayloads,
  isConcurrentLockRpcError,
  isStaleAttemptRpcError,
  selectMissingChunkIndices,
  takeNextEmbeddingBatches,
} from "@/lib/documents/staging";
import { isValidUuid } from "@/lib/documents/validation";
import {
  formatDocumentEmbeddingPrompt,
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
} from "@/lib/gemini/constants";
import { embedDocumentPromptsBatch } from "@/lib/gemini/embeddings";
import { GeminiEmbeddingError } from "@/lib/gemini/validation";
import {
  DOCUMENT_SELECT_COLUMNS,
  getAuthenticatedContext,
  mapDocumentRow,
  type DocumentRow,
} from "@/services/documents/queries";
import type { DocumentRecord } from "@/types/documents";

type ServiceResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly status: number; readonly error: string };

export interface EmbedDocumentResult {
  readonly document: DocumentRecord;
  readonly done: boolean;
  readonly attemptId: string | null;
  readonly processedChunks: number;
  readonly totalChunks: number;
  readonly model: string;
  readonly dimensions: number;
}

interface ClaimRpcRow {
  attempt_id: string | null;
  already_ready: boolean;
  staged_indices: number[] | null;
}

interface DocumentEmbeddingGuardRow extends DocumentRow {
  processing_attempt_id: string | null;
}

async function fetchUpdatedDocument(
  supabase: NonNullable<Awaited<ReturnType<typeof getAuthenticatedContext>>>["supabase"],
  userId: string,
  documentId: string,
): Promise<DocumentRecord | null> {
  const { data, error } = await supabase
    .from("documents")
    .select(DOCUMENT_SELECT_COLUMNS)
    .eq("id", documentId)
    .eq("user_id", userId)
    .eq("source_type", "pdf")
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return mapDocumentRow(data as DocumentRow);
}

async function recordPreClaimFailure(
  supabase: NonNullable<Awaited<ReturnType<typeof getAuthenticatedContext>>>["supabase"],
  userId: string,
  documentId: string,
  message: string,
): Promise<void> {
  await supabase
    .from("documents")
    .update({
      embedding_status: "failed",
      embedding_error: message.slice(0, 500),
      embedding_attempt_id: null,
    })
    .eq("id", documentId)
    .eq("user_id", userId)
    .eq("source_type", "pdf")
    .neq("embedding_status", "processing");
}

async function failAttemptSafe(
  supabase: NonNullable<Awaited<ReturnType<typeof getAuthenticatedContext>>>["supabase"],
  documentId: string,
  attemptId: string,
  message: string,
): Promise<void> {
  await supabase.rpc("fail_document_embedding", {
    p_document_id: documentId,
    p_attempt_id: attemptId,
    p_error_message: message.slice(0, 500),
  });
}

export async function embedUserDocument(
  documentId: string,
  options: {
    readonly attemptId?: string | null;
    readonly force?: boolean;
  } = {},
): Promise<ServiceResult<EmbedDocumentResult>> {
  if (!isValidUuid(documentId)) {
    return {
      ok: false,
      status: 400,
      error: "Invalid document identifier.",
    };
  }

  const continueAttemptId = options.attemptId?.trim() || null;
  if (continueAttemptId !== null && !isValidUuid(continueAttemptId)) {
    return {
      ok: false,
      status: 400,
      error: "Invalid embedding attempt identifier.",
    };
  }

  const context = await getAuthenticatedContext();
  if (!context) {
    return {
      ok: false,
      status: 401,
      error: "You must be signed in to generate document embeddings.",
    };
  }

  const { supabase, user } = context;

  const { data: docRow, error: docError } = await supabase
    .from("documents")
    .select(`${DOCUMENT_SELECT_COLUMNS}, processing_attempt_id`)
    .eq("id", documentId)
    .eq("user_id", user.id)
    .eq("source_type", "pdf")
    .maybeSingle();

  if (docError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load document metadata.",
    };
  }

  if (!docRow) {
    return {
      ok: false,
      status: 404,
      error: "Document not found.",
    };
  }

  const existingDoc = docRow as DocumentEmbeddingGuardRow;

  if (existingDoc.status === "uploading") {
    return {
      ok: false,
      status: 409,
      error: "Document upload is still in progress.",
    };
  }

  if (
    existingDoc.status !== "ready" ||
    existingDoc.page_count === null ||
    existingDoc.processing_attempt_id !== null
  ) {
    return {
      ok: false,
      status: 409,
      error: "PDF text extraction must finish before generating embeddings.",
    };
  }

  const { data: pageRows, error: pagesError } = await supabase
    .from("document_pages")
    .select("page_number, content")
    .eq("document_id", documentId)
    .eq("user_id", user.id)
    .order("page_number", { ascending: true });

  if (pagesError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load extracted document pages.",
    };
  }

  if (!pageRows || pageRows.length === 0) {
    return {
      ok: false,
      status: 409,
      error: "No extracted pages were found. Extract PDF text before indexing.",
    };
  }

  const chunkInputs: ChunkablePageInput[] = pageRows.map((row) => ({
    pageNumber: row.page_number as number,
    content: (row.content as string) ?? "",
  }));

  let chunked;
  try {
    chunked = chunkDocumentPages(existingDoc.title, chunkInputs);
  } catch (error) {
    if (error instanceof ChunkingError) {
      if (continueAttemptId === null) {
        await recordPreClaimFailure(
          supabase,
          user.id,
          documentId,
          error.message,
        );
      }
      return {
        ok: false,
        status: 422,
        error: error.message,
      };
    }
    throw error;
  }

  const totalChunks = chunked.chunks.length;

  const { data: claimData, error: claimError } = await supabase.rpc(
    "claim_or_resume_document_embedding",
    {
      p_document_id: documentId,
      p_chunk_spec_hash: chunked.chunkSpecHash,
      p_expected_chunk_count: totalChunks,
      p_continue_attempt_id: continueAttemptId,
      p_force: Boolean(options.force),
    },
  );

  if (claimError) {
    if (
      isConcurrentLockRpcError(claimError.code, claimError.message) ||
      isStaleAttemptRpcError(claimError.message)
    ) {
      return {
        ok: false,
        status: 409,
        error: claimError.message || "Document embeddings are already being generated.",
      };
    }

    if (claimError.code === "P0002") {
      return {
        ok: false,
        status: 404,
        error: "Document or active embedding attempt not found.",
      };
    }

    return {
      ok: false,
      status: 500,
      error: "Failed to start embedding job.",
    };
  }

  const claimRow = (Array.isArray(claimData) ? claimData[0] : claimData) as
    | ClaimRpcRow
    | undefined;

  if (!claimRow) {
    return {
      ok: false,
      status: 500,
      error: "Invalid response when claiming embedding job.",
    };
  }

  if (claimRow.already_ready) {
    const currentDoc =
      (await fetchUpdatedDocument(supabase, user.id, documentId)) ??
      mapDocumentRow(existingDoc);
    return {
      ok: true,
      data: {
        document: currentDoc,
        done: true,
        attemptId: null,
        processedChunks: totalChunks,
        totalChunks,
        model: GEMINI_EMBEDDING_MODEL,
        dimensions: GEMINI_EMBEDDING_DIMENSIONS,
      },
    };
  }

  const activeAttemptId = claimRow.attempt_id;
  if (!activeAttemptId) {
    return {
      ok: false,
      status: 500,
      error: "Missing fencing token for embedding attempt.",
    };
  }

  const stagedIndices = claimRow.staged_indices ?? [];
  const missingIndices = selectMissingChunkIndices(totalChunks, stagedIndices);
  let stagedCountSoFar = stagedIndices.length;

  try {
    const sliceDeadlineMs = Date.now() + EMBEDDING_SLICE_BUDGET_MS;
    const batches = takeNextEmbeddingBatches(
      missingIndices,
      EMBEDDING_BATCH_SIZE,
      MAX_EMBEDDING_BATCHES_PER_REQUEST,
    );

    let processedInSlice = 0;

    for (let batchIdx = 0; batchIdx < batches.length; batchIdx += 1) {
      // Stop cleanly with staged progress if time budget gets tight after >= 1 batch.
      if (batchIdx > 0 && Date.now() + 2_500 >= sliceDeadlineMs) {
        break;
      }

      const batchIndices = batches[batchIdx]!;
      const prompts = batchIndices.map((idx) =>
        formatDocumentEmbeddingPrompt(
          existingDoc.title,
          chunked.chunks[idx]!.content,
        ),
      );

      const vectors = await embedDocumentPromptsBatch(prompts, {
        deadlineMs: sliceDeadlineMs,
      });

      const stagedPayloads = buildStagedChunkPayloads(
        chunked.chunks,
        batchIndices,
        vectors,
      );

      const { data: stagedCountData, error: stageError } = await supabase.rpc(
        "stage_document_chunks_batch",
        {
          p_document_id: documentId,
          p_attempt_id: activeAttemptId,
          p_chunk_spec_hash: chunked.chunkSpecHash,
          p_chunks: stagedPayloads,
        },
      );

      if (stageError) {
        if (isStaleAttemptRpcError(stageError.message)) {
          return {
            ok: false,
            status: 409,
            error: "Embedding job was superseded by a newer request.",
          };
        }
        throw new Error(
          stageError.message || "Failed to persist staged embedding batch.",
        );
      }

      processedInSlice += batchIndices.length;
      if (typeof stagedCountData === "number") {
        stagedCountSoFar = stagedCountData;
      } else {
        stagedCountSoFar += batchIndices.length;
      }
    }

    const remainingMissing = missingIndices.length - processedInSlice;

    if (remainingMissing > 0 || stagedCountSoFar < totalChunks) {
      const updatedDoc =
        (await fetchUpdatedDocument(supabase, user.id, documentId)) ??
        mapDocumentRow(existingDoc);

      return {
        ok: true,
        data: {
          document: updatedDoc,
          done: false,
          attemptId: activeAttemptId,
          processedChunks: stagedCountSoFar,
          totalChunks,
          model: GEMINI_EMBEDDING_MODEL,
          dimensions: GEMINI_EMBEDDING_DIMENSIONS,
        },
      };
    }

    const { error: publishError } = await supabase.rpc(
      "publish_staged_document_chunks",
      {
        p_document_id: documentId,
        p_attempt_id: activeAttemptId,
        p_chunk_spec_hash: chunked.chunkSpecHash,
        p_expected_chunk_count: totalChunks,
      },
    );

    if (publishError) {
      if (isStaleAttemptRpcError(publishError.message)) {
        return {
          ok: false,
          status: 409,
          error: "Embedding job was superseded by a newer request.",
        };
      }
      throw new Error(
        publishError.message || "Failed to publish completed document chunks.",
      );
    }

    const publishedDoc = await fetchUpdatedDocument(supabase, user.id, documentId);
    if (!publishedDoc) {
      return {
        ok: false,
        status: 500,
        error: "Embeddings published, but updated document metadata could not be reloaded.",
      };
    }

    return {
      ok: true,
      data: {
        document: publishedDoc,
        done: true,
        attemptId: null,
        processedChunks: totalChunks,
        totalChunks,
        model: GEMINI_EMBEDDING_MODEL,
        dimensions: GEMINI_EMBEDDING_DIMENSIONS,
      },
    };
  } catch (error) {
    if (error instanceof GeminiEmbeddingError) {
      await failAttemptSafe(
        supabase,
        documentId,
        activeAttemptId,
        error.message,
      );
      return {
        ok: false,
        status: error.httpStatus,
        error: error.message,
      };
    }

    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message
        : "Unexpected error while generating document embeddings.";

    await failAttemptSafe(supabase, documentId, activeAttemptId, message);

    return {
      ok: false,
      status: 500,
      error: message,
    };
  }
}
