import "server-only";

import {
  DOCUMENTS_BUCKET,
  MAX_PDF_SIZE_BYTES,
  PDF_DOWNLOAD_TIMEOUT_MS,
  STALE_PROCESSING_TIMEOUT_MS,
} from "@/lib/documents/constants";
import { isValidUuid } from "@/lib/documents/validation";
import { extractPdfPages, PdfExtractionError } from "@/lib/pdf/extract";
import {
  DOCUMENT_SELECT_COLUMNS,
  getAuthenticatedContext,
  mapDocumentRow,
} from "@/services/documents/queries";
import type { DocumentRecord } from "@/types/documents";

type ServiceResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly status: number; readonly error: string };

export interface ProcessDocumentResult {
  readonly document: DocumentRecord;
  readonly pageCount: number;
  readonly totalCharCount: number;
  readonly totalBytes: number;
  readonly warning: string | null;
}

const MAX_ERROR_MESSAGE_LENGTH = 500;

function truncateErrorMessage(message: string): string {
  const trimmed = message.trim();
  if (trimmed.length <= MAX_ERROR_MESSAGE_LENGTH) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_ERROR_MESSAGE_LENGTH - 3)}...`;
}

function mapExtractionErrorStatus(code: PdfExtractionError["code"]): number {
  switch (code) {
    case "TIMEOUT":
      return 504;
    case "EXTRACTION_FAILED":
      return 500;
    case "INVALID_PDF":
    case "PASSWORD_PROTECTED":
    case "TOO_MANY_PAGES":
    case "NO_TEXT":
    case "TEXT_TOO_LARGE":
      return 422;
  }
}

async function downloadPdfBytesWithTimeout(
  supabase: NonNullable<Awaited<ReturnType<typeof getAuthenticatedContext>>>["supabase"],
  filePath: string,
): Promise<Uint8Array> {
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const downloadPromise = (async () => {
    const { data, error } = await supabase.storage
      .from(DOCUMENTS_BUCKET)
      .download(filePath);

    if (error || !data) {
      throw new Error(
        error?.message || "Could not download the PDF from private storage.",
      );
    }

    const buffer = await data.arrayBuffer();
    return new Uint8Array(buffer);
  })();

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerId = setTimeout(() => {
      reject(
        new PdfExtractionError(
          "TIMEOUT",
          "Downloading the PDF for processing timed out. Please retry.",
        ),
      );
    }, PDF_DOWNLOAD_TIMEOUT_MS);
  });

  try {
    return await Promise.race([downloadPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    void downloadPromise.catch(() => {});
  }
}

async function markProcessingFailed(
  supabase: NonNullable<Awaited<ReturnType<typeof getAuthenticatedContext>>>["supabase"],
  userId: string,
  documentId: string,
  attemptId: string,
  errorMessage: string,
): Promise<void> {
  await supabase
    .from("documents")
    .update({
      status: "failed",
      error_message: truncateErrorMessage(errorMessage),
      processing_attempt_id: null,
    })
    .eq("id", documentId)
    .eq("user_id", userId)
    .eq("source_type", "pdf")
    .eq("status", "processing")
    .eq("processing_attempt_id", attemptId);
}

export async function processUserDocument(
  documentId: string,
): Promise<ServiceResult<ProcessDocumentResult>> {
  if (!isValidUuid(documentId)) {
    return {
      ok: false,
      status: 400,
      error: "Invalid document identifier.",
    };
  }

  const context = await getAuthenticatedContext();
  if (!context) {
    return {
      ok: false,
      status: 401,
      error: "You must be signed in to process documents.",
    };
  }

  const { supabase, user } = context;

  const { data: existingDoc, error: fetchError } = await supabase
    .from("documents")
    .select(DOCUMENT_SELECT_COLUMNS)
    .eq("id", documentId)
    .eq("user_id", user.id)
    .eq("source_type", "pdf")
    .maybeSingle();

  if (fetchError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load document metadata.",
    };
  }

  if (!existingDoc) {
    return {
      ok: false,
      status: 404,
      error: "Document not found.",
    };
  }

  if (existingDoc.status === "uploading") {
    return {
      ok: false,
      status: 409,
      error: "Document upload is still in progress.",
    };
  }

  if (existingDoc.embedding_status === "processing") {
    return {
      ok: false,
      status: 409,
      error: "Cannot extract PDF pages while document embeddings are being generated.",
    };
  }

  const attemptId = crypto.randomUUID();
  let claimedDoc: typeof existingDoc | null = null;

  if (existingDoc.status === "ready" || existingDoc.status === "failed") {
    const { data, error } = await supabase
      .from("documents")
      .update({
        status: "processing",
        error_message: null,
        processing_attempt_id: attemptId,
      })
      .eq("id", documentId)
      .eq("user_id", user.id)
      .eq("source_type", "pdf")
      .eq("status", existingDoc.status)
      .neq("embedding_status", "processing")
      .is("processing_attempt_id", null)
      .select(DOCUMENT_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        status: 500,
        error: "Failed to start document processing.",
      };
    }

    claimedDoc = data;
  } else if (existingDoc.status === "processing") {
    const updatedAtMs = Date.parse(existingDoc.updated_at);
    const isStale =
      Number.isFinite(updatedAtMs) &&
      Date.now() - updatedAtMs > STALE_PROCESSING_TIMEOUT_MS;

    if (!isStale) {
      return {
        ok: false,
        status: 409,
        error: "Document is already being processed.",
      };
    }

    const staleCutoffIso = new Date(
      Date.now() - STALE_PROCESSING_TIMEOUT_MS,
    ).toISOString();

    const { data, error } = await supabase
      .from("documents")
      .update({
        status: "processing",
        error_message: null,
        processing_attempt_id: attemptId,
      })
      .eq("id", documentId)
      .eq("user_id", user.id)
      .eq("source_type", "pdf")
      .eq("status", "processing")
      .neq("embedding_status", "processing")
      .lt("updated_at", staleCutoffIso)
      .select(DOCUMENT_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        status: 500,
        error: "Failed to reclaim stale document processing job.",
      };
    }

    claimedDoc = data;
  } else {
    return {
      ok: false,
      status: 409,
      error: "Document cannot be processed in its current state.",
    };
  }

  if (!claimedDoc) {
    return {
      ok: false,
      status: 409,
      error: "Document is already being processed.",
    };
  }

  try {
    const pdfBytes = await downloadPdfBytesWithTimeout(
      supabase,
      claimedDoc.file_path,
    );

    if (pdfBytes.byteLength === 0 || pdfBytes.byteLength > MAX_PDF_SIZE_BYTES) {
      throw new PdfExtractionError(
        "INVALID_PDF",
        "The stored PDF is empty or exceeds the maximum supported file size.",
      );
    }

    const extraction = await extractPdfPages(pdfBytes);

    const { error: rpcError } = await supabase.rpc("replace_document_pages", {
      p_document_id: documentId,
      p_attempt_id: attemptId,
      p_page_count: extraction.pageCount,
      p_pages: extraction.pages.map((page) => ({
        page_number: page.pageNumber,
        content: page.content,
        char_count: page.charCount,
      })),
    });

    if (rpcError) {
      const rpcMessage = rpcError.message?.toLowerCase() ?? "";
      if (
        rpcMessage.includes("processing attempt") ||
        rpcMessage.includes("processing state") ||
        rpcMessage.includes("not active")
      ) {
        return {
          ok: false,
          status: 409,
          error:
            "Document processing attempt was superseded by a newer request.",
        };
      }

      throw new Error(rpcMessage || "Failed to save extracted document pages.");
    }

    const { data: updatedDoc, error: updatedFetchError } = await supabase
      .from("documents")
      .select(DOCUMENT_SELECT_COLUMNS)
      .eq("id", documentId)
      .eq("user_id", user.id)
      .eq("source_type", "pdf")
      .single();

    if (updatedFetchError || !updatedDoc) {
      return {
        ok: false,
        status: 500,
        error: "Extracted pages saved, but updated document metadata could not be reloaded.",
      };
    }

    return {
      ok: true,
      data: {
        document: mapDocumentRow(updatedDoc),
        pageCount: extraction.pageCount,
        totalCharCount: extraction.totalCharCount,
        totalBytes: extraction.totalBytes,
        warning: extraction.warning,
      },
    };
  } catch (error) {
    if (error instanceof PdfExtractionError) {
      await markProcessingFailed(
        supabase,
        user.id,
        documentId,
        attemptId,
        error.message,
      );
      return {
        ok: false,
        status: mapExtractionErrorStatus(error.code),
        error: error.message,
      };
    }

    const fallbackMessage =
      error instanceof Error && error.message.trim().length > 0
        ? error.message
        : "Unexpected error while extracting text from this PDF.";

    await markProcessingFailed(
      supabase,
      user.id,
      documentId,
      attemptId,
      fallbackMessage,
    );

    return {
      ok: false,
      status: 500,
      error: fallbackMessage,
    };
  }
}
