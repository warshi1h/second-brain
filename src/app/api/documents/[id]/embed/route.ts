import { NextResponse, type NextRequest } from "next/server";
import { embedUserDocument } from "@/services/documents/embedding";
import { getAuthenticatedContext } from "@/services/documents/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface EmbedRequestBody {
  readonly attemptId?: unknown;
  readonly force?: unknown;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const authContext = await getAuthenticatedContext();
  if (!authContext) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { id } = await context.params;

  let body: EmbedRequestBody = {};
  const rawBody = await request.text();
  if (rawBody.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawBody) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return NextResponse.json(
          { error: "Invalid request payload." },
          {
            status: 400,
            headers: { "Cache-Control": "no-store" },
          },
        );
      }
      body = parsed as EmbedRequestBody;
    } catch {
      return NextResponse.json(
        { error: "Malformed JSON request body." },
        {
          status: 400,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }
  }

  const attemptId =
    typeof body.attemptId === "string" ? body.attemptId : undefined;
  const force = body.force === true;

  const result = await embedUserDocument(id, { attemptId, force });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      {
        status: result.status,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  return NextResponse.json(
    {
      document: result.data.document,
      embedding: {
        done: result.data.done,
        attemptId: result.data.attemptId,
        processedChunks: result.data.processedChunks,
        totalChunks: result.data.totalChunks,
        model: result.data.model,
        dimensions: result.data.dimensions,
      },
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
