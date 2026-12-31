import { cookies } from "next/headers";
import {
  hasRecoverySessionCookie,
  isRecoverySessionPending,
} from "@/lib/auth/recovery";
import { createClient } from "@/lib/supabase/server";
import type {
  DocumentRecord,
  DocumentStatus,
  EmbeddingStatus,
} from "@/types/documents";

export interface DocumentRow {
  id: string;
  title: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  file_size: number;
  page_count: number | null;
  status: string;
  error_message: string | null;
  chunk_count: number | null;
  embedding_status: string;
  embedding_error: string | null;
  embedding_total_chunks: number | null;
  embedded_at: string | null;
  created_at: string;
  updated_at: string;
}

export const DOCUMENT_SELECT_COLUMNS =
  "id, title, file_name, file_path, mime_type, file_size, page_count, status, error_message, chunk_count, embedding_status, embedding_error, embedding_total_chunks, embedded_at, created_at, updated_at";

function normalizeStatus(status: string): DocumentStatus {
  if (
    status === "uploading" ||
    status === "processing" ||
    status === "ready" ||
    status === "failed"
  ) {
    return status;
  }
  return "failed";
}

function normalizeEmbeddingStatus(status: string): EmbeddingStatus {
  if (
    status === "pending" ||
    status === "processing" ||
    status === "ready" ||
    status === "failed"
  ) {
    return status;
  }
  return "pending";
}

export function mapDocumentRow(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    filePath: row.file_path,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    pageCount: row.page_count,
    status: normalizeStatus(row.status),
    errorMessage: row.error_message,
    chunkCount: row.chunk_count,
    embeddingStatus: normalizeEmbeddingStatus(row.embedding_status),
    embeddingError: row.embedding_error,
    embeddingTotalChunks: row.embedding_total_chunks,
    embeddedAt: row.embedded_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getAuthenticatedContext() {
  let requestCookies: readonly { readonly name: string; readonly value: string }[] =
    [];
  try {
    const cookieStore = await cookies();
    requestCookies = cookieStore.getAll();
    if (hasRecoverySessionCookie(requestCookies)) {
      return null;
    }
  } catch {
    // Ignore when called outside a cookie-backed request context.
  }

  const supabase = await createClient();
  const claimsPromise =
    typeof supabase.auth.getClaims === "function"
      ? supabase.auth
          .getClaims()
          .catch(() => ({ data: null, error: null }))
      : Promise.resolve({ data: null, error: null });

  const [claimsResult, { data: { user }, error }] = await Promise.all([
    claimsPromise,
    supabase.auth.getUser(),
  ]);

  if (error || !user) {
    return null;
  }

  if (
    isRecoverySessionPending(
      requestCookies,
      !claimsResult.error ? claimsResult.data?.claims : null,
    )
  ) {
    return null;
  }

  return { supabase, user };
}

export async function listUserDocuments(limit?: number): Promise<DocumentRecord[]> {
  const context = await getAuthenticatedContext();
  if (!context) {
    return [];
  }

  let query = context.supabase
    .from("documents")
    .select(DOCUMENT_SELECT_COLUMNS)
    .eq("user_id", context.user.id)
    .eq("source_type", "pdf")
    .order("created_at", { ascending: false });

  if (typeof limit === "number" && limit > 0) {
    query = query.limit(limit);
  }

  const { data, error } = await query;
  if (error || !data) {
    return [];
  }

  return (data as DocumentRow[]).map(mapDocumentRow);
}

export async function getUserDashboardDocumentSummary(): Promise<{
  readonly documentCount: number;
  readonly recentDocuments: readonly DocumentRecord[];
}> {
  const context = await getAuthenticatedContext();
  if (!context) {
    return { documentCount: 0, recentDocuments: [] };
  }

  const [{ count }, { data }] = await Promise.all([
    context.supabase
      .from("documents")
      .select("id", { count: "exact", head: true })
      .eq("user_id", context.user.id)
      .eq("source_type", "pdf"),
    context.supabase
      .from("documents")
      .select(DOCUMENT_SELECT_COLUMNS)
      .eq("user_id", context.user.id)
      .eq("source_type", "pdf")
      .order("created_at", { ascending: false })
      .limit(5),
  ]);

  return {
    documentCount: count ?? 0,
    recentDocuments: data ? (data as DocumentRow[]).map(mapDocumentRow) : [],
  };
}

export async function getUserIndexedDocumentCount(options?: {
  readonly context?: Awaited<ReturnType<typeof getAuthenticatedContext>>;
}): Promise<number> {
  const context =
    options?.context === undefined
      ? await getAuthenticatedContext()
      : options.context;
  if (!context) {
    return 0;
  }

  const { count, error } = await context.supabase
    .from("documents")
    .select("id", { count: "exact", head: true })
    .eq("user_id", context.user.id)
    .eq("status", "ready")
    .eq("embedding_status", "ready");

  if (error) {
    return 0;
  }

  return count ?? 0;
}
