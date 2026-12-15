import { type NextRequest } from "next/server";
import {
  notesJsonError,
  notesServiceResultToResponse,
  notesUnauthorizedResponse,
  parseNotesJsonObjectBody,
} from "@/lib/notes/http";
import { parseNotesListSearchParams } from "@/lib/notes/validation";
import { getAuthenticatedContext } from "@/services/documents/queries";
import { createUserNote, listUserNotes } from "@/services/notes/queries";

export const dynamic = "force-dynamic";

const CREATE_NOTE_BODY_KEYS = ["title", "content", "tags", "isPinned"] as const;

export async function GET(request: NextRequest) {
  const context = await getAuthenticatedContext();
  if (!context) {
    return notesUnauthorizedResponse(
      "You must be signed in to view your notes.",
    );
  }

  const parsedQuery = parseNotesListSearchParams(request.nextUrl.searchParams);
  if (!parsedQuery.ok) {
    return notesJsonError(400, "INVALID_REQUEST", parsedQuery.error);
  }

  const result = await listUserNotes(parsedQuery.data, { context });

  return notesServiceResultToResponse(result, 200);
}

export async function POST(request: NextRequest) {
  const context = await getAuthenticatedContext();
  if (!context) {
    return notesUnauthorizedResponse("You must be signed in to create notes.");
  }

  const bodyResult = await parseNotesJsonObjectBody(request, {
    allowEmpty: true,
    allowedKeys: CREATE_NOTE_BODY_KEYS,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const result = await createUserNote(
    {
      title: bodyResult.data.title,
      content: bodyResult.data.content,
      tags: bodyResult.data.tags,
      isPinned: bodyResult.data.isPinned,
    },
    { context },
  );

  if (!result.ok) {
    return notesServiceResultToResponse(result);
  }

  return notesServiceResultToResponse(
    { ok: true, data: { note: result.data } },
    201,
  );
}
