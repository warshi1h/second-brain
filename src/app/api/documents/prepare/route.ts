import { NextResponse, type NextRequest } from "next/server";
import { prepareDocumentUpload } from "@/services/documents/lifecycle";
import { getAuthenticatedContext } from "@/services/documents/queries";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const authContext = await getAuthenticatedContext();
  if (!authContext) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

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
