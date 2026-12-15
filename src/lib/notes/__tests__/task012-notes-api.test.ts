import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import type { AuthenticatedNoteContext } from "../../../services/notes/queries";
import type { NoteJoinedRow, NoteRpcRow } from "../../../types/notes";
import { parseNotesListSearchParams } from "../validation";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_NOTE_ID = "22222222-2222-4222-8222-222222222222";
const TEST_DOC_ID = "33333333-3333-4333-8333-333333333333";

let mockAuthContext: AuthenticatedNoteContext | null = null;

if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
}
if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key";
}

// Scoped test loader shim so jiti/Node can execute actual Next.js route handlers
// (`import "server-only"`, `@/*` aliases, `next/headers`, and `@supabase/ssr`).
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
    return path.resolve(process.cwd(), "src/types/notes.ts");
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
          mockAuthContext
            ? { data: { user: mockAuthContext.user }, error: null }
            : { data: { user: null }, error: null },
      },
      from: (table: string) => {
        if (!mockAuthContext) {
          throw new Error("Unexpected Supabase query while unauthenticated.");
        }
        return mockAuthContext.supabase.from(table);
      },
      rpc: (fn: string, args: Record<string, unknown>) => {
        if (!mockAuthContext) {
          throw new Error("Unexpected Supabase RPC while unauthenticated.");
        }
        return mockAuthContext.supabase.rpc(fn, args);
      },
    }),
  },
} as unknown as NodeJS.Module;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const notesCollectionRoute = require("../../../app/api/notes/route.ts") as typeof import("../../../app/api/notes/route");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const notesItemRoute = require("../../../app/api/notes/[id]/route.ts") as typeof import("../../../app/api/notes/[id]/route");

interface RecordedQueryOp {
  readonly method: string;
  readonly args: readonly unknown[];
}

interface MockRouteSupabaseConfig {
  readonly selectResult?: {
    readonly data: unknown;
    readonly error: { code?: string; message?: string } | null;
    readonly count?: number | null;
  };
  readonly rpcHandler?: (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{
    data: unknown;
    error: { code?: string; message?: string } | null;
  }>;
}

function makeNoteRpcRow(overrides: Partial<NoteRpcRow> = {}): NoteRpcRow {
  return {
    id: TEST_NOTE_ID,
    user_id: TEST_USER_ID,
    document_id: TEST_DOC_ID,
    title: "API Route Test Note",
    content: "# Architecture\n\nRoute handler verified.",
    tags: ["api", "notes"],
    is_pinned: false,
    content_version: 1,
    content_hash: "pg-sha256-hash",
    embedding_status: "pending",
    embedding_error: null,
    chunk_count: null,
    embedded_at: null,
    created_at: "2026-12-15T12:00:00Z",
    updated_at: "2026-12-15T12:00:00Z",
    ...overrides,
  };
}

function makeNoteJoinedRow(
  overrides: Partial<NoteJoinedRow> = {},
): NoteJoinedRow {
  return {
    id: TEST_NOTE_ID,
    user_id: TEST_USER_ID,
    document_id: TEST_DOC_ID,
    title: "API Route Test Note",
    content: "# Architecture\n\nIndexed route content.",
    tags: ["api"],
    is_pinned: true,
    content_version: 2,
    content_hash: "pg-sha256-hash-v2",
    created_at: "2026-12-15T12:00:00Z",
    updated_at: "2026-12-15T12:05:00Z",
    documents: {
      source_type: "note",
      embedding_status: "ready",
      embedding_error: null,
      chunk_count: 2,
      embedded_at: "2026-12-15T12:06:00Z",
    },
    ...overrides,
  };
}

function createMockContext(config: MockRouteSupabaseConfig = {}) {
  const ops: RecordedQueryOp[] = [];
  const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];

  const result = config.selectResult ?? {
    data: [],
    error: null,
    count: 0,
  };

  const builder: Record<string, unknown> = {
    select: (...args: unknown[]) => {
      ops.push({ method: "select", args });
      return builder;
    },
    eq: (...args: unknown[]) => {
      ops.push({ method: "eq", args });
      return builder;
    },
    contains: (...args: unknown[]) => {
      ops.push({ method: "contains", args });
      return builder;
    },
    or: (...args: unknown[]) => {
      ops.push({ method: "or", args });
      return builder;
    },
    order: (...args: unknown[]) => {
      ops.push({ method: "order", args });
      return builder;
    },
    limit: async (...args: unknown[]) => {
      ops.push({ method: "limit", args });
      return result;
    },
    maybeSingle: async () => {
      ops.push({ method: "maybeSingle", args: [] });
      return result;
    },
    then: (
      onFulfilled?: (val: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => Promise.resolve(result).then(onFulfilled, onRejected),
  };

  const supabase = {
    from: (table: string) => {
      ops.push({ method: "from", args: [table] });
      return builder;
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      if (config.rpcHandler) {
        return config.rpcHandler(fn, args);
      }
      return { data: null, error: null };
    },
  };

  const context = {
    supabase,
    user: { id: TEST_USER_ID },
  } as unknown as AuthenticatedNoteContext;

  return { context, ops, rpcCalls };
}

function makeRouteContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

test("parseNotesListSearchParams validates allowed keys, rejects duplicates and unknown keys cleanly", () => {
  const params = new URLSearchParams(
    "query=vector+search&tag=AI&pinned=true&limit=25",
  );
  assert.deepEqual(parseNotesListSearchParams(params), {
    ok: true,
    data: {
      query: "vector search",
      tag: "AI",
      pinned: "true",
      limit: "25",
    },
  });

  assert.deepEqual(parseNotesListSearchParams(new URLSearchParams()), {
    ok: true,
    data: {
      query: undefined,
      tag: undefined,
      pinned: undefined,
      limit: undefined,
    },
  });

  for (const dupQuery of [
    "limit=10&limit=20",
    "pinned=true&pinned=false",
    "tag=one&tag=two",
    "query=a&query=b",
  ]) {
    const res = parseNotesListSearchParams(new URLSearchParams(dupQuery));
    assert.equal(res.ok, false);
  }

  for (const unexpectedQuery of ["userId=other", "offset=10", "limit=10&foo=bar"]) {
    const res = parseNotesListSearchParams(new URLSearchParams(unexpectedQuery));
    assert.equal(res.ok, false);
  }
});

test("all Notes route handlers enforce authentication with 401 and Cache-Control: no-store before body/DB access", async () => {
  mockAuthContext = null;

  const oversizedBody = "a".repeat(600_000);
  const responses = [
    await notesCollectionRoute.GET(
      new NextRequest("http://localhost/api/notes"),
    ),
    await notesCollectionRoute.POST(
      new NextRequest("http://localhost/api/notes", {
        method: "POST",
        body: "{not-valid-json",
      }),
    ),
    await notesCollectionRoute.POST(
      new NextRequest("http://localhost/api/notes", {
        method: "POST",
        headers: { "Content-Length": "9999999" },
        body: oversizedBody,
      }),
    ),
    await notesItemRoute.GET(
      new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`),
      makeRouteContext(TEST_NOTE_ID),
    ),
    await notesItemRoute.PATCH(
      new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
        method: "PATCH",
        body: "{not-valid-json",
      }),
      makeRouteContext(TEST_NOTE_ID),
    ),
    await notesItemRoute.PATCH(
      new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
        method: "PATCH",
        body: oversizedBody,
      }),
      makeRouteContext(TEST_NOTE_ID),
    ),
    await notesItemRoute.DELETE(
      new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
        method: "DELETE",
      }),
      makeRouteContext(TEST_NOTE_ID),
    ),
  ];

  for (const response of responses) {
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const payload = (await response.json()) as {
      error: string;
      code: string;
    };
    assert.equal(payload.code, "UNAUTHORIZED");
    assert.ok(payload.error.length > 0);
  }
});

test("GET /api/notes lists notes, applies URL filters, validates query params, and sanitizes DB errors", async () => {
  const mock = createMockContext({
    selectResult: { data: [makeNoteJoinedRow()], error: null },
  });
  mockAuthContext = mock.context;

  const okRes = await notesCollectionRoute.GET(
    new NextRequest(
      "http://localhost/api/notes?query=route&tag=API&pinned=true&limit=10",
    ),
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get("Cache-Control"), "no-store");
  const okBody = (await okRes.json()) as {
    notes: { id: string; isPinned: boolean }[];
    limit: number;
    hasMore: boolean;
  };
  assert.equal(okBody.limit, 10);
  assert.equal(okBody.hasMore, false);
  assert.equal(okBody.notes.length, 1);
  assert.equal(okBody.notes[0]?.id, TEST_NOTE_ID);

  // Default pagination applies limit = 50 and user/source_type isolation
  const defaultMock = createMockContext({
    selectResult: { data: [], error: null },
  });
  mockAuthContext = defaultMock.context;
  const defaultRes = await notesCollectionRoute.GET(
    new NextRequest("http://localhost/api/notes"),
  );
  assert.equal(defaultRes.status, 200);
  assert.equal(defaultRes.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await defaultRes.json(), {
    notes: [],
    limit: 50,
    hasMore: false,
  });
  assert.ok(
    defaultMock.ops.some(
      (op) => op.method === "eq" && op.args[0] === "user_id" && op.args[1] === TEST_USER_ID,
    ),
  );
  assert.ok(
    defaultMock.ops.some(
      (op) =>
        op.method === "eq" &&
        op.args[0] === "documents.source_type" &&
        op.args[1] === "note",
    ),
  );
  assert.deepEqual(
    defaultMock.ops.find((op) => op.method === "limit")?.args,
    [51],
  );

  // Invalid, duplicate, excessively long, and unexpected query params fail with 400 without touching DB
  const badMock = createMockContext();
  mockAuthContext = badMock.context;

  const badUrls = [
    "http://localhost/api/notes?limit=0",
    "http://localhost/api/notes?limit=101",
    "http://localhost/api/notes?limit=abc",
    "http://localhost/api/notes?pinned=maybe",
    "http://localhost/api/notes?limit=10&limit=20",
    "http://localhost/api/notes?tag=a&tag=b",
    "http://localhost/api/notes?userId=other",
    `http://localhost/api/notes?query=${"q".repeat(201)}`,
    `http://localhost/api/notes?query=${encodeURIComponent(" ".repeat(1200))}`,
    `http://localhost/api/notes?tag=${"t".repeat(33)}`,
  ];

  for (const url of badUrls) {
    const res = await notesCollectionRoute.GET(new NextRequest(url));
    assert.equal(res.status, 400, `Expected 400 for ${url}`);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(
      ((await res.json()) as { code: string }).code,
      "INVALID_REQUEST",
    );
  }
  assert.equal(badMock.ops.length, 0);

  // Postgres timeout maps to 504 TIMEOUT without leaking SQL internals
  const timeoutMock = createMockContext({
    selectResult: {
      data: null,
      error: { code: "57014", message: "canceling statement due to statement timeout" },
    },
  });
  mockAuthContext = timeoutMock.context;
  const timeoutRes = await notesCollectionRoute.GET(
    new NextRequest("http://localhost/api/notes"),
  );
  assert.equal(timeoutRes.status, 504);
  assert.equal(timeoutRes.headers.get("Cache-Control"), "no-store");
  assert.equal(((await timeoutRes.json()) as { code: string }).code, "TIMEOUT");

  // Unexpected DB failure is sanitized into 500 NOTE_FAILED
  const listDbErrMock = createMockContext({
    selectResult: {
      data: null,
      error: { code: "42P01", message: "secret_list_relation_missing" },
    },
  });
  mockAuthContext = listDbErrMock.context;
  const listDbErrRes = await notesCollectionRoute.GET(
    new NextRequest("http://localhost/api/notes"),
  );
  assert.equal(listDbErrRes.status, 500);
  assert.equal(listDbErrRes.headers.get("Cache-Control"), "no-store");
  const listDbErrBody = (await listDbErrRes.json()) as {
    code: string;
    error: string;
  };
  assert.equal(listDbErrBody.code, "NOTE_FAILED");
  assert.equal(listDbErrBody.error.includes("secret_list_relation"), false);
});

test("POST /api/notes creates drafts & populated notes, rejects malformed bodies, and sanitizes DB errors", async () => {
  const draftMock = createMockContext({
    rpcHandler: async () => ({
      data: [
        makeNoteRpcRow({
          title: "Untitled Note",
          content: "",
          tags: [],
        }),
      ],
      error: null,
    }),
  });
  mockAuthContext = draftMock.context;

  const draftRes = await notesCollectionRoute.POST(
    new NextRequest("http://localhost/api/notes", {
      method: "POST",
      body: "",
    }),
  );
  assert.equal(draftRes.status, 201);
  assert.equal(draftRes.headers.get("Cache-Control"), "no-store");
  const draftPayload = (await draftRes.json()) as {
    note: { title: string; indexingState: string };
  };
  assert.equal(draftPayload.note.title, "Untitled Note");
  assert.equal(draftPayload.note.indexingState, "empty");

  const createMock = createMockContext({
    rpcHandler: async () => ({ data: [makeNoteRpcRow()], error: null }),
  });
  mockAuthContext = createMock.context;

  const createdRes = await notesCollectionRoute.POST(
    new NextRequest("http://localhost/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "API Route Test Note",
        content: "# Architecture\n\nRoute handler verified.",
        tags: ["API", "notes"],
        isPinned: false,
      }),
    }),
  );
  assert.equal(createdRes.status, 201);
  assert.equal(createMock.rpcCalls[0]?.fn, "create_note");

  // Malformed JSON, non-object JSON, unsupported fields, and oversized bodies fail before RPC
  const guardMock = createMockContext();
  mockAuthContext = guardMock.context;

  for (const invalidBody of [
    "{bad",
    "[]",
    "null",
    '"string"',
    "123",
    JSON.stringify({ title: "   " }),
    JSON.stringify({ title: "Valid", userId: "victim-id" }),
    JSON.stringify({ title: "Valid", pinned: true }),
  ]) {
    const res = await notesCollectionRoute.POST(
      new NextRequest("http://localhost/api/notes", {
        method: "POST",
        body: invalidBody,
      }),
    );
    assert.equal(res.status, 400);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(
      ((await res.json()) as { code: string }).code,
      "INVALID_REQUEST",
    );
  }

  // Oversized POST body (by Content-Length and by streamed bytes) returns 413 PAYLOAD_TOO_LARGE
  const headerOversizedRes = await notesCollectionRoute.POST(
    new NextRequest("http://localhost/api/notes", {
      method: "POST",
      headers: { "Content-Length": "600000" },
      body: JSON.stringify({ title: "Header oversized" }),
    }),
  );
  assert.equal(headerOversizedRes.status, 413);
  assert.equal(headerOversizedRes.headers.get("Cache-Control"), "no-store");
  assert.equal(
    ((await headerOversizedRes.json()) as { code: string }).code,
    "PAYLOAD_TOO_LARGE",
  );

  const streamOversizedRes = await notesCollectionRoute.POST(
    new NextRequest("http://localhost/api/notes", {
      method: "POST",
      body: JSON.stringify({ content: "x".repeat(530_000) }),
    }),
  );
  assert.equal(streamOversizedRes.status, 413);
  assert.equal(streamOversizedRes.headers.get("Cache-Control"), "no-store");
  assert.equal(
    ((await streamOversizedRes.json()) as { code: string }).code,
    "PAYLOAD_TOO_LARGE",
  );
  assert.equal(guardMock.rpcCalls.length, 0);

  // Valid Unicode Markdown payload split across UTF-8 stream chunks near 200 KB succeeds
  const unicodeContent = "Notes — 🚀 résumé 日本語\n".repeat(4_000);
  const chunkedUnicodeJson = JSON.stringify({
    title: "Unicode Stream Note",
    content: unicodeContent,
  });
  const encodedUnicode = new TextEncoder().encode(chunkedUnicodeJson);
  const splitPoint = Math.floor(encodedUnicode.length / 2) + 1;
  const chunkedStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encodedUnicode.slice(0, splitPoint));
      controller.enqueue(encodedUnicode.slice(splitPoint));
      controller.close();
    },
  });
  const unicodeMock = createMockContext({
    rpcHandler: async () => ({
      data: [
        makeNoteRpcRow({
          title: "Unicode Stream Note",
          content: unicodeContent,
        }),
      ],
      error: null,
    }),
  });
  mockAuthContext = unicodeMock.context;
  const unicodeRes = await notesCollectionRoute.POST(
    new NextRequest("http://localhost/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: chunkedStream,
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1]),
  );
  assert.equal(unicodeRes.status, 201);
  assert.equal(unicodeMock.rpcCalls[0]?.args.p_content, unicodeContent);

  // SQL internal errors are never leaked
  const dbErrMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: { code: "42P01", message: 'relation "secret_notes" missing' },
    }),
  });
  mockAuthContext = dbErrMock.context;
  const dbErrRes = await notesCollectionRoute.POST(
    new NextRequest("http://localhost/api/notes", {
      method: "POST",
      body: JSON.stringify({ title: "Valid" }),
    }),
  );
  assert.equal(dbErrRes.status, 500);
  assert.equal(dbErrRes.headers.get("Cache-Control"), "no-store");
  const dbErrPayload = (await dbErrRes.json()) as { code: string; error: string };
  assert.equal(dbErrPayload.code, "NOTE_FAILED");
  assert.equal(dbErrPayload.error.includes("secret_notes"), false);
});

test("GET, PATCH, and DELETE /api/notes/[id] validate IDs, enforce ownership/conflicts, and preserve headers", async () => {
  // GET /api/notes/[id]
  const getMock = createMockContext({
    selectResult: { data: makeNoteJoinedRow(), error: null },
  });
  mockAuthContext = getMock.context;

  const getOkRes = await notesItemRoute.GET(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`),
    makeRouteContext(TEST_NOTE_ID.toUpperCase()),
  );
  assert.equal(getOkRes.status, 200);
  assert.equal(getOkRes.headers.get("Cache-Control"), "no-store");
  assert.equal(
    ((await getOkRes.json()) as { note: { id: string } }).note.id,
    TEST_NOTE_ID,
  );

  const missingMock = createMockContext({
    selectResult: { data: null, error: null },
  });
  mockAuthContext = missingMock.context;
  const getMissingRes = await notesItemRoute.GET(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(getMissingRes.status, 404);
  assert.equal(((await getMissingRes.json()) as { code: string }).code, "NOT_FOUND");

  const getBadIdRes = await notesItemRoute.GET(
    new NextRequest("http://localhost/api/notes/not-a-uuid"),
    makeRouteContext("not-a-uuid"),
  );
  assert.equal(getBadIdRes.status, 400);

  // PATCH /api/notes/[id]
  const patchMock = createMockContext({
    rpcHandler: async () => ({
      data: [
        makeNoteRpcRow({
          is_pinned: true,
          content_version: 3,
          embedding_status: "ready",
          chunk_count: 4,
          embedded_at: "2026-12-15T12:10:00Z",
        }),
      ],
      error: null,
    }),
  });
  mockAuthContext = patchMock.context;

  const patchOkRes = await notesItemRoute.PATCH(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "PATCH",
      body: JSON.stringify({ isPinned: true, expectedContentVersion: 3 }),
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(patchOkRes.status, 200);
  assert.equal(patchOkRes.headers.get("Cache-Control"), "no-store");
  const patchPayload = (await patchOkRes.json()) as {
    note: { isPinned: boolean; contentVersion: number; embeddingStatus: string };
  };
  assert.equal(patchPayload.note.isPinned, true);
  assert.equal(patchPayload.note.contentVersion, 3);
  assert.equal(patchPayload.note.embeddingStatus, "ready");

  const emptyPatchBodyRes = await notesItemRoute.PATCH(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "PATCH",
      body: "",
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(emptyPatchBodyRes.status, 400);

  const emptyFieldsPatchRes = await notesItemRoute.PATCH(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedContentVersion: 3 }),
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(emptyFieldsPatchRes.status, 400);
  assert.equal(emptyFieldsPatchRes.headers.get("Cache-Control"), "no-store");

  // Unsupported PATCH field & oversized PATCH body fail cleanly
  const unsupportedPatchRes = await notesItemRoute.PATCH(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "PATCH",
      body: JSON.stringify({ title: "Valid", extraField: true }),
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(unsupportedPatchRes.status, 400);
  assert.equal(unsupportedPatchRes.headers.get("Cache-Control"), "no-store");

  const oversizedPatchRes = await notesItemRoute.PATCH(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "PATCH",
      body: JSON.stringify({ content: "z".repeat(530_000) }),
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(oversizedPatchRes.status, 413);
  assert.equal(oversizedPatchRes.headers.get("Cache-Control"), "no-store");
  assert.equal(
    ((await oversizedPatchRes.json()) as { code: string }).code,
    "PAYLOAD_TOO_LARGE",
  );

  // Single-field and multi-field PATCH updates forward exact RPC parameters
  const singleFieldPatchMock = createMockContext({
    rpcHandler: async () => ({
      data: [makeNoteRpcRow({ title: "Renamed Title", content_version: 2 })],
      error: null,
    }),
  });
  mockAuthContext = singleFieldPatchMock.context;
  const titlePatchRes = await notesItemRoute.PATCH(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "PATCH",
      body: JSON.stringify({ title: "Renamed Title" }),
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(titlePatchRes.status, 200);
  assert.deepEqual(singleFieldPatchMock.rpcCalls[0]?.args, {
    p_note_id: TEST_NOTE_ID,
    p_title: "Renamed Title",
    p_content: null,
    p_tags: null,
    p_is_pinned: null,
    p_expected_content_version: null,
  });

  const multiFieldPatchMock = createMockContext({
    rpcHandler: async () => ({
      data: [
        makeNoteRpcRow({
          title: "Multi Title",
          content: "Multi Body",
          tags: ["v2"],
          is_pinned: true,
          content_version: 3,
        }),
      ],
      error: null,
    }),
  });
  mockAuthContext = multiFieldPatchMock.context;
  const multiPatchRes = await notesItemRoute.PATCH(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: "Multi Title",
        content: "Multi Body",
        tags: ["V2"],
        isPinned: true,
        expectedContentVersion: 2,
      }),
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(multiPatchRes.status, 200);
  assert.deepEqual(multiFieldPatchMock.rpcCalls[0]?.args, {
    p_note_id: TEST_NOTE_ID,
    p_title: "Multi Title",
    p_content: "Multi Body",
    p_tags: ["v2"],
    p_is_pinned: true,
    p_expected_content_version: 2,
  });

  // Missing / other-user note on PATCH returns 404 NOT_FOUND
  const patchMissingMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: { code: "P0002", message: "Note not found." },
    }),
  });
  mockAuthContext = patchMissingMock.context;
  const patchMissingRes = await notesItemRoute.PATCH(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "PATCH",
      body: JSON.stringify({ title: "Inaccessible" }),
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(patchMissingRes.status, 404);
  assert.equal(patchMissingRes.headers.get("Cache-Control"), "no-store");
  assert.equal(
    ((await patchMissingRes.json()) as { code: string }).code,
    "NOT_FOUND",
  );

  const conflictMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: { code: "40001", message: "Note has been modified concurrently." },
    }),
  });
  mockAuthContext = conflictMock.context;

  const conflictRes = await notesItemRoute.PATCH(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "PATCH",
      body: JSON.stringify({ content: "New", expectedContentVersion: 2 }),
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(conflictRes.status, 409);
  assert.equal(conflictRes.headers.get("Cache-Control"), "no-store");
  assert.equal(
    ((await conflictRes.json()) as { code: string }).code,
    "VERSION_CONFLICT",
  );

  // DELETE /api/notes/[id]
  const deleteMock = createMockContext({
    rpcHandler: async () => ({ data: null, error: null }),
  });
  mockAuthContext = deleteMock.context;

  const deleteOkRes = await notesItemRoute.DELETE(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "DELETE",
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(deleteOkRes.status, 200);
  assert.equal(deleteOkRes.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await deleteOkRes.json(), { deletedId: TEST_NOTE_ID });

  const deleteBadIdRes = await notesItemRoute.DELETE(
    new NextRequest("http://localhost/api/notes/bad-uuid", {
      method: "DELETE",
    }),
    makeRouteContext("bad-uuid"),
  );
  assert.equal(deleteBadIdRes.status, 400);

  const deleteMissingMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: { code: "P0002", message: "Note not found." },
    }),
  });
  mockAuthContext = deleteMissingMock.context;

  const deleteMissingRes = await notesItemRoute.DELETE(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "DELETE",
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(deleteMissingRes.status, 404);
  assert.equal(deleteMissingRes.headers.get("Cache-Control"), "no-store");
  assert.equal(
    ((await deleteMissingRes.json()) as { code: string }).code,
    "NOT_FOUND",
  );

  // RLS denial (42501) on DELETE returns 401 UNAUTHORIZED
  const deleteUnauthorizedMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: { code: "42501", message: "Authentication required." },
    }),
  });
  mockAuthContext = deleteUnauthorizedMock.context;
  const deleteUnauthorizedRes = await notesItemRoute.DELETE(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}`, {
      method: "DELETE",
    }),
    makeRouteContext(TEST_NOTE_ID),
  );
  assert.equal(deleteUnauthorizedRes.status, 401);
  assert.equal(
    deleteUnauthorizedRes.headers.get("Cache-Control"),
    "no-store",
  );
  assert.equal(
    ((await deleteUnauthorizedRes.json()) as { code: string }).code,
    "UNAUTHORIZED",
  );
});
