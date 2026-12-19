import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { NotesWorkspace } from "@/features/notes/components/notes-workspace";
import { NOTES_UI_PAGE_SIZE } from "@/lib/notes/ui";
import { validateNoteId } from "@/lib/notes/validation";
import { getAuthenticatedContext } from "@/services/documents/queries";
import { getUserNoteById, listUserNotes } from "@/services/notes/queries";
import type { NoteRecord } from "@/types/notes";

interface NotesPageProps {
  readonly searchParams: Promise<{ readonly note?: string | string[] }>;
}

export default async function NotesPage({ searchParams }: NotesPageProps) {
  const [resolvedParams, context] = await Promise.all([
    searchParams,
    getAuthenticatedContext(),
  ]);

  const rawParam = Array.isArray(resolvedParams.note)
    ? resolvedParams.note[0]
    : resolvedParams.note;
  const trimmedParam =
    typeof rawParam === "string" && rawParam.trim().length > 0
      ? rawParam.trim()
      : null;

  const listResult = await listUserNotes(
    { limit: NOTES_UI_PAGE_SIZE },
    { context },
  );

  let initialSelectedNote: NoteRecord | null = null;
  let initialRequestedNoteId: string | null = null;
  let initialError: string | null = listResult.ok ? null : listResult.error;

  if (trimmedParam !== null) {
    const idValidation = validateNoteId(trimmedParam);
    if (!idValidation.ok) {
      initialError = "Invalid note identifier.";
    } else {
      initialRequestedNoteId = idValidation.data;
      const detailResult = await getUserNoteById(idValidation.data, {
        context,
      });
      if (detailResult.ok) {
        initialSelectedNote = detailResult.data;
      } else {
        initialError = detailResult.error;
      }
    }
  } else if (listResult.ok && listResult.data.notes.length > 0) {
    const firstId = listResult.data.notes[0]?.id;
    if (firstId) {
      const detailResult = await getUserNoteById(firstId, { context });
      if (detailResult.ok) {
        initialSelectedNote = detailResult.data;
      }
    }
  }

  return (
    <div className="space-y-6">
      <DashboardHeader
        title="Notes"
        description="Write, tag, pin, and organize personal Markdown notes with live preview and debounced autosave."
      />

      <NotesWorkspace
        initialNotes={listResult.ok ? listResult.data.notes : []}
        initialLimit={listResult.ok ? listResult.data.limit : NOTES_UI_PAGE_SIZE}
        initialHasMore={listResult.ok ? listResult.data.hasMore : false}
        initialSelectedNote={initialSelectedNote}
        initialRequestedNoteId={initialRequestedNoteId}
        initialError={initialError}
      />
    </div>
  );
}
