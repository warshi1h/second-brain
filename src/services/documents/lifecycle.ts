import {
  DOCUMENTS_BUCKET,
  MAX_PDF_SIZE_BYTES,
  SIGNED_DOWNLOAD_TTL_SECONDS,
} from "@/lib/documents/constants";
import {
  buildDocumentStoragePath,
  hasPdfMagicBytes,
  isValidUuid,
  validatePdfMetadata,
} from "@/lib/documents/validation";
import {
  DOCUMENT_SELECT_COLUMNS,
  getAuthenticatedContext,
  mapDocumentRow,
} from "@/services/documents/queries";
import type { DocumentRecord, PreparedUpload } from "@/types/documents";

type ServiceResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly status: number; readonly error: string };

function isStorageNotFoundError(error: {
  message?: string;
  statusCode?: string;
}): boolean {
  const msg = error.message?.toLowerCase() ?? "";
  return (
    error.statusCode === "404" ||
    msg.includes("not found") ||
    msg.includes("no such object")
  );
}

function parseContentRangeTotalBytes(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  const match = /\/(\d+)$/.exec(headerValue.trim());
  if (!match || !match[1]) {
    return null;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function prepareDocumentUpload(input: {
  fileName: unknown;
  fileSize: unknown;
  mimeType: unknown;
  title?: unknown;
}): Promise<ServiceResult<PreparedUpload>> {
  const context = await getAuthenticatedContext();
  if (!context) {
    return { ok: false, status: 401, error: "Authentication required." };
  }

  const validated = validatePdfMetadata(input);
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }

  const documentId = crypto.randomUUID();
  const filePath = buildDocumentStoragePath(
    context.user.id,
    documentId,
    validated.data.safeFileName,
  );

  // Step 1: Insert authoritative metadata row in `uploading` state.
  const { error: insertError } = await context.supabase
    .from("documents")
    .insert({
      id: documentId,
      user_id: context.user.id,
      source_type: "pdf",
      title: validated.data.title,
      file_name: validated.data.safeFileName,
      file_path: filePath,
      mime_type: validated.data.mimeType,
      file_size: validated.data.fileSize,
      status: "uploading",
    });

  if (insertError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to create document metadata record.",
    };
  }

  // Step 2: Request short-lived signed upload URL authorized under user RLS.
  const { data: signedData, error: signError } = await context.supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUploadUrl(filePath);

  if (signError || !signedData) {
    // Compensating cleanup if DB insert succeeded but signed URL creation failed.
    const { error: cleanupDeleteError } = await context.supabase
      .from("documents")
      .delete()
      .eq("id", documentId)
      .eq("user_id", context.user.id)
      .eq("source_type", "pdf");

    if (cleanupDeleteError) {
      await context.supabase
        .from("documents")
        .update({
          status: "failed",
          error_message: "Failed to initialize upload URL.",
        })
        .eq("id", documentId)
        .eq("user_id", context.user.id)
        .eq("source_type", "pdf");
    }

    return {
      ok: false,
      status: 502,
      error: "Failed to generate storage upload URL.",
    };
  }

  return {
    ok: true,
    data: {
      documentId,
      filePath: signedData.path,
      signedUrl: signedData.signedUrl,
      token: signedData.token,
    },
  };
}

export async function finalizeDocumentUpload(
  documentId: string,
): Promise<ServiceResult<DocumentRecord>> {
  const context = await getAuthenticatedContext();
  if (!context) {
    return { ok: false, status: 401, error: "Authentication required." };
  }

  if (!isValidUuid(documentId)) {
    return { ok: false, status: 400, error: "Invalid document ID." };
  }

  const { data: existingRow, error: fetchError } = await context.supabase
    .from("documents")
    .select(DOCUMENT_SELECT_COLUMNS)
    .eq("id", documentId)
    .eq("user_id", context.user.id)
    .eq("source_type", "pdf")
    .maybeSingle();

  if (fetchError) {
    return { ok: false, status: 500, error: "Failed to load document." };
  }

  if (!existingRow) {
    return { ok: false, status: 404, error: "Document not found." };
  }

  const currentDoc = mapDocumentRow(existingRow);
  if (currentDoc.status === "ready") {
    return { ok: true, data: currentDoc };
  }

  if (currentDoc.status !== "uploading") {
    return {
      ok: false,
      status: 409,
      error: "Document cannot be finalized from its current state.",
    };
  }

  // Verify object existence and PDF magic bytes via a short-lived signed read URL.
  const { data: readSigned, error: readSignError } =
    await context.supabase.storage
      .from(DOCUMENTS_BUCKET)
      .createSignedUrl(currentDoc.filePath, 30);

  if (readSignError || !readSigned?.signedUrl) {
    await context.supabase
      .from("documents")
      .update({
        status: "failed",
        error_message: "Uploaded file was not found in storage.",
      })
      .eq("id", currentDoc.id)
      .eq("user_id", context.user.id)
      .eq("source_type", "pdf");

    return {
      ok: false,
      status: 400,
      error: "Uploaded file could not be verified in storage.",
    };
  }

  let headBytes: Uint8Array;
  let totalStoredBytes: number | null = null;

  try {
    const headResponse = await fetch(readSigned.signedUrl, {
      method: "GET",
      headers: { Range: "bytes=0-4" },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!headResponse.ok) {
      await context.supabase
        .from("documents")
        .update({
          status: "failed",
          error_message: "Uploaded file was missing or unreadable in storage.",
        })
        .eq("id", currentDoc.id)
        .eq("user_id", context.user.id)
        .eq("source_type", "pdf");

      return {
        ok: false,
        status: 400,
        error: "Uploaded file was not found in storage.",
      };
    }

    totalStoredBytes = parseContentRangeTotalBytes(
      headResponse.headers.get("content-range"),
    );
    const buffer = await headResponse.arrayBuffer();
    headBytes = new Uint8Array(buffer);
  } catch {
    return {
      ok: false,
      status: 502,
      error: "Timed out verifying uploaded file. You can retry finalization.",
    };
  }

  if (!hasPdfMagicBytes(headBytes)) {
    await context.supabase.storage
      .from(DOCUMENTS_BUCKET)
      .remove([currentDoc.filePath]);

    await context.supabase
      .from("documents")
      .update({
        status: "failed",
        error_message: "Uploaded content is not a valid PDF document.",
      })
      .eq("id", currentDoc.id)
      .eq("user_id", context.user.id)
      .eq("source_type", "pdf");

    return {
      ok: false,
      status: 422,
      error: "Invalid PDF signature (%PDF- header missing).",
    };
  }

  if (
    totalStoredBytes !== null &&
    (totalStoredBytes <= 0 || totalStoredBytes > MAX_PDF_SIZE_BYTES)
  ) {
    await context.supabase.storage
      .from(DOCUMENTS_BUCKET)
      .remove([currentDoc.filePath]);

    await context.supabase
      .from("documents")
      .update({
        status: "failed",
        error_message: "Uploaded file size exceeds the allowed limit.",
      })
      .eq("id", currentDoc.id)
      .eq("user_id", context.user.id)
      .eq("source_type", "pdf");

    return {
      ok: false,
      status: 400,
      error: "Uploaded file size is invalid or exceeds 25 MiB.",
    };
  }

  const { data: updatedRow, error: updateError } = await context.supabase
    .from("documents")
    .update({
      status: "ready",
      error_message: null,
      ...(totalStoredBytes !== null ? { file_size: totalStoredBytes } : {}),
    })
    .eq("id", currentDoc.id)
    .eq("user_id", context.user.id)
    .eq("source_type", "pdf")
    .select(DOCUMENT_SELECT_COLUMNS)
    .single();

  if (updateError || !updatedRow) {
    return {
      ok: false,
      status: 500,
      error: "Failed to finalize document metadata.",
    };
  }

  return { ok: true, data: mapDocumentRow(updatedRow) };
}

export async function abortOrFailDocumentUpload(
  documentId: string,
  options: { readonly reason?: string; readonly removeRecord?: boolean },
): Promise<ServiceResult<{ readonly id: string; readonly removed: boolean }>> {
  const context = await getAuthenticatedContext();
  if (!context) {
    return { ok: false, status: 401, error: "Authentication required." };
  }

  if (!isValidUuid(documentId)) {
    return { ok: false, status: 400, error: "Invalid document ID." };
  }

  const { data: existingRow, error: fetchError } = await context.supabase
    .from("documents")
    .select("id, file_path, status")
    .eq("id", documentId)
    .eq("user_id", context.user.id)
    .eq("source_type", "pdf")
    .maybeSingle();

  if (fetchError) {
    return { ok: false, status: 500, error: "Failed to load document." };
  }

  if (!existingRow) {
    return { ok: true, data: { id: documentId, removed: true } };
  }

  if (existingRow.status !== "uploading" && existingRow.status !== "failed") {
    return {
      ok: false,
      status: 409,
      error: "Only pending or failed uploads can be aborted.",
    };
  }

  const { error: storageError } = await context.supabase.storage
    .from(DOCUMENTS_BUCKET)
    .remove([existingRow.file_path]);

  if (storageError && !isStorageNotFoundError(storageError)) {
    return {
      ok: false,
      status: 502,
      error: "Failed to clean up partial storage object.",
    };
  }

  if (options.removeRecord) {
    const { error: deleteError } = await context.supabase
      .from("documents")
      .delete()
      .eq("id", existingRow.id)
      .eq("user_id", context.user.id)
      .eq("source_type", "pdf");

    if (deleteError) {
      return {
        ok: false,
        status: 500,
        error: "Failed to clean up aborted document record.",
      };
    }

    return { ok: true, data: { id: existingRow.id, removed: true } };
  }

  const { error: updateError } = await context.supabase
    .from("documents")
    .update({
      status: "failed",
      error_message:
        options.reason?.trim().slice(0, 240) || "Upload failed or was interrupted.",
    })
    .eq("id", existingRow.id)
    .eq("user_id", context.user.id)
    .eq("source_type", "pdf");

  if (updateError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to record upload failure status.",
    };
  }

  return { ok: true, data: { id: existingRow.id, removed: false } };
}

export async function deleteUserDocument(
  documentId: string,
): Promise<ServiceResult<{ readonly id: string }>> {
  const context = await getAuthenticatedContext();
  if (!context) {
    return { ok: false, status: 401, error: "Authentication required." };
  }

  if (!isValidUuid(documentId)) {
    return { ok: false, status: 400, error: "Invalid document ID." };
  }

  const { data: existingRow, error: fetchError } = await context.supabase
    .from("documents")
    .select("id, file_path")
    .eq("id", documentId)
    .eq("user_id", context.user.id)
    .eq("source_type", "pdf")
    .maybeSingle();

  if (fetchError) {
    return { ok: false, status: 500, error: "Failed to load document." };
  }

  if (!existingRow) {
    return { ok: false, status: 404, error: "Document not found." };
  }

  // Delete Storage object first; proceed cleanly if object is already absent
  // (for example, when retrying after a partial failure or failed upload).
  const { error: storageError } = await context.supabase.storage
    .from(DOCUMENTS_BUCKET)
    .remove([existingRow.file_path]);

  if (storageError && !isStorageNotFoundError(storageError)) {
    return {
      ok: false,
      status: 502,
      error: "Failed to remove stored file. Please retry deletion.",
    };
  }

  const { error: deleteError } = await context.supabase
    .from("documents")
    .delete()
    .eq("id", existingRow.id)
    .eq("user_id", context.user.id)
    .eq("source_type", "pdf");

  if (deleteError) {
    return {
      ok: false,
      status: 500,
      error:
        "Stored file was removed, but database record deletion failed. Please retry.",
    };
  }

  return { ok: true, data: { id: existingRow.id } };
}

export async function createDocumentSignedDownloadUrl(
  documentId: string,
  options: { readonly download?: boolean } = {},
): Promise<ServiceResult<{ readonly url: string }>> {
  const context = await getAuthenticatedContext();
  if (!context) {
    return { ok: false, status: 401, error: "Authentication required." };
  }

  if (!isValidUuid(documentId)) {
    return { ok: false, status: 400, error: "Invalid document ID." };
  }

  const { data: existingRow, error: fetchError } = await context.supabase
    .from("documents")
    .select("id, file_name, file_path, status")
    .eq("id", documentId)
    .eq("user_id", context.user.id)
    .eq("source_type", "pdf")
    .maybeSingle();

  if (fetchError) {
    return { ok: false, status: 500, error: "Failed to load document." };
  }

  if (!existingRow) {
    return { ok: false, status: 404, error: "Document not found." };
  }

  if (existingRow.status !== "ready") {
    return {
      ok: false,
      status: 409,
      error: "This document is not available to view or download.",
    };
  }

  const { data, error } = await context.supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUrl(existingRow.file_path, SIGNED_DOWNLOAD_TTL_SECONDS, {
      download: options.download ? existingRow.file_name : undefined,
    });

  if (error || !data?.signedUrl) {
    return {
      ok: false,
      status: 502,
      error: "Failed to generate temporary access URL.",
    };
  }

  return { ok: true, data: { url: data.signedUrl } };
}
