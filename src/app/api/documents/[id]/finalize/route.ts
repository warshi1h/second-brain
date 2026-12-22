import { NextResponse, type NextRequest } from "next/server";
import { finalizeDocumentUpload } from "@/services/documents/lifecycle";

export const dynamic = "force-dynamic";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const result = await finalizeDocumentUpload(id);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { document: result.data },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
