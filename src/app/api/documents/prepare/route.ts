import { NextResponse, type NextRequest } from "next/server";
import { parseJsonObjectWithinLimit } from "@/lib/http/request-body";
import { prepareDocumentUpload } from "@/services/documents/lifecycle";
import { getAuthenticatedContext } from "@/services/documents/queries";

export const dynamic = "force-dynamic";

const DOCUMENT_CONTROL_BODY_LIMIT_BYTES = 16_384;

export async function POST(request: NextRequest) {
  const authContext = await getAuthenticatedContext();
  if (!authContext) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = await parseJsonObjectWithinLimit(request, {
    maxBytes: DOCUMENT_CONTROL_BODY_LIMIT_BYTES,
  });
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const body = parsed.data;

  const result = await prepareDocumentUpload({
    fileName: body.fileName,
    fileSize: body.fileSize,
    mimeType: body.mimeType,
    title: body.title,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(result.data, {
    status: 201,
    headers: { "Cache-Control": "no-store" },
  });
}
