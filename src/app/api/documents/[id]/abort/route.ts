import { NextResponse, type NextRequest } from "next/server";
import { parseJsonObjectWithinLimit } from "@/lib/http/request-body";
import { abortOrFailDocumentUpload } from "@/services/documents/lifecycle";
import { getAuthenticatedContext } from "@/services/documents/queries";

export const dynamic = "force-dynamic";

const DOCUMENT_CONTROL_BODY_LIMIT_BYTES = 16_384;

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

  const parsedBody = await parseJsonObjectWithinLimit(request, {
    maxBytes: DOCUMENT_CONTROL_BODY_LIMIT_BYTES,
    allowEmpty: true,
  });
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const body = parsedBody.data;
  const reason = typeof body.reason === "string" ? body.reason : undefined;
  const removeRecord = body.removeRecord === true;

  const result = await abortOrFailDocumentUpload(id, {
    reason,
    removeRecord,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(result.data, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
