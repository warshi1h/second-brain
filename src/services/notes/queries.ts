import {
  buildCreateNoteRpcArgs,
  buildDeleteNoteRpcArgs,
  buildUpdateNoteRpcArgs,
  classifyNoteDbError,
  mapNoteJoinedRowToRecord,
  mapNoteJoinedRowToSummary,
  mapNoteRpcRowToRecord,
  parseNoteJoinedRow,
  parseNoteRpcRow,
} from "../../lib/notes/rpc";
import {
  buildNotesSearchOrFilter,
  validateCreateNoteInput,
  validateListNotesInput,
  validateNoteId,
  validateUpdateNoteInput,
} from "../../lib/notes/validation";
import type {
  CreateNoteInput,
  ListNotesInput,
  NoteErrorCode,
  NoteJoinedRow,
  NoteRecord,
  NoteSummary,
  UpdateNoteInput,
} from "../../types/notes";
import type { getAuthenticatedContext } from "../documents/queries";

export type AuthenticatedNoteContext = NonNullable<
  Awaited<ReturnType<typeof getAuthenticatedContext>>
>;

export type NoteServiceResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: NoteErrorCode;
      readonly error: string;
    };

export interface NoteListResult {
  readonly notes: readonly NoteSummary[];
  readonly limit: number;
  readonly hasMore: boolean;
}

export const NOTE_JOINED_SELECT_COLUMNS =
  "id, user_id, document_id, title, content, tags, is_pinned, content_version, content_hash, created_at, updated_at, documents!notes_document_user_fkey!inner(source_type, embedding_status, embedding_error, chunk_count, embedded_at)";

async function resolveNoteContext(
  providedContext?: AuthenticatedNoteContext | null,
): Promise<AuthenticatedNoteContext | null> {
  if (providedContext !== undefined) {
    return providedContext;
  }

  const { getAuthenticatedContext } = await import("../documents/queries");
  return getAuthenticatedContext();
}

async function runNoteService<T>(
  fallbackError: string,
  operation: () => Promise<NoteServiceResult<T>>,
): Promise<NoteServiceResult<T>> {
  try {
    return await operation();
  } catch {
    return {
      ok: false,
      status: 500,
      code: "NOTE_FAILED",
      error: fallbackError,
    };
  }
}

export async function getUserNoteCount(options?: {
  readonly context?: AuthenticatedNoteContext | null;
}): Promise<NoteServiceResult<number>> {
  return runNoteService("Failed to count notes.", async () => {
    const context = await resolveNoteContext(options?.context);
    if (!context) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "You must be signed in to count your notes.",
      };
    }

    const { count, error } = await context.supabase
      .from("notes")
      .select("id, documents!notes_document_user_fkey!inner(source_type)", {
        count: "exact",
        head: true,
      })
      .eq("user_id", context.user.id)
      .eq("documents.source_type", "note");

    if (error) {
      const failure = classifyNoteDbError(error, "crud");
      return { ok: false, ...failure };
    }

    if (
      typeof count !== "number" ||
      !Number.isSafeInteger(count) ||
      count < 0
    ) {
      return {
        ok: false,
        status: 500,
        code: "NOTE_FAILED",
        error: "Unexpected response while counting notes.",
      };
    }

    return {
      ok: true,
      data: count,
    };
  });
}

export async function listUserNotes(
  input: ListNotesInput = {},
  options?: {
    readonly context?: AuthenticatedNoteContext | null;
  },
): Promise<NoteServiceResult<NoteListResult>> {
  return runNoteService("Failed to load notes.", async () => {
    const context = await resolveNoteContext(options?.context);
    if (!context) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "You must be signed in to view your notes.",
      };
    }

    const validated = validateListNotesInput(input);
    if (!validated.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_REQUEST",
        error: validated.error,
      };
    }

    const { query: searchText, tag, pinned, limit } = validated.data;

    let query = context.supabase
      .from("notes")
      .select(NOTE_JOINED_SELECT_COLUMNS)
      .eq("user_id", context.user.id)
      .eq("documents.source_type", "note");

    if (tag !== null) {
      query = query.contains("tags", [tag]);
    }

    if (pinned !== null) {
      query = query.eq("is_pinned", pinned);
    }

    if (searchText !== null) {
      query = query.or(buildNotesSearchOrFilter(searchText));
    }

    const { data, error } = await query
      .order("is_pinned", { ascending: false })
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1);

    if (error) {
      const failure = classifyNoteDbError(error, "crud");
      return { ok: false, ...failure };
    }

    if (data !== null && !Array.isArray(data)) {
      return {
        ok: false,
        status: 500,
        code: "NOTE_FAILED",
        error: "Unexpected response while loading notes.",
      };
    }

    const rawRows: unknown[] = data ?? [];
    const parsedRows: NoteJoinedRow[] = [];
    for (const rawRow of rawRows) {
      const parsed = parseNoteJoinedRow(rawRow);
      if (!parsed) {
        return {
          ok: false,
          status: 500,
          code: "NOTE_FAILED",
          error: "Unexpected response while loading notes.",
        };
      }
      parsedRows.push(parsed);
    }

    const hasMore = parsedRows.length > limit;
    const notes = parsedRows.slice(0, limit).map(mapNoteJoinedRowToSummary);

    return {
      ok: true,
      data: {
        notes,
        limit,
        hasMore,
      },
    };
  });
}

export async function getUserNoteById(
  noteId: string,
  options?: {
    readonly context?: AuthenticatedNoteContext | null;
  },
): Promise<NoteServiceResult<NoteRecord>> {
  return runNoteService("Failed to load this note.", async () => {
    const context = await resolveNoteContext(options?.context);
    if (!context) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "You must be signed in to view this note.",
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

    const normalizedId = idResult.data;

    const { data, error } = await context.supabase
      .from("notes")
      .select(NOTE_JOINED_SELECT_COLUMNS)
      .eq("id", normalizedId)
      .eq("user_id", context.user.id)
      .eq("documents.source_type", "note")
      .maybeSingle();

    if (error) {
      const failure = classifyNoteDbError(error, "crud");
      return { ok: false, ...failure };
    }

    if (!data) {
      return {
        ok: false,
        status: 404,
        code: "NOT_FOUND",
        error: "Note not found.",
      };
    }

    const parsedRow = parseNoteJoinedRow(data);
    if (!parsedRow) {
      return {
        ok: false,
        status: 500,
        code: "NOTE_FAILED",
        error: "Unexpected response while loading this note.",
      };
    }

    return {
      ok: true,
      data: mapNoteJoinedRowToRecord(parsedRow),
    };
  });
}

export async function createUserNote(
  input: CreateNoteInput = {},
  options?: {
    readonly context?: AuthenticatedNoteContext | null;
  },
): Promise<NoteServiceResult<NoteRecord>> {
  return runNoteService("Failed to create note.", async () => {
    const context = await resolveNoteContext(options?.context);
    if (!context) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "You must be signed in to create notes.",
      };
    }

    const validated = validateCreateNoteInput(input);
    if (!validated.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_REQUEST",
        error: validated.error,
      };
    }

    const { data, error } = await context.supabase.rpc(
      "create_note",
      buildCreateNoteRpcArgs(validated.data),
    );

    if (error) {
      const failure = classifyNoteDbError(error, "crud");
      return { ok: false, ...failure };
    }

    const row = parseNoteRpcRow(data);
    if (!row) {
      return {
        ok: false,
        status: 500,
        code: "NOTE_FAILED",
        error: "Unexpected response while creating note.",
      };
    }

    return {
      ok: true,
      data: mapNoteRpcRowToRecord(row),
    };
  });
}

export async function updateUserNote(
  noteId: string,
  input: UpdateNoteInput,
  options?: {
    readonly context?: AuthenticatedNoteContext | null;
  },
): Promise<NoteServiceResult<NoteRecord>> {
  return runNoteService("Failed to update note.", async () => {
    const context = await resolveNoteContext(options?.context);
    if (!context) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "You must be signed in to update notes.",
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

    const validated = validateUpdateNoteInput(input);
    if (!validated.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_REQUEST",
        error: validated.error,
      };
    }

    const normalizedId = idResult.data;

    const { data, error } = await context.supabase.rpc(
      "update_note",
      buildUpdateNoteRpcArgs(normalizedId, validated.data),
    );

    if (error) {
      const failure = classifyNoteDbError(error, "crud");
      return { ok: false, ...failure };
    }

    const row = parseNoteRpcRow(data);
    if (!row) {
      return {
        ok: false,
        status: 500,
        code: "NOTE_FAILED",
        error: "Unexpected response while updating note.",
      };
    }

    return {
      ok: true,
      data: mapNoteRpcRowToRecord(row),
    };
  });
}

export async function deleteUserNote(
  noteId: string,
  options?: {
    readonly context?: AuthenticatedNoteContext | null;
  },
): Promise<NoteServiceResult<{ readonly deletedId: string }>> {
  return runNoteService("Failed to delete note.", async () => {
    const context = await resolveNoteContext(options?.context);
    if (!context) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "You must be signed in to delete notes.",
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

    const normalizedId = idResult.data;

    const { error } = await context.supabase.rpc(
      "delete_note",
      buildDeleteNoteRpcArgs(normalizedId),
    );

    if (error) {
      const failure = classifyNoteDbError(error, "delete");
      return { ok: false, ...failure };
    }

    return {
      ok: true,
      data: { deletedId: normalizedId },
    };
  });
}
