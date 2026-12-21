import { NextResponse, type NextRequest } from "next/server";
import { abortOrFailDocumentUpload } from "@/services/documents/lifecycle";
import { getAuthenticatedContext } from "@/services/documents/queries";

export const dynamic = "force-dynamic";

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

  let reason: string | undefined;
  let removeRecord = false;

  try {
    const parsed: unknown = await request.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      if (typeof record.reason === "string") {
        reason = record.reason;
      }
      if (typeof record.removeRecord === "boolean") {
        removeRecord = record.removeRecord;
      }
    }
  } catch {
    // Optional JSON body; fall back to defaults.
  }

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
