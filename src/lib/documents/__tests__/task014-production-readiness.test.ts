import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { buildMultiPagePdfBytes } from "../../../../e2e/helpers/pdf-fixture";
import { chunkDocumentPages } from "../chunk";
import { PDF_MIME_TYPE } from "../constants";

const USER_A_ID = "11111111-1111-4111-8111-111111111111";
const USER_B_ID = "22222222-2222-4222-8222-222222222222";
const DOC_A_ID = "33333333-3333-4333-8333-333333333333";
const NOTE_A_ID = "44444444-4444-4444-8444-444444444444";
const CONV_A_ID = "55555555-5555-4555-8555-555555555555";
const CHUNK_A_ID = "66666666-6666-4666-8666-666666666666";

if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
}
if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key";
}
if (!process.env.GEMINI_API_KEY) {
  process.env.GEMINI_API_KEY = "test_gemini_key_unit_only";
}

interface MockStore {
  activeUser: { id: string; email: string } | null;
  documentRow: {
    id: string;
    user_id: string;
    source_type: "pdf" | "note";
    title: string;
    file_name: string;
    file_path: string;
    mime_type: string;
    file_size: number;
    page_count: number | null;
    status: string;
    error_message: string | null;
    chunk_count: number | null;
    embedding_status: string;
    embedding_error: string | null;
    embedding_total_chunks: number | null;
    embedded_at: string | null;
    created_at: string;
    updated_at: string;
    processing_attempt_id: string | null;
  } | null;
  noteRow: {
    id: string;
    user_id: string;
    document_id: string;
    title: string;
    content: string;
    tags: string[];
    is_pinned: boolean;
    content_version: number;
    content_hash: string;
    created_at: string;
    updated_at: string;
    documents: {
      source_type: "note";
      embedding_status: string;
      embedding_error: string | null;
      chunk_count: number | null;
      embedded_at: string | null;
    };
  } | null;
  conversationRow: {
    id: string;
    user_id: string;
    title: string;
    created_at: string;
    updated_at: string;
  } | null;
  storageDownloadError: { message: string } | null;
  storageBytes: Uint8Array | null;
  rpcHandler:
    | ((
        fn: string,
        args: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>)
    | null;
  deletedStoragePaths: string[][];
}

const state: MockStore = {
  activeUser: null,
  documentRow: null,
  noteRow: null,
  conversationRow: null,
  storageDownloadError: null,
  storageBytes: null,
  rpcHandler: null,
  deletedStoragePaths: [],
};

const nodeModule = Module as unknown as {
  _resolveFilename: (
    request: string,
    parent: unknown,
    isMain: boolean,
    options: unknown,
  ) => string;
};

const originalResolveFilename = nodeModule._resolveFilename;
nodeModule._resolveFilename = function resolveWithWorkspaceAlias(
  request: string,
  parent: unknown,
  isMain: boolean,
  options: unknown,
): string {
  if (request === "server-only") {
    return path.resolve(process.cwd(), "src/types/documents.ts");
  }
  if (request.startsWith("@/")) {
    const mapped = path.resolve(process.cwd(), "src", request.slice(2));
    return originalResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

const nextHeadersPath = require.resolve("next/headers");
const supabaseSsrPath = require.resolve("@supabase/ssr");
const googleGenAiPath = require.resolve("@google/genai");

require.cache[nextHeadersPath] = {
  id: nextHeadersPath,
  filename: nextHeadersPath,
  loaded: true,
  exports: {
    cookies: async () => ({
      getAll: () => [],
      set: () => undefined,
    }),
  },
} as unknown as NodeJS.Module;

require.cache[googleGenAiPath] = {
  id: googleGenAiPath,
  filename: googleGenAiPath,
  loaded: true,
  exports: {
    GoogleGenAI: class MockGoogleGenAI {
      models = {
        countTokens: async () => ({ totalTokens: 6 }),
        embedContent: async ({ contents }: { contents: unknown[] }) => ({
          embeddings: contents.map(() => ({
            values: Array.from({ length: 768 }, (_, idx) => (idx === 0 ? 1 : 0)),
          })),
        }),
        generateContent: async () => ({
          text: "Answer grounded in [Source 1].",
          candidates: [{ finishReason: "STOP" }],
        }),
      };
    },
  },
} as unknown as NodeJS.Module;

require.cache[supabaseSsrPath] = {
  id: supabaseSsrPath,
  filename: supabaseSsrPath,
  loaded: true,
  exports: {
    createServerClient: () => ({
      auth: {
        getUser: async () =>
          state.activeUser
            ? { data: { user: state.activeUser }, error: null }
            : { data: { user: null }, error: null },
      },
      storage: {
        from: () => ({
          download: async () => {
            if (state.storageDownloadError) {
              return { data: null, error: state.storageDownloadError };
            }
            return {
              data: new Blob([
                state.storageBytes
                  ? Buffer.from(state.storageBytes)
                  : Buffer.from("%PDF-1.4\n"),
              ]),
              error: null,
            };
          },
          createSignedUrl: async (filePath: string) => ({
            data: { signedUrl: `https://storage.example/${filePath}` },
            error: null,
          }),
          remove: async (paths: string[]) => {
            state.deletedStoragePaths.push(paths);
            return { data: [], error: null };
          },
        }),
      },
      rpc: async (fn: string, args: Record<string, unknown>) => {
        if (state.rpcHandler) {
          return state.rpcHandler(fn, args);
        }
        return { data: null, error: { code: "P0002", message: "Not found" } };
      },
      from: (table: string) => {
        const filters = new Map<string, unknown>();
        const builder: Record<string, unknown> = {
          select: () => builder,
          eq: (col: string, val: unknown) => {
            filters.set(col, val);
            return builder;
          },
          neq: () => builder,
          is: () => builder,
          lt: () => builder,
          in: () => builder,
          order: () => builder,
          limit: () => builder,
          update: () => builder,
          delete: () => builder,
          maybeSingle: async () => {
            const reqUserId = filters.get("user_id");
            const reqId = filters.get("id");
            if (table === "documents") {
              if (
                state.documentRow &&
                state.documentRow.id === reqId &&
                state.documentRow.user_id === reqUserId
              ) {
                return { data: state.documentRow, error: null };
              }
              return { data: null, error: null };
            }
            if (table === "notes") {
              if (
                state.noteRow &&
                state.noteRow.id === reqId &&
                state.noteRow.user_id === reqUserId
              ) {
                return { data: state.noteRow, error: null };
              }
              return { data: null, error: null };
            }
            if (table === "conversations") {
              if (
                state.conversationRow &&
                state.conversationRow.id === reqId &&
                state.conversationRow.user_id === reqUserId
              ) {
                return { data: state.conversationRow, error: null };
              }
              return { data: null, error: null };
            }
            return { data: null, error: null };
          },
          single: async () => ({ data: null, error: { code: "PGRST116", message: "0 rows" } }),
          then: (resolve: (val: { data: unknown[]; error: null }) => void) => {
            if (table === "document_pages") {
              const reqUserId = filters.get("user_id");
              const reqDocId = filters.get("document_id");
              if (
                state.documentRow &&
                state.documentRow.id === reqDocId &&
                state.documentRow.user_id === reqUserId
              ) {
                return resolve({
                  data: [{ page_number: 1, content: "Extracted page 1 knowledge." }],
                  error: null,
                });
              }
            }
            return resolve({ data: [], error: null });
          },
        };
        return builder;
      },
    }),
  },
} as unknown as NodeJS.Module;

/* eslint-disable @typescript-eslint/no-require-imports */
const { extractPdfPages } = require("../../pdf/extract") as typeof import("../../pdf/extract");
const { mapMessageSourceJoinedRow } = require("../../chat/persistence") as typeof import("../../chat/persistence");
const {
  hasMissingHistoricalSources,
  isInsufficientEvidenceMessage,
} = require("../../chat/ui") as typeof import("../../chat/ui");
const { processUserDocument } = require("../../../services/documents/extraction") as typeof import("../../../services/documents/extraction");
const { embedUserDocument } = require("../../../services/documents/embedding") as typeof import("../../../services/documents/embedding");
const prepareRoute = require("../../../app/api/documents/prepare/route") as typeof import("../../../app/api/documents/prepare/route");
const docEmbedRoute = require("../../../app/api/documents/[id]/embed/route") as typeof import("../../../app/api/documents/[id]/embed/route");
const docAbortRoute = require("../../../app/api/documents/[id]/abort/route") as typeof import("../../../app/api/documents/[id]/abort/route");
const docByIdRoute = require("../../../app/api/documents/[id]/route") as typeof import("../../../app/api/documents/[id]/route");
const docDownloadRoute = require("../../../app/api/documents/[id]/download/route") as typeof import("../../../app/api/documents/[id]/download/route");
const searchRoute = require("../../../app/api/search/route") as typeof import("../../../app/api/search/route");
const askRoute = require("../../../app/api/ai/ask/route") as typeof import("../../../app/api/ai/ask/route");
const convByIdRoute = require("../../../app/api/ai/conversations/[id]/route") as typeof import("../../../app/api/ai/conversations/[id]/route");
const noteByIdRoute = require("../../../app/api/notes/[id]/route") as typeof import("../../../app/api/notes/[id]/route");
/* eslint-enable @typescript-eslint/no-require-imports */

test("multi-page PDF fixture extracts per-page text and preserves page numbers during chunking", async () => {
  const pdfBytes = buildMultiPagePdfBytes([
    "Page One: Lattice cryptography preserves hardness guarantees.\nAnchor phrase: cobalt-lattice-p1.",
    "Page Two: Zero-knowledge proofs verify membership without secrets.\nAnchor phrase: amber-proof-p2.",
  ]);

  const extraction = await extractPdfPages(pdfBytes);
  assert.equal(extraction.pageCount, 2);
  assert.equal(extraction.pages[0]?.pageNumber, 1);
  assert.equal(extraction.pages[1]?.pageNumber, 2);
  assert.match(extraction.pages[0]?.content ?? "", /cobalt-lattice-p1/);
  assert.match(extraction.pages[1]?.content ?? "", /amber-proof-p2/);

  const chunked = chunkDocumentPages("Cryptography Paper", extraction.pages);
  assert.ok(chunked.chunks.length >= 2);
  assert.equal(chunked.chunks[0]?.pageNumber, 1);
  assert.equal(chunked.chunks[chunked.chunks.length - 1]?.pageNumber, 2);
});

test("JSON API routes enforce bounded request bodies (413 + no-store) before processing", async () => {
  state.activeUser = { id: USER_A_ID, email: "user-a@example.com" };

  const oversize16k = JSON.stringify({ query: "x".repeat(20_000) });
  const oversize32k = JSON.stringify({ question: "x".repeat(40_000) });

  const checks: Array<{ name: string; res: Response }> = [
    {
      name: "POST /api/documents/prepare",
      res: await prepareRoute.POST(
        new NextRequest("http://localhost/api/documents/prepare", {
          method: "POST",
          body: oversize16k,
        }),
      ),
    },
    {
      name: "POST /api/documents/[id]/embed",
      res: await docEmbedRoute.POST(
        new NextRequest(`http://localhost/api/documents/${DOC_A_ID}/embed`, {
          method: "POST",
          body: oversize16k,
        }),
        { params: Promise.resolve({ id: DOC_A_ID }) },
      ),
    },
    {
      name: "POST /api/documents/[id]/abort",
      res: await docAbortRoute.POST(
        new NextRequest(`http://localhost/api/documents/${DOC_A_ID}/abort`, {
          method: "POST",
          body: oversize16k,
        }),
        { params: Promise.resolve({ id: DOC_A_ID }) },
      ),
    },
    {
      name: "POST /api/search",
      res: await searchRoute.POST(
        new NextRequest("http://localhost/api/search", {
          method: "POST",
          body: oversize16k,
        }),
      ),
    },
    {
      name: "POST /api/ai/ask",
      res: await askRoute.POST(
        new NextRequest("http://localhost/api/ai/ask", {
          method: "POST",
          body: oversize32k,
        }),
      ),
    },
    {
      name: "PATCH /api/ai/conversations/[id]",
      res: await convByIdRoute.PATCH(
        new NextRequest(`http://localhost/api/ai/conversations/${CONV_A_ID}`, {
          method: "PATCH",
          body: oversize32k,
        }),
        { params: Promise.resolve({ id: CONV_A_ID }) },
      ),
    },
  ];

  for (const item of checks) {
    assert.equal(item.res.status, 413, `Expected 413 for ${item.name}`);
    assert.equal(
      item.res.headers.get("cache-control"),
      "no-store",
      `Expected no-store for ${item.name}`,
    );
  }
});

test("document extraction & embedding sanitize unexpected internal Storage/RPC error details", async () => {
  state.activeUser = { id: USER_A_ID, email: "user-a@example.com" };
  state.documentRow = {
    id: DOC_A_ID,
    user_id: USER_A_ID,
    source_type: "pdf",
    title: "Secret Internal Test",
    file_name: "secret-internal.pdf",
    file_path: `${USER_A_ID}/${DOC_A_ID}/secret-internal.pdf`,
    mime_type: PDF_MIME_TYPE,
    file_size: 1024,
    page_count: 1,
    status: "ready",
    error_message: null,
    chunk_count: null,
    embedding_status: "pending",
    embedding_error: null,
    embedding_total_chunks: null,
    embedded_at: null,
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
    processing_attempt_id: null,
  };

  state.storageDownloadError = {
    message: 'SQL_INTERNAL_BUCKET_KEY_EXPOSURE relation "storage.objects"',
  };
  const extractFail = await processUserDocument(DOC_A_ID);
  assert.equal(extractFail.ok, false);
  if (!extractFail.ok) {
    assert.equal(extractFail.status, 500);
    assert.equal(extractFail.error.includes("SQL_INTERNAL_BUCKET_KEY_EXPOSURE"), false);
    assert.equal(extractFail.error.includes("storage.objects"), false);
  }

  state.storageDownloadError = null;
  state.rpcHandler = async (fn) => {
    if (fn === "claim_or_resume_document_embedding") {
      return {
        data: {
          attempt_id: "77777777-7777-4777-8777-777777777777",
          already_ready: false,
          staged_indices: [],
        },
        error: null,
      };
    }
    if (fn === "stage_document_chunks_batch") {
      return {
        data: null,
        error: {
          code: "42P01",
          message: 'LEAKED_INTERNAL_RELATION "public.document_chunk_staging"',
        },
      };
    }
    return { data: null, error: null };
  };

  const embedFail = await embedUserDocument(DOC_A_ID);
  assert.equal(embedFail.ok, false);
  if (!embedFail.ok) {
    assert.equal(embedFail.status, 500);
    assert.equal(embedFail.error.includes("LEAKED_INTERNAL_RELATION"), false);
    assert.equal(embedFail.error.includes("document_chunk_staging"), false);
  }
});

test("cross-user access attempts to User A documents, notes, and conversations return 404 + no-store", async () => {
  state.documentRow = {
    id: DOC_A_ID,
    user_id: USER_A_ID,
    source_type: "pdf",
    title: "User A Private PDF",
    file_name: "private.pdf",
    file_path: `${USER_A_ID}/${DOC_A_ID}/private.pdf`,
    mime_type: PDF_MIME_TYPE,
    file_size: 2048,
    page_count: 1,
    status: "ready",
    error_message: null,
    chunk_count: 1,
    embedding_status: "ready",
    embedding_error: null,
    embedding_total_chunks: 1,
    embedded_at: "2026-12-20T00:00:00Z",
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
    processing_attempt_id: null,
  };
  state.noteRow = {
    id: NOTE_A_ID,
    user_id: USER_A_ID,
    document_id: DOC_A_ID,
    title: "User A Secret Note",
    content: "Top secret personal note.",
    tags: ["private"],
    is_pinned: false,
    content_version: 1,
    content_hash: "hash-a",
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
    documents: {
      source_type: "note",
      embedding_status: "ready",
      embedding_error: null,
      chunk_count: 1,
      embedded_at: "2026-12-20T00:00:00Z",
    },
  };
  state.conversationRow = {
    id: CONV_A_ID,
    user_id: USER_A_ID,
    title: "User A Private Chat",
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
  };
  state.rpcHandler = async () => ({
    data: null,
    error: { code: "P0002", message: "Not found" },
  });

  // Authenticate as User B and probe User A's resource IDs
  state.activeUser = { id: USER_B_ID, email: "user-b@example.com" };

  const isolationRequests: Array<{ name: string; res: Response }> = [
    {
      name: "GET /api/documents/[id]/download",
      res: await docDownloadRoute.GET(
        new NextRequest(`http://localhost/api/documents/${DOC_A_ID}/download`),
        { params: Promise.resolve({ id: DOC_A_ID }) },
      ),
    },
    {
      name: "DELETE /api/documents/[id]",
      res: await docByIdRoute.DELETE(
        new NextRequest(`http://localhost/api/documents/${DOC_A_ID}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: DOC_A_ID }) },
      ),
    },
    {
      name: "POST /api/documents/[id]/embed",
      res: await docEmbedRoute.POST(
        new NextRequest(`http://localhost/api/documents/${DOC_A_ID}/embed`, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: DOC_A_ID }) },
      ),
    },
    {
      name: "GET /api/notes/[id]",
      res: await noteByIdRoute.GET(
        new NextRequest(`http://localhost/api/notes/${NOTE_A_ID}`),
        { params: Promise.resolve({ id: NOTE_A_ID }) },
      ),
    },
    {
      name: "PATCH /api/notes/[id]",
      res: await noteByIdRoute.PATCH(
        new NextRequest(`http://localhost/api/notes/${NOTE_A_ID}`, {
          method: "PATCH",
          body: JSON.stringify({ title: "Hijack attempt" }),
        }),
        { params: Promise.resolve({ id: NOTE_A_ID }) },
      ),
    },
    {
      name: "DELETE /api/notes/[id]",
      res: await noteByIdRoute.DELETE(
        new NextRequest(`http://localhost/api/notes/${NOTE_A_ID}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: NOTE_A_ID }) },
      ),
    },
    {
      name: "GET /api/ai/conversations/[id]",
      res: await convByIdRoute.GET(
        new NextRequest(`http://localhost/api/ai/conversations/${CONV_A_ID}`),
        { params: Promise.resolve({ id: CONV_A_ID }) },
      ),
    },
    {
      name: "PATCH /api/ai/conversations/[id]",
      res: await convByIdRoute.PATCH(
        new NextRequest(`http://localhost/api/ai/conversations/${CONV_A_ID}`, {
          method: "PATCH",
          body: JSON.stringify({ title: "Hijack title" }),
        }),
        { params: Promise.resolve({ id: CONV_A_ID }) },
      ),
    },
    {
      name: "DELETE /api/ai/conversations/[id]",
      res: await convByIdRoute.DELETE(
        new NextRequest(`http://localhost/api/ai/conversations/${CONV_A_ID}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: CONV_A_ID }) },
      ),
    },
  ];

  for (const probe of isolationRequests) {
    assert.equal(probe.res.status, 404, `Expected 404 for cross-user ${probe.name}`);
    assert.equal(
      probe.res.headers.get("cache-control"),
      "no-store",
      `Expected no-store for cross-user ${probe.name}`,
    );
  }
});

test("deleted/unavailable citations and historical missing-source detection distinguish deleted sources from zero-match fallback", () => {
  const mappedDeletedDoc = mapMessageSourceJoinedRow(
    {
      id: "88888888-8888-4888-8888-888888888888",
      message_id: "99999999-9999-4999-8999-999999999999",
      document_id: DOC_A_ID,
      chunk_id: CHUNK_A_ID,
      page_number: 2,
      chunk_index: 1,
      similarity_score: 0.87,
      documents: null,
      document_chunks: { content: "Orphaned text" },
    },
    1,
  );
  assert.equal(mappedDeletedDoc, null);

  const historicalMissingMsg = {
    role: "assistant" as const,
    content: "According to [Source 1], lattice assumptions hold.",
    sources: [],
  };
  assert.equal(hasMissingHistoricalSources(historicalMissingMsg), true);
  assert.equal(isInsufficientEvidenceMessage(historicalMissingMsg), false);

  const zeroMatchMsg = {
    role: "assistant" as const,
    content:
      "I could not find relevant passages in your indexed documents to answer that question. Make sure your PDFs have been extracted and indexed in My Library, or try rephrasing your question with more specific terms from your documents.",
    sources: [],
  };
  assert.equal(isInsufficientEvidenceMessage(zeroMatchMsg), true);
  assert.equal(hasMissingHistoricalSources(zeroMatchMsg), false);
});
