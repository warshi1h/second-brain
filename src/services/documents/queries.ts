import { createClient } from "@/lib/supabase/server";
import type { DocumentRecord, DocumentStatus } from "@/types/documents";

interface DocumentRow {
  id: string;
  title: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  file_size: number;
  page_count: number | null;
  status: string;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

const DOCUMENT_SELECT_COLUMNS =
  "id, title, file_name, file_path, mime_type, file_size, page_count, status, error_message, created_at, updated_at";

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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getAuthenticatedContext() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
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
      .eq("user_id", context.user.id),
    context.supabase
      .from("documents")
      .select(DOCUMENT_SELECT_COLUMNS)
      .eq("user_id", context.user.id)
      .order("created_at", { ascending: false })
      .limit(5),
  ]);

  return {
    documentCount: count ?? 0,
    recentDocuments: data ? (data as DocumentRow[]).map(mapDocumentRow) : [],
  };
}
