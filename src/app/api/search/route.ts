import { NextResponse, type NextRequest } from "next/server";
import { parseJsonObjectWithinLimit } from "@/lib/http/request-body";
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
const SEARCH_MAX_REQUEST_BODY_BYTES = 16_384;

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

  const parsed = await parseJsonObjectWithinLimit(request, {
    maxBytes: SEARCH_MAX_REQUEST_BODY_BYTES,
  });
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error, code: "INVALID_REQUEST" },
      { status: parsed.status, headers: NO_STORE_HEADERS },
    );
  }

  const body = parsed.data as SearchRequestBody;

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
