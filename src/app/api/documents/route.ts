import { NextResponse } from "next/server";
import {
  getAuthenticatedContext,
  listUserDocuments,
} from "@/services/documents/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  const context = await getAuthenticatedContext();
  if (!context) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const documents = await listUserDocuments();
  return NextResponse.json(
    { documents },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
