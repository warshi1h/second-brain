import { NextResponse, type NextRequest } from "next/server";
import { processUserDocument } from "@/services/documents/extraction";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const result = await processUserDocument(id);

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
      extraction: {
        pageCount: result.data.pageCount,
        totalCharCount: result.data.totalCharCount,
        totalBytes: result.data.totalBytes,
        warning: result.data.warning,
      },
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
