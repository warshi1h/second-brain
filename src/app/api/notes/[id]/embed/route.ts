import { type NextRequest } from "next/server";
import {
  notesServiceResultToResponse,
  notesUnauthorizedResponse,
  parseNotesJsonObjectBody,
} from "@/lib/notes/http";
import { getAuthenticatedContext } from "@/services/documents/queries";
import { embedUserNote } from "@/services/notes/embedding";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const EMBED_NOTE_BODY_KEYS = ["expectedContentVersion", "force"] as const;

export async function POST(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> },
) {
  const context = await getAuthenticatedContext();
  if (!context) {
    return notesUnauthorizedResponse("You must be signed in to index notes.");
  }

  const { id } = await routeContext.params;
  const bodyResult = await parseNotesJsonObjectBody(request, {
    allowEmpty: true,
    allowedKeys: EMBED_NOTE_BODY_KEYS,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const result = await embedUserNote(
    id,
    {
      expectedContentVersion: bodyResult.data.expectedContentVersion,
      force: bodyResult.data.force,
    },
    { context },
  );

  if (!result.ok) {
    return notesServiceResultToResponse(result);
  }

  return notesServiceResultToResponse(
    {
      ok: true,
      data: {
        note: result.data.note,
        embedding: {
          done: result.data.done,
          attemptId: result.data.attemptId,
          processedChunks: result.data.processedChunks,
          totalChunks: result.data.totalChunks,
          model: result.data.model,
          dimensions: result.data.dimensions,
        },
      },
    },
    200,
  );
}
