import { type NextRequest } from "next/server";
import {
  notesServiceResultToResponse,
  notesUnauthorizedResponse,
  parseNotesJsonObjectBody,
} from "@/lib/notes/http";
import { getAuthenticatedContext } from "@/services/documents/queries";
import {
  deleteUserNote,
  getUserNoteById,
  updateUserNote,
} from "@/services/notes/queries";

export const dynamic = "force-dynamic";

const UPDATE_NOTE_BODY_KEYS = [
  "title",
  "content",
  "tags",
  "isPinned",
  "expectedContentVersion",
] as const;

export async function GET(
  _request: NextRequest,
  routeContext: { params: Promise<{ id: string }> },
) {
  const context = await getAuthenticatedContext();
  if (!context) {
    return notesUnauthorizedResponse(
      "You must be signed in to view this note.",
    );
  }

  const { id } = await routeContext.params;
  const result = await getUserNoteById(id, { context });

  if (!result.ok) {
    return notesServiceResultToResponse(result);
  }

  return notesServiceResultToResponse(
    { ok: true, data: { note: result.data } },
    200,
  );
}

export async function PATCH(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> },
) {
  const context = await getAuthenticatedContext();
  if (!context) {
    return notesUnauthorizedResponse("You must be signed in to update notes.");
  }

  const { id } = await routeContext.params;
  const bodyResult = await parseNotesJsonObjectBody(request, {
    allowedKeys: UPDATE_NOTE_BODY_KEYS,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const result = await updateUserNote(
    id,
    {
      title: bodyResult.data.title,
      content: bodyResult.data.content,
      tags: bodyResult.data.tags,
      isPinned: bodyResult.data.isPinned,
      expectedContentVersion: bodyResult.data.expectedContentVersion,
    },
    { context },
  );

  if (!result.ok) {
    return notesServiceResultToResponse(result);
  }

  return notesServiceResultToResponse(
    { ok: true, data: { note: result.data } },
    200,
  );
}

export async function DELETE(
  _request: NextRequest,
  routeContext: { params: Promise<{ id: string }> },
) {
  const context = await getAuthenticatedContext();
  if (!context) {
    return notesUnauthorizedResponse("You must be signed in to delete notes.");
  }

  const { id } = await routeContext.params;
  const result = await deleteUserNote(id, { context });

  return notesServiceResultToResponse(result, 200);
}
