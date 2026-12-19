import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedContext } from "@/services/documents/queries";
import { searchUserDocuments } from "@/services/search/semantic-search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

interface SearchRequestBody {
  readonly query?: unknown;
  readonly matchThreshold?: unknown;
  readonly matchCount?: unknown;
  readonly sourceTypes?: unknown;
}

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(request: NextRequest) {
  const context = await getAuthenticatedContext();
  if (!context) {
    return NextResponse.json(
      {
        error: "You must be signed in to search your documents.",
        code: "UNAUTHORIZED",
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  let body: SearchRequestBody;
  const rawBody = await request.text();

  if (rawBody.trim().length === 0) {
    return NextResponse.json(
      { error: "Request body is required.", code: "INVALID_REQUEST" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "Invalid request payload.", code: "INVALID_REQUEST" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    body = parsed as SearchRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Malformed JSON request body.", code: "INVALID_REQUEST" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const result = await searchUserDocuments(
    {
      query: body.query,
      matchThreshold: body.matchThreshold,
      matchCount: body.matchCount,
      sourceTypes: body.sourceTypes,
    },
    { context },
  );

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: result.status, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(result.data, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
