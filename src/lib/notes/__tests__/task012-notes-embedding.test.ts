import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { GEMINI_EMBEDDING_DIMENSIONS } from "../../gemini/constants";
import { GeminiEmbeddingError } from "../../gemini/validation";
import type { AuthenticatedNoteContext } from "../../../services/notes/queries";
import type { NoteJoinedRow } from "../../../types/notes";
import { parseClaimNoteEmbeddingRpcRow } from "../rpc";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_NOTE_ID = "22222222-2222-4222-8222-222222222222";
const TEST_DOC_ID = "33333333-3333-4333-8333-333333333333";
const TEST_ATTEMPT_ID = "44444444-4444-4444-8444-444444444444";

if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
}
if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key";
}

let mockAuthContext: AuthenticatedNoteContext | null = null;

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
const { embedUserNote } = require("../../../services/notes/embedding.ts") as typeof import("../../../services/notes/embedding");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const embedRoute = require("../../../app/api/notes/[id]/embed/route.ts") as typeof import("../../../app/api/notes/[id]/embed/route");

function makeUnitVector(): number[] {
  const vec = new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(0);
  vec[0] = 1;
  return vec;
}

function makeNoteJoinedRow(
  overrides: Partial<NoteJoinedRow> = {},
): NoteJoinedRow {
  return {
    id: TEST_NOTE_ID,
    user_id: TEST_USER_ID,
    document_id: TEST_DOC_ID,
    title: "Distributed Consensus Notes",
    content: "# Raft\n\nLeaders replicate log entries sequentially.",
    tags: ["distributed-systems"],
    is_pinned: false,
    content_version: 2,
    content_hash: "pg-hash-v2",
    created_at: "2026-12-19T09:00:00Z",
    updated_at: "2026-12-19T09:05:00Z",
    documents: {
      source_type: "note",
      embedding_status: "pending",
      embedding_error: null,
      chunk_count: null,
      embedded_at: null,
    },
    ...overrides,
  };
}

interface MockConfig {
  readonly selectResults?: readonly {
    readonly data: unknown;
    readonly error: { code?: string; message?: string } | null;
  }[];
  readonly rpcHandler?: (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{
    data: unknown;
    error: { code?: string; message?: string } | null;
  }>;
}

function createMockContext(config: MockConfig = {}) {
  const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
  let selectIndex = 0;

  const nextResult = () => {
    const results = config.selectResults ?? [{ data: null, error: null }];
    const picked = results[Math.min(selectIndex, results.length - 1)]!;
    selectIndex += 1;
    return picked;
  };

  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => nextResult(),
  };

  const context = {
    supabase: {
      from: () => builder,
      rpc: async (fn: string, args: Record<string, unknown>) => {
        rpcCalls.push({ fn, args });
        if (config.rpcHandler) {
          return config.rpcHandler(fn, args);
        }
        return { data: null, error: null };
      },
    },
    user: { id: TEST_USER_ID },
  } as unknown as AuthenticatedNoteContext;

  return { context, rpcCalls };
}

test("parseClaimNoteEmbeddingRpcRow validates claim RPC outputs strictly", () => {
  assert.deepEqual(
    parseClaimNoteEmbeddingRpcRow([
      {
        attempt_id: TEST_ATTEMPT_ID,
        already_ready: false,
        document_id: TEST_DOC_ID,
        content_version: 2,
        content_hash: "pg-hash",
      },
    ]),
    {
      attempt_id: TEST_ATTEMPT_ID,
      already_ready: false,
      document_id: TEST_DOC_ID,
      content_version: 2,
      content_hash: "pg-hash",
    },
  );

  assert.equal(
    parseClaimNoteEmbeddingRpcRow({
      attempt_id: null,
      already_ready: true,
      document_id: TEST_DOC_ID,
      content_version: 2,
      content_hash: "pg-hash",
    })?.already_ready,
    true,
  );

  assert.equal(parseClaimNoteEmbeddingRpcRow([]), null);
  assert.equal(
    parseClaimNoteEmbeddingRpcRow({
      attempt_id: "not-uuid",
      already_ready: false,
      document_id: TEST_DOC_ID,
      content_version: 2,
      content_hash: "pg-hash",
    }),
    null,
  );
  assert.equal(
    parseClaimNoteEmbeddingRpcRow({
      attempt_id: null,
      already_ready: false,
      document_id: TEST_DOC_ID,
      content_version: 2,
      content_hash: "pg-hash",
    }),
    null,
  );
});

test("POST /api/notes/[id]/embed validates auth, body, and UUID before indexing", async () => {
  mockAuthContext = null;
  const unauthRes = await embedRoute.POST(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}/embed`, {
      method: "POST",
      body: "{bad",
    }),
    { params: Promise.resolve({ id: TEST_NOTE_ID }) },
  );
  assert.equal(unauthRes.status, 401);
  assert.equal(unauthRes.headers.get("Cache-Control"), "no-store");

  const mock = createMockContext();
  mockAuthContext = mock.context;

  const badKeyRes = await embedRoute.POST(
    new NextRequest(`http://localhost/api/notes/${TEST_NOTE_ID}/embed`, {
      method: "POST",
      body: JSON.stringify({ unsupportedKey: true }),
    }),
    { params: Promise.resolve({ id: TEST_NOTE_ID }) },
  );
  assert.equal(badKeyRes.status, 400);
  assert.equal(badKeyRes.headers.get("Cache-Control"), "no-store");

  const badIdRes = await embedRoute.POST(
    new NextRequest("http://localhost/api/notes/bad-uuid/embed", {
      method: "POST",
      body: "",
    }),
    { params: Promise.resolve({ id: "bad-uuid" }) },
  );
  assert.equal(badIdRes.status, 400);
  assert.equal(mock.rpcCalls.length, 0);
});

test("embedUserNote enforces ownership, empty drafts, version checks, idempotent ready, and atomic publish", async () => {
  // Missing / non-owned note -> 404 NOT_FOUND
  const missingMock = createMockContext({
    selectResults: [{ data: null, error: null }],
  });
  const missingRes = await embedUserNote(
    TEST_NOTE_ID,
    {},
    { context: missingMock.context },
  );
  assert.equal(missingRes.ok, false);
  if (!missingRes.ok) {
    assert.equal(missingRes.status, 404);
    assert.equal(missingRes.code, "NOT_FOUND");
  }

  // Empty draft note -> 422 EMPTY_NOTE without calling claim_note_embedding
  const emptyMock = createMockContext({
    selectResults: [
      { data: makeNoteJoinedRow({ content: "   \n  " }), error: null },
    ],
  });
  const emptyRes = await embedUserNote(
    TEST_NOTE_ID,
    {},
    { context: emptyMock.context },
  );
  assert.equal(emptyRes.ok, false);
  if (!emptyRes.ok) {
    assert.equal(emptyRes.status, 422);
    assert.equal(emptyRes.code, "EMPTY_NOTE");
  }
  assert.equal(emptyMock.rpcCalls.length, 0);

  // Version mismatch -> 409 VERSION_CONFLICT before claiming
  const staleVersionMock = createMockContext({
    selectResults: [{ data: makeNoteJoinedRow({ content_version: 5 }), error: null }],
  });
  const staleVersionRes = await embedUserNote(
    TEST_NOTE_ID,
    { expectedContentVersion: 4 },
    { context: staleVersionMock.context },
  );
  assert.equal(staleVersionRes.ok, false);
  if (!staleVersionRes.ok) {
    assert.equal(staleVersionRes.status, 409);
    assert.equal(staleVersionRes.code, "VERSION_CONFLICT");
  }
  assert.equal(staleVersionMock.rpcCalls.length, 0);

  // Idempotent already_ready -> skips Gemini embeddings cleanly
  let embedderCalled = false;
  const readyMock = createMockContext({
    selectResults: [
      {
        data: makeNoteJoinedRow({
          documents: {
            source_type: "note",
            embedding_status: "ready",
            embedding_error: null,
            chunk_count: 1,
            embedded_at: "2026-12-19T09:10:00Z",
          },
        }),
        error: null,
      },
    ],
    rpcHandler: async (fn) => {
      assert.equal(fn, "claim_note_embedding");
      return {
        data: [
          {
            attempt_id: null,
            already_ready: true,
            document_id: TEST_DOC_ID,
            content_version: 2,
            content_hash: "pg-hash-v2",
          },
        ],
        error: null,
      };
    },
  });
  const alreadyReadyRes = await embedUserNote(
    TEST_NOTE_ID,
    {},
    {
      context: readyMock.context,
      embedChunks: async () => {
        embedderCalled = true;
        return {
          vectors: [makeUnitVector()],
          model: "gemini-embedding-2",
          dimensions: 768,
        };
      },
    },
  );
  assert.equal(embedderCalled, false);
  assert.equal(alreadyReadyRes.ok, true);
  if (alreadyReadyRes.ok) {
    assert.equal(alreadyReadyRes.data.done, true);
    assert.equal(alreadyReadyRes.data.attemptId, null);
  }

  // Full claim -> embed -> atomic publish lifecycle
  const publishMock = createMockContext({
    selectResults: [
      { data: makeNoteJoinedRow(), error: null },
      {
        data: makeNoteJoinedRow({
          documents: {
            source_type: "note",
            embedding_status: "ready",
            embedding_error: null,
            chunk_count: 1,
            embedded_at: "2026-12-19T09:12:00Z",
          },
        }),
        error: null,
      },
    ],
    rpcHandler: async (fn, args) => {
      if (fn === "claim_note_embedding") {
        assert.equal(args.p_expected_content_version, 2);
        assert.equal(args.p_expected_content_hash, "pg-hash-v2");
        return {
          data: [
            {
              attempt_id: TEST_ATTEMPT_ID,
              already_ready: false,
              document_id: TEST_DOC_ID,
              content_version: 2,
              content_hash: "pg-hash-v2",
            },
          ],
          error: null,
        };
      }
      if (fn === "publish_note_chunks") {
        assert.equal(args.p_attempt_id, TEST_ATTEMPT_ID);
        assert.equal(args.p_expected_content_version, 2);
        assert.equal(args.p_expected_content_hash, "pg-hash-v2");
        return { data: 1, error: null };
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    },
  });

  const publishedRes = await embedUserNote(
    TEST_NOTE_ID,
    { expectedContentVersion: 2 },
    {
      context: publishMock.context,
      embedChunks: async (_title, chunks) => ({
        vectors: chunks.map(() => makeUnitVector()),
        model: "gemini-embedding-2",
        dimensions: 768,
      }),
    },
  );
  assert.equal(publishedRes.ok, true);
  if (publishedRes.ok) {
    assert.equal(publishedRes.data.note.indexingState, "ready");
    assert.equal(publishedRes.data.processedChunks, 1);
    assert.equal(publishedRes.data.dimensions, 768);
  }
  assert.deepEqual(
    publishMock.rpcCalls.map((c) => c.fn),
    ["claim_note_embedding", "publish_note_chunks"],
  );
});

test("embedUserNote handles stale publish conflict, concurrent lock, and Gemini failure/retry cleanly", async () => {
  // Concurrent lock (55P03) -> 409 EMBEDDING_IN_PROGRESS
  const lockedMock = createMockContext({
    selectResults: [{ data: makeNoteJoinedRow(), error: null }],
    rpcHandler: async () => ({
      data: null,
      error: { code: "55P03", message: "Note embedding is already in progress." },
    }),
  });
  const lockedRes = await embedUserNote(
    TEST_NOTE_ID,
    {},
    { context: lockedMock.context },
  );
  assert.equal(lockedRes.ok, false);
  if (!lockedRes.ok) {
    assert.equal(lockedRes.status, 409);
    assert.equal(lockedRes.code, "EMBEDDING_IN_PROGRESS");
  }

  // Gemini error triggers attempt-fenced fail_note_embedding and returns sanitized 429
  const failedMock = createMockContext({
    selectResults: [{ data: makeNoteJoinedRow(), error: null }],
    rpcHandler: async (fn, args) => {
      if (fn === "claim_note_embedding") {
        return {
          data: [
            {
              attempt_id: TEST_ATTEMPT_ID,
              already_ready: false,
              document_id: TEST_DOC_ID,
              content_version: 2,
              content_hash: "pg-hash-v2",
            },
          ],
          error: null,
        };
      }
      if (fn === "fail_note_embedding") {
        assert.equal(args.p_attempt_id, TEST_ATTEMPT_ID);
        return { data: null, error: null };
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    },
  });
  const failedRes = await embedUserNote(
    TEST_NOTE_ID,
    {},
    {
      context: failedMock.context,
      embedChunks: async () => {
        throw new GeminiEmbeddingError({
          code: "RATE_LIMITED",
          message: "Gemini rate limit reached.",
          retryable: true,
          httpStatus: 429,
        });
      },
    },
  );
  assert.equal(failedRes.ok, false);
  if (!failedRes.ok) {
    assert.equal(failedRes.status, 429);
    assert.equal(failedRes.code, "RATE_LIMITED");
  }
  assert.deepEqual(
    failedMock.rpcCalls.map((c) => c.fn),
    ["claim_note_embedding", "fail_note_embedding"],
  );

  // Stale publish (P0002 because user edited note mid-embedding) -> 409 VERSION_CONFLICT without fail_note_embedding
  const stalePublishMock = createMockContext({
    selectResults: [{ data: makeNoteJoinedRow(), error: null }],
    rpcHandler: async (fn) => {
      if (fn === "claim_note_embedding") {
        return {
          data: [
            {
              attempt_id: TEST_ATTEMPT_ID,
              already_ready: false,
              document_id: TEST_DOC_ID,
              content_version: 2,
              content_hash: "pg-hash-v2",
            },
          ],
          error: null,
        };
      }
      if (fn === "publish_note_chunks") {
        return {
          data: null,
          error: { code: "P0002", message: "Stale or invalid note embedding attempt." },
        };
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    },
  });
  const stalePublishRes = await embedUserNote(
    TEST_NOTE_ID,
    {},
    {
      context: stalePublishMock.context,
      embedChunks: async (_t, chunks) => ({
        vectors: chunks.map(() => makeUnitVector()),
        model: "gemini-embedding-2",
        dimensions: 768,
      }),
    },
  );
  assert.equal(stalePublishRes.ok, false);
  if (!stalePublishRes.ok) {
    assert.equal(stalePublishRes.status, 409);
    assert.equal(stalePublishRes.code, "VERSION_CONFLICT");
  }
  assert.deepEqual(
    stalePublishMock.rpcCalls.map((c) => c.fn),
    ["claim_note_embedding", "publish_note_chunks"],
  );
});
