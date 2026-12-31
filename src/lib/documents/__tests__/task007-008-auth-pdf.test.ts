import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { MAX_PDF_SIZE_BYTES, PDF_MIME_TYPE } from "../constants";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_DOC_ID = "22222222-2222-4222-8222-222222222222";

if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
}
if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key";
}

interface MockAuthState {
  readonly user: { readonly id: string; readonly email: string } | null;
  readonly claims: Record<string, unknown> | null;
}

let mockAuthState: MockAuthState = { user: null, claims: null };
let recordedInserts: Array<{ table: string; payload: unknown }> = [];
let recordedDeletes: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
let recordedStorageRemovals: string[][] = [];
let mockDocumentLookupRow: Record<string, unknown> | null = null;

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

require.cache[supabaseSsrPath] = {
  id: supabaseSsrPath,
  filename: supabaseSsrPath,
  loaded: true,
  exports: {
    createServerClient: () => ({
      auth: {
        getUser: async () =>
          mockAuthState.user
            ? { data: { user: mockAuthState.user }, error: null }
            : { data: { user: null }, error: null },
        getClaims: async () =>
          mockAuthState.claims
            ? { data: { claims: mockAuthState.claims }, error: null }
            : { data: null, error: null },
      },
      storage: {
        from: () => ({
          createSignedUploadUrl: async (filePath: string) => ({
            data: {
              path: filePath,
              signedUrl: `https://storage.example/upload/${encodeURIComponent(filePath)}`,
              token: "mock-upload-token",
            },
            error: null,
          }),
          createSignedUrl: async (filePath: string) => ({
            data: {
              signedUrl: `https://storage.example/download/${encodeURIComponent(filePath)}`,
            },
            error: null,
          }),
          remove: async (paths: string[]) => {
            recordedStorageRemovals.push(paths);
            return { data: [], error: null };
          },
        }),
      },
      from: (table: string) => {
        const filters: Array<[string, unknown]> = [];
        const builder = {
          select: () => builder,
          order: () => builder,
          limit: () => builder,
          eq: (col: string, val: unknown) => {
            filters.push([col, val]);
            return builder;
          },
          neq: () => builder,
          insert: async (payload: unknown) => {
            recordedInserts.push({ table, payload });
            return { error: null };
          },
          update: () => builder,
          delete: () => ({
            eq: (c1: string, v1: unknown) => ({
              eq: (c2: string, v2: unknown) => ({
                eq: async (c3: string, v3: unknown) => {
                  recordedDeletes.push({
                    table,
                    filters: [
                      [c1, v1],
                      [c2, v2],
                      [c3, v3],
                    ],
                  });
                  return { error: null };
                },
              }),
            }),
          }),
          maybeSingle: async () => ({ data: mockDocumentLookupRow, error: null }),
          then: (resolve: (value: { data: unknown[]; error: null }) => void) =>
            resolve({ data: [], error: null }),
        };
        return builder;
      },
    }),
  },
} as unknown as NodeJS.Module;

/* eslint-disable @typescript-eslint/no-require-imports */
const { sanitizeNextPath } = require("../../auth/redirect") as typeof import("../../auth/redirect");
const {
  buildDocumentStoragePath,
  deriveDocumentTitle,
  hasPdfMagicBytes,
  sanitizePdfFileName,
  validatePdfMetadata,
} = require("../validation") as typeof import("../validation");
const { updateSession } = require("../../supabase/proxy") as typeof import("../../supabase/proxy");
const { runSerializedDocumentEmbedding } = require("../../../features/library/lib/embed-client") as typeof import("../../../features/library/lib/embed-client");
const documentsRoute = require("../../../app/api/documents/route") as typeof import("../../../app/api/documents/route");
const prepareRoute = require("../../../app/api/documents/prepare/route") as typeof import("../../../app/api/documents/prepare/route");
const docByIdRoute = require("../../../app/api/documents/[id]/route") as typeof import("../../../app/api/documents/[id]/route");
const abortRoute = require("../../../app/api/documents/[id]/abort/route") as typeof import("../../../app/api/documents/[id]/abort/route");
const embedRoute = require("../../../app/api/documents/[id]/embed/route") as typeof import("../../../app/api/documents/[id]/embed/route");
const downloadRoute = require("../../../app/api/documents/[id]/download/route") as typeof import("../../../app/api/documents/[id]/download/route");
const processRoute = require("../../../app/api/documents/[id]/process/route") as typeof import("../../../app/api/documents/[id]/process/route");
/* eslint-enable @typescript-eslint/no-require-imports */

test("sanitizeNextPath blocks open redirects, control chars, and auth redirect loops", () => {
  assert.equal(sanitizeNextPath("/dashboard/notes?note=123"), "/dashboard/notes?note=123");
  assert.equal(sanitizeNextPath("  /dashboard/library#top "), "/dashboard/library#top");
  assert.equal(sanitizeNextPath("//evil.example/phish"), "/dashboard");
  assert.equal(sanitizeNextPath("/\\evil.example"), "/dashboard");
  assert.equal(sanitizeNextPath("https://evil.example/login"), "/dashboard");
  assert.equal(sanitizeNextPath("/dashboard\nSet-Cookie: a=b"), "/dashboard");
  assert.equal(sanitizeNextPath("/login"), "/dashboard");
  assert.equal(sanitizeNextPath("/signup"), "/dashboard");
  assert.equal(sanitizeNextPath("/auth/confirm?token=abc"), "/dashboard");
  assert.equal(sanitizeNextPath(undefined), "/dashboard");
});

test("updateSession enforces dashboard redirects and auth route redirects cleanly", async () => {
  mockAuthState = { user: null, claims: null };

  const dashReq = new NextRequest("http://localhost:3000/dashboard/notes?note=abc");
  const dashRes = await updateSession(dashReq);
  assert.equal(dashRes.status, 307);
  assert.equal(
    dashRes.headers.get("location"),
    "http://localhost:3000/login?next=%2Fdashboard%2Fnotes%3Fnote%3Dabc",
  );

  const loginUnauthReq = new NextRequest("http://localhost:3000/login");
  const loginUnauthRes = await updateSession(loginUnauthReq);
  assert.equal(loginUnauthRes.status, 200);

  mockAuthState = {
    user: { id: TEST_USER_ID, email: "user@example.com" },
    claims: { sub: TEST_USER_ID },
  };
  const loginAuthReq = new NextRequest("http://localhost:3000/login?next=/dashboard/library");
  const loginAuthRes = await updateSession(loginAuthReq);
  assert.equal(loginAuthRes.status, 307);
  assert.equal(loginAuthRes.headers.get("location"), "http://localhost:3000/dashboard/library");

  const expiredNoticeReq = new NextRequest(
    "http://localhost:3000/login?error=session_expired",
  );
  const expiredNoticeRes = await updateSession(expiredNoticeReq);
  assert.equal(expiredNoticeRes.status, 200);

  const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "";
    const unconfiguredRes = await updateSession(
      new NextRequest("http://localhost:3000/dashboard"),
    );
    assert.equal(unconfiguredRes.status, 307);
    assert.equal(
      unconfiguredRes.headers.get("location"),
      "http://localhost:3000/login?error=unconfigured",
    );
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
  }
});

test("PDF validation enforces extension, MIME type, size limit, filename sanitization, and %PDF- header", () => {
  assert.equal(hasPdfMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])), true);
  assert.equal(hasPdfMagicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d])), false);
  assert.equal(hasPdfMagicBytes(new Uint8Array([0x25, 0x50])), false);

  assert.equal(sanitizePdfFileName("../../Secret Report (v2).PDF"), "Secret-Report-v2.pdf");
  assert.equal(deriveDocumentTitle("notes_draft.pdf"), "notes_draft");
  assert.equal(
    buildDocumentStoragePath(TEST_USER_ID, TEST_DOC_ID, "paper.pdf"),
    `${TEST_USER_ID}/${TEST_DOC_ID}/paper.pdf`,
  );

  const valid = validatePdfMetadata({
    fileName: "Paper 01.pdf",
    fileSize: 1024,
    mimeType: PDF_MIME_TYPE,
  });
  assert.equal(valid.ok, true);

  const badExt = validatePdfMetadata({
    fileName: "notes.txt",
    fileSize: 1024,
    mimeType: PDF_MIME_TYPE,
  });
  assert.equal(badExt.ok, false);

  const badMime = validatePdfMetadata({
    fileName: "paper.pdf",
    fileSize: 1024,
    mimeType: "text/plain",
  });
  assert.equal(badMime.ok, false);

  const zeroSize = validatePdfMetadata({
    fileName: "paper.pdf",
    fileSize: 0,
    mimeType: PDF_MIME_TYPE,
  });
  assert.equal(zeroSize.ok, false);

  const oversized = validatePdfMetadata({
    fileName: "paper.pdf",
    fileSize: MAX_PDF_SIZE_BYTES + 1,
    mimeType: PDF_MIME_TYPE,
  });
  assert.equal(oversized.ok, false);
});

test("PDF routes enforce authentication with 401 and Cache-Control: no-store before body parsing", async () => {
  mockAuthState = { user: null, claims: null };

  const listRes = await documentsRoute.GET();
  assert.equal(listRes.status, 401);
  assert.equal(listRes.headers.get("cache-control"), "no-store");

  // Malformed JSON sent unauthenticated must return 401 (never 400).
  const prepareRes = await prepareRoute.POST(
    new NextRequest("http://localhost:3000/api/documents/prepare", {
      method: "POST",
      body: "{bad-json",
    }),
  );
  assert.equal(prepareRes.status, 401);
  assert.equal(prepareRes.headers.get("cache-control"), "no-store");

  const abortRes = await abortRoute.POST(
    new NextRequest(`http://localhost:3000/api/documents/${TEST_DOC_ID}/abort`, {
      method: "POST",
      body: "{bad-json",
    }),
    { params: Promise.resolve({ id: TEST_DOC_ID }) },
  );
  assert.equal(abortRes.status, 401);
  assert.equal(abortRes.headers.get("cache-control"), "no-store");

  const embedRes = await embedRoute.POST(
    new NextRequest(`http://localhost:3000/api/documents/${TEST_DOC_ID}/embed`, {
      method: "POST",
      body: "{bad-json",
    }),
    { params: Promise.resolve({ id: TEST_DOC_ID }) },
  );
  assert.equal(embedRes.status, 401);
  assert.equal(embedRes.headers.get("cache-control"), "no-store");

  const downloadRes = await downloadRoute.GET(
    new NextRequest(`http://localhost:3000/api/documents/${TEST_DOC_ID}/download`),
    { params: Promise.resolve({ id: TEST_DOC_ID }) },
  );
  assert.equal(downloadRes.status, 401);

  const processRes = await processRoute.POST(
    new NextRequest(`http://localhost:3000/api/documents/${TEST_DOC_ID}/process`, {
      method: "POST",
    }),
    { params: Promise.resolve({ id: TEST_DOC_ID }) },
  );
  assert.equal(processRes.status, 401);
  assert.equal(processRes.headers.get("cache-control"), "no-store");
});

test("PDF prepare & delete isolate source_type=pdf and validate ownership", async () => {
  mockAuthState = {
    user: { id: TEST_USER_ID, email: "owner@example.com" },
    claims: { sub: TEST_USER_ID },
  };
  recordedInserts = [];
  recordedDeletes = [];
  recordedStorageRemovals = [];
  mockDocumentLookupRow = null;

  const badPrepare = await prepareRoute.POST(
    new NextRequest("http://localhost:3000/api/documents/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: "oversized.pdf",
        fileSize: MAX_PDF_SIZE_BYTES + 10,
        mimeType: PDF_MIME_TYPE,
      }),
    }),
  );
  assert.equal(badPrepare.status, 400);
  assert.equal(badPrepare.headers.get("cache-control"), "no-store");

  const goodPrepare = await prepareRoute.POST(
    new NextRequest("http://localhost:3000/api/documents/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: "Systems Paper.pdf",
        fileSize: 2048,
        mimeType: PDF_MIME_TYPE,
      }),
    }),
  );
  assert.equal(goodPrepare.status, 201);
  assert.equal(goodPrepare.headers.get("cache-control"), "no-store");
  assert.equal(recordedInserts.length, 1);
  const insertedRow = recordedInserts[0]?.payload as Record<string, unknown>;
  assert.equal(insertedRow.source_type, "pdf");
  assert.equal(insertedRow.user_id, TEST_USER_ID);
  assert.equal(insertedRow.status, "uploading");

  // Deleting an inaccessible or non-existent document returns 404.
  const notFoundDelete = await docByIdRoute.DELETE(
    new NextRequest(`http://localhost:3000/api/documents/${TEST_DOC_ID}`, {
      method: "DELETE",
    }),
    { params: Promise.resolve({ id: TEST_DOC_ID }) },
  );
  assert.equal(notFoundDelete.status, 404);

  mockDocumentLookupRow = {
    id: TEST_DOC_ID,
    title: "Systems Paper",
    file_name: "Systems-Paper.pdf",
    file_path: `${TEST_USER_ID}/${TEST_DOC_ID}/Systems-Paper.pdf`,
    mime_type: PDF_MIME_TYPE,
    file_size: 2048,
    page_count: 2,
    status: "ready",
    error_message: null,
    chunk_count: 1,
    embedding_status: "ready",
    embedding_error: null,
    embedding_total_chunks: 1,
    embedded_at: "2026-12-20T00:00:00Z",
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
  };

  const okDelete = await docByIdRoute.DELETE(
    new NextRequest(`http://localhost:3000/api/documents/${TEST_DOC_ID}`, {
      method: "DELETE",
    }),
    { params: Promise.resolve({ id: TEST_DOC_ID }) },
  );
  assert.equal(okDelete.status, 200);
  assert.equal(recordedStorageRemovals.length, 1);
  assert.equal(recordedDeletes.length, 1);
  assert.deepEqual(recordedDeletes[0]?.filters, [
    ["id", TEST_DOC_ID],
    ["user_id", TEST_USER_ID],
    ["source_type", "pdf"],
  ]);
});

test("POST /api/documents/[id]/abort rejects malformed non-empty JSON with 400 and preserves empty-body default", async () => {
  mockAuthState = {
    user: { id: TEST_USER_ID, email: "owner@example.com" },
    claims: { sub: TEST_USER_ID },
  };
  mockDocumentLookupRow = {
    id: TEST_DOC_ID,
    title: "Pending Paper",
    file_name: "Pending-Paper.pdf",
    file_path: `${TEST_USER_ID}/${TEST_DOC_ID}/Pending-Paper.pdf`,
    mime_type: PDF_MIME_TYPE,
    file_size: 2048,
    page_count: null,
    status: "uploading",
    error_message: null,
    chunk_count: null,
    embedding_status: "pending",
    embedding_error: null,
    embedding_total_chunks: null,
    embedded_at: null,
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
  };

  const malformedRes = await abortRoute.POST(
    new NextRequest(`http://localhost:3000/api/documents/${TEST_DOC_ID}/abort`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    }),
    { params: Promise.resolve({ id: TEST_DOC_ID }) },
  );
  assert.equal(malformedRes.status, 400);
  assert.equal(malformedRes.headers.get("cache-control"), "no-store");

  const nonObjectRes = await abortRoute.POST(
    new NextRequest(`http://localhost:3000/api/documents/${TEST_DOC_ID}/abort`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "[1,2,3]",
    }),
    { params: Promise.resolve({ id: TEST_DOC_ID }) },
  );
  assert.equal(nonObjectRes.status, 400);
  assert.equal(nonObjectRes.headers.get("cache-control"), "no-store");

  const emptyBodyRes = await abortRoute.POST(
    new NextRequest(`http://localhost:3000/api/documents/${TEST_DOC_ID}/abort`, {
      method: "POST",
    }),
    { params: Promise.resolve({ id: TEST_DOC_ID }) },
  );
  assert.equal(emptyBodyRes.status, 200);
  assert.equal(emptyBodyRes.headers.get("cache-control"), "no-store");
});

test("runSerializedDocumentEmbedding supports AbortSignal cancellation and 401 expiry mapping", async () => {
  const originalFetch = globalThis.fetch;

  try {
    // Pre-aborted signal returns canceled cleanly without issuing fetch
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;

    const preAborted = new AbortController();
    preAborted.abort();
    const preResult = await runSerializedDocumentEmbedding(TEST_DOC_ID, {
      signal: preAborted.signal,
    });
    assert.equal(preResult.ok, false);
    if (!preResult.ok) {
      assert.equal(preResult.aborted, true);
    }
    assert.equal(fetchCalls, 0);

    // Mid-loop abort stops cleanly after slice 1 without calling slice 2
    const midController = new AbortController();
    fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response(
        JSON.stringify({
          embedding: {
            done: false,
            attemptId: "attempt-1",
            processedChunks: 15,
            totalChunks: 30,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const midResult = await runSerializedDocumentEmbedding(TEST_DOC_ID, {
      signal: midController.signal,
      onSliceComplete: () => {
        midController.abort();
      },
    });
    assert.equal(fetchCalls, 1);
    assert.equal(midResult.ok, false);
    if (!midResult.ok) {
      assert.equal(midResult.aborted, true);
    }

    // 401 status surfaces normalized session expiry status & message
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "Authentication required." }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

    const unauthResult = await runSerializedDocumentEmbedding(TEST_DOC_ID);
    assert.equal(unauthResult.ok, false);
    if (!unauthResult.ok) {
      assert.equal(unauthResult.status, 401);
      assert.match(unauthResult.error, /session has expired/i);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
