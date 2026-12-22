import { NextResponse, type NextRequest } from "next/server";
import { createDocumentSignedDownloadUrl } from "@/services/documents/lifecycle";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const downloadParam = request.nextUrl.searchParams.get("download");
  const download = downloadParam === "1" || downloadParam === "true";

  const result = await createDocumentSignedDownloadUrl(id, { download });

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
