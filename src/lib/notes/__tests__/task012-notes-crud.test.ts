import assert from "node:assert/strict";
import test from "node:test";
import {
  createUserNote,
  deleteUserNote,
  getUserNoteById,
  getUserNoteCount,
  listUserNotes,
  type AuthenticatedNoteContext,
  updateUserNote,
} from "../../../services/notes/queries";
import type { NoteJoinedRow, NoteRpcRow } from "../../../types/notes";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_NOTE_ID = "22222222-2222-4222-8222-222222222222";
const TEST_DOC_ID = "33333333-3333-4333-8333-333333333333";

interface RecordedQueryOp {
  readonly method: string;
  readonly args: readonly unknown[];
}

interface MockSupabaseConfig {
  readonly selectResult?: {
    readonly data: unknown;
    readonly error: { code?: string; message?: string } | null;
    readonly count?: number | null;
  };
  readonly selectError?: Error;
  readonly throwFromError?: Error;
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
    title: "Architecture Decisions",
    content: "# Notes\n\nInitial draft body.",
    tags: ["architecture", "rag"],
    is_pinned: false,
    content_version: 1,
    content_hash: "pg-sha256-hash",
    embedding_status: "pending",
    embedding_error: null,
    chunk_count: null,
    embedded_at: null,
    created_at: "2026-12-15T10:00:00Z",
    updated_at: "2026-12-15T10:00:00Z",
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
    title: "Architecture Decisions",
    content: "# Notes\n\nIndexed content.",
    tags: ["architecture"],
    is_pinned: true,
    content_version: 2,
    content_hash: "pg-sha256-hash-v2",
    created_at: "2026-12-15T10:00:00Z",
    updated_at: "2026-12-15T10:05:00Z",
    documents: {
      source_type: "note",
      embedding_status: "ready",
      embedding_error: null,
      chunk_count: 3,
      embedded_at: "2026-12-15T10:06:00Z",
    },
    ...overrides,
  };
}

function createMockContext(config: MockSupabaseConfig = {}) {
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
      if (config.selectError) {
        throw config.selectError;
      }
      return result;
    },
    maybeSingle: async () => {
      ops.push({ method: "maybeSingle", args: [] });
      if (config.selectError) {
        throw config.selectError;
      }
      return result;
    },
    then: (
      onFulfilled?: (val: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) =>
      (config.selectError
        ? Promise.reject(config.selectError)
        : Promise.resolve(result)
      ).then(onFulfilled, onRejected),
  };

  const supabase = {
    from: (table: string) => {
      ops.push({ method: "from", args: [table] });
      if (config.throwFromError) {
        throw config.throwFromError;
      }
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

test("listUserNotes enforces ownership, applies literal PostgREST search & filters, and computes hasMore", async () => {
  const row1 = makeNoteJoinedRow({ id: TEST_NOTE_ID });
  const row2 = makeNoteJoinedRow({
    id: "44444444-4444-4444-8444-444444444444",
    is_pinned: false,
  });
  const row3 = makeNoteJoinedRow({
    id: "55555555-5555-4555-8555-555555555555",
    is_pinned: false,
  });

  const { context, ops } = createMockContext({
    selectResult: { data: [row1, row2, row3], error: null },
  });

  const result = await listUserNotes(
    {
      query: '  foo*bar,title.eq."x"%_  ',
      tag: "  Architecture ",
      pinned: "true",
      limit: 2,
    },
    { context },
  );

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.limit, 2);
    assert.equal(result.data.hasMore, true);
    assert.equal(result.data.notes.length, 2);
    assert.equal(result.data.notes[0]?.indexingState, "ready");
  }

  assert.deepEqual(ops[0], { method: "from", args: ["notes"] });
  assert.ok(
    ops.some(
      (op) =>
        op.method === "eq" &&
        op.args[0] === "user_id" &&
        op.args[1] === TEST_USER_ID,
    ),
  );
  assert.ok(
    ops.some(
      (op) =>
        op.method === "eq" &&
        op.args[0] === "documents.source_type" &&
        op.args[1] === "note",
    ),
  );
  assert.ok(
    ops.some(
      (op) =>
        op.method === "contains" &&
        op.args[0] === "tags" &&
        JSON.stringify(op.args[1]) === '["architecture"]',
    ),
  );
  assert.ok(
    ops.some(
      (op) =>
        op.method === "eq" &&
        op.args[0] === "is_pinned" &&
        op.args[1] === true,
    ),
  );

  const orOp = ops.find((op) => op.method === "or");
  assert.ok(orOp);
  assert.equal(
    orOp.args[0],
    'title.ilike."%foo\\*bar\\,title\\.eq\\.\\"x\\"\\%\\_%",content.ilike."%foo\\*bar\\,title\\.eq\\.\\"x\\"\\%\\_%"',
  );

  const limitOp = ops.find((op) => op.method === "limit");
  assert.deepEqual(limitOp?.args, [3]);

  // No overflow sets hasMore: false cleanly
  const singlePage = createMockContext({
    selectResult: { data: [row1], error: null },
  });
  const singleRes = await listUserNotes({ limit: 10 }, { context: singlePage.context });
  assert.equal(singleRes.ok, true);
  if (singleRes.ok) {
    assert.equal(singleRes.data.hasMore, false);
    assert.equal(singleRes.data.notes.length, 1);
  }
});

test("getUserNoteById normalizes UUID, enforces ownership/missing errors, and returns NoteRecord", async () => {
  const { context, ops } = createMockContext({
    selectResult: { data: makeNoteJoinedRow(), error: null },
  });

  const found = await getUserNoteById(TEST_NOTE_ID.toUpperCase(), { context });
  assert.equal(found.ok, true);
  if (found.ok) {
    assert.equal(found.data.id, TEST_NOTE_ID);
    assert.equal(found.data.contentVersion, 2);
    assert.equal(found.data.embeddingStatus, "ready");
    assert.equal(found.data.chunkCount, 3);
  }
  assert.ok(
    ops.some(
      (op) =>
        op.method === "eq" &&
        op.args[0] === "id" &&
        op.args[1] === TEST_NOTE_ID,
    ),
  );

  // Missing or cross-user note returns 404 NOT_FOUND without leaking existence
  const missingMock = createMockContext({
    selectResult: { data: null, error: null },
  });
  const missing = await getUserNoteById(TEST_NOTE_ID, {
    context: missingMock.context,
  });
  assert.deepEqual(missing, {
    ok: false,
    status: 404,
    code: "NOT_FOUND",
    error: "Note not found.",
  });

  // Invalid UUID rejected before querying DB
  const badUuidMock = createMockContext();
  const invalidId = await getUserNoteById("not-a-uuid", {
    context: badUuidMock.context,
  });
  assert.equal(invalidId.ok, false);
  if (!invalidId.ok) {
    assert.equal(invalidId.status, 400);
    assert.equal(invalidId.code, "INVALID_REQUEST");
  }
  assert.equal(badUuidMock.ops.length, 0);
});

test("createUserNote handles drafts, safely unwraps array or object RPC returns, and rejects bad payloads", async () => {
  // PostgREST RETURNS TABLE returns a 1-item array
  const draftRow = makeNoteRpcRow({
    title: "Untitled Note",
    content: "",
    tags: [],
  });
  const arrayMock = createMockContext({
    rpcHandler: async () => ({ data: [draftRow], error: null }),
  });

  const createdDraft = await createUserNote({}, { context: arrayMock.context });
  assert.equal(createdDraft.ok, true);
  if (createdDraft.ok) {
    assert.equal(createdDraft.data.title, "Untitled Note");
    assert.equal(createdDraft.data.indexingState, "empty");
  }
  assert.equal(arrayMock.rpcCalls[0]?.fn, "create_note");
  assert.deepEqual(arrayMock.rpcCalls[0]?.args, {
    p_title: "Untitled Note",
    p_content: "",
    p_tags: [],
    p_is_pinned: false,
  });

  // Direct object RPC return also unwraps safely
  const objectMock = createMockContext({
    rpcHandler: async () => ({ data: makeNoteRpcRow(), error: null }),
  });
  const createdObj = await createUserNote(
    { title: "  My Note ", content: "Hello", tags: ["Tag1", "tag1"] },
    { context: objectMock.context },
  );
  assert.equal(createdObj.ok, true);
  if (createdObj.ok) {
    assert.equal(createdObj.data.indexingState, "pending");
  }

  // Empty, multi-row, and malformed RPC payloads fail gracefully with 500 NOTE_FAILED
  const malformedPayloads: readonly unknown[] = [
    [],
    [makeNoteRpcRow(), makeNoteRpcRow()],
    { ...makeNoteRpcRow(), is_pinned: "true" },
    { ...makeNoteRpcRow(), embedding_status: "invalid_state" },
    { ...makeNoteRpcRow(), chunk_count: 1.5 },
    { ...makeNoteRpcRow(), tags: ["valid", 123] },
    { ...makeNoteRpcRow(), id: "not-a-uuid" },
    { ...makeNoteRpcRow(), created_at: "not-a-date" },
  ];

  for (const payload of malformedPayloads) {
    const badRpcMock = createMockContext({
      rpcHandler: async () => ({ data: payload, error: null }),
    });
    const malformedRes = await createUserNote({}, { context: badRpcMock.context });
    assert.deepEqual(malformedRes, {
      ok: false,
      status: 500,
      code: "NOTE_FAILED",
      error: "Unexpected response while creating note.",
    });
  }

  // NUL validation rejects before RPC
  const badTitleMock = createMockContext();
  const nulRes = await createUserNote(
    { title: "Bad\u0000Title" },
    { context: badTitleMock.context },
  );
  assert.equal(nulRes.ok, false);
  if (!nulRes.ok) {
    assert.equal(nulRes.status, 400);
  }
  assert.equal(badUuidCallsZero(badTitleMock.rpcCalls), true);
});

function badUuidCallsZero(calls: readonly unknown[]): boolean {
  return calls.length === 0;
}

test("updateUserNote enforces expectedContentVersion, preserves indexing on metadata-only edits, and handles conflicts", async () => {
  // Metadata-only edit preserves content_version = 4 & embedding_status = 'ready'
  const metadataRow = makeNoteRpcRow({
    tags: ["pinned-ref"],
    is_pinned: true,
    content_version: 4,
    embedding_status: "ready",
    chunk_count: 5,
    embedded_at: "2026-12-15T10:10:00Z",
  });
  const metaMock = createMockContext({
    rpcHandler: async () => ({ data: [metadataRow], error: null }),
  });

  const metaRes = await updateUserNote(
    TEST_NOTE_ID,
    { tags: ["Pinned-Ref"], isPinned: true, expectedContentVersion: 4 },
    { context: metaMock.context },
  );
  assert.equal(metaRes.ok, true);
  if (metaRes.ok) {
    assert.equal(metaRes.data.contentVersion, 4);
    assert.equal(metaRes.data.embeddingStatus, "ready");
    assert.equal(metaRes.data.chunkCount, 5);
  }
  assert.deepEqual(metaMock.rpcCalls[0]?.args, {
    p_note_id: TEST_NOTE_ID,
    p_title: null,
    p_content: null,
    p_tags: ["pinned-ref"],
    p_is_pinned: true,
    p_expected_content_version: 4,
  });

  // Re-saving identical title & content preserves content_version & 'ready' indexing state
  const unchangedRow = makeNoteRpcRow({
    title: "Architecture Decisions",
    content: "# Notes\n\nIndexed content.",
    tags: ["architecture"],
    is_pinned: true,
    content_version: 4,
    content_hash: "pg-sha256-hash-v4",
    embedding_status: "ready",
    chunk_count: 5,
    embedded_at: "2026-12-15T10:10:00Z",
  });
  const unchangedMock = createMockContext({
    rpcHandler: async () => ({ data: [unchangedRow], error: null }),
  });
  const unchangedRes = await updateUserNote(
    TEST_NOTE_ID,
    {
      title: "Architecture Decisions",
      content: "# Notes\n\nIndexed content.",
      expectedContentVersion: 4,
    },
    { context: unchangedMock.context },
  );
  assert.equal(unchangedRes.ok, true);
  if (unchangedRes.ok) {
    assert.equal(unchangedRes.data.contentVersion, 4);
    assert.equal(unchangedRes.data.contentHash, "pg-sha256-hash-v4");
    assert.equal(unchangedRes.data.embeddingStatus, "ready");
    assert.equal(unchangedRes.data.chunkCount, 5);
  }
  assert.deepEqual(unchangedMock.rpcCalls[0]?.args, {
    p_note_id: TEST_NOTE_ID,
    p_title: "Architecture Decisions",
    p_content: "# Notes\n\nIndexed content.",
    p_tags: null,
    p_is_pinned: null,
    p_expected_content_version: 4,
  });

  // Update rejects multi-row or malformed RPC payloads cleanly
  const multiUpdateMock = createMockContext({
    rpcHandler: async () => ({ data: [metadataRow, metadataRow], error: null }),
  });
  const multiUpdateRes = await updateUserNote(
    TEST_NOTE_ID,
    { title: "Updated" },
    { context: multiUpdateMock.context },
  );
  assert.deepEqual(multiUpdateRes, {
    ok: false,
    status: 500,
    code: "NOTE_FAILED",
    error: "Unexpected response while updating note.",
  });

  // Optimistic concurrency conflict (SQLSTATE 40001) returns 409 VERSION_CONFLICT
  const conflictMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: { code: "40001", message: "Note has been modified concurrently." },
    }),
  });
  const conflictRes = await updateUserNote(
    TEST_NOTE_ID,
    { content: "Updated", expectedContentVersion: 1 },
    { context: conflictMock.context },
  );
  assert.equal(conflictRes.ok, false);
  if (!conflictRes.ok) {
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.code, "VERSION_CONFLICT");
  }

  // Ownership / missing record (P0002) returns 404 NOT_FOUND
  const notFoundMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: { code: "P0002", message: "Note not found." },
    }),
  });
  const notFoundRes = await updateUserNote(
    TEST_NOTE_ID,
    { title: "New Title" },
    { context: notFoundMock.context },
  );
  assert.equal(notFoundRes.ok, false);
  if (!notFoundRes.ok) {
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.code, "NOT_FOUND");
  }
});

test("deleteUserNote and auth/error boundaries enforce ownership, validation, and sanitized errors", async () => {
  const assertUnauthorized = (
    res:
      | Awaited<ReturnType<typeof getUserNoteById>>
      | Awaited<ReturnType<typeof listUserNotes>>
      | Awaited<ReturnType<typeof deleteUserNote>>
      | Awaited<ReturnType<typeof getUserNoteCount>>,
  ) => {
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 401);
      assert.equal(res.code, "UNAUTHORIZED");
    }
  };

  // Unauthenticated calls return 401 consistently across all CRUD & count helpers
  assertUnauthorized(await listUserNotes({}, { context: null }));
  assertUnauthorized(await getUserNoteById(TEST_NOTE_ID, { context: null }));
  assertUnauthorized(await createUserNote({}, { context: null }));
  assertUnauthorized(
    await updateUserNote(TEST_NOTE_ID, { title: "X" }, { context: null }),
  );
  assertUnauthorized(await deleteUserNote(TEST_NOTE_ID, { context: null }));
  assertUnauthorized(await getUserNoteCount({ context: null }));

  // Successful delete
  const deleteMock = createMockContext({
    rpcHandler: async () => ({ data: null, error: null }),
  });
  const deleted = await deleteUserNote(TEST_NOTE_ID.toUpperCase(), {
    context: deleteMock.context,
  });
  assert.deepEqual(deleted, { ok: true, data: { deletedId: TEST_NOTE_ID } });
  assert.equal(deleteMock.rpcCalls[0]?.fn, "delete_note");
  assert.deepEqual(deleteMock.rpcCalls[0]?.args, { p_note_id: TEST_NOTE_ID });

  // Ownership / RLS DB error (42501) returns 401 UNAUTHORIZED
  const rlsMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: { code: "42501", message: "Authentication required." },
    }),
  });
  const rlsRes = await deleteUserNote(TEST_NOTE_ID, { context: rlsMock.context });
  assert.equal(rlsRes.ok, false);
  if (!rlsRes.ok) {
    assert.equal(rlsRes.status, 401);
    assert.equal(rlsRes.code, "UNAUTHORIZED");
  }

  // Raw internal SQL error is never leaked in service response
  const rawSqlMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: {
        code: "42P01",
        message: 'relation "public.secret_internal_table" does not exist',
      },
    }),
  });
  const leakedCheck = await createUserNote(
    { title: "Safe" },
    { context: rawSqlMock.context },
  );
  assert.equal(leakedCheck.ok, false);
  if (!leakedCheck.ok) {
    assert.equal(leakedCheck.status, 500);
    assert.equal(leakedCheck.code, "NOTE_FAILED");
    assert.equal(leakedCheck.error.includes("secret_internal_table"), false);
  }

  // getUserNoteCount distinguishes valid 0 count from DB errors & null counts
  const zeroCountMock = createMockContext({
    selectResult: { data: null, error: null, count: 0 },
  });
  assert.deepEqual(
    await getUserNoteCount({ context: zeroCountMock.context }),
    { ok: true, data: 0 },
  );
  assert.deepEqual(zeroCountMock.ops, [
    { method: "from", args: ["notes"] },
    {
      method: "select",
      args: [
        "id, documents!notes_document_user_fkey!inner(source_type)",
        { count: "exact", head: true },
      ],
    },
    { method: "eq", args: ["user_id", TEST_USER_ID] },
    { method: "eq", args: ["documents.source_type", "note"] },
  ]);

  const countMock = createMockContext({
    selectResult: { data: null, error: null, count: 7 },
  });
  assert.deepEqual(
    await getUserNoteCount({ context: countMock.context }),
    { ok: true, data: 7 },
  );

  const countErrMock = createMockContext({
    selectResult: {
      data: null,
      error: { code: "42P01", message: "relation secret does not exist" },
      count: null,
    },
  });
  const countErrRes = await getUserNoteCount({ context: countErrMock.context });
  assert.equal(countErrRes.ok, false);
  if (!countErrRes.ok) {
    assert.equal(countErrRes.status, 500);
    assert.equal(countErrRes.code, "NOTE_FAILED");
    assert.equal(countErrRes.error.includes("secret"), false);
  }

  const nullCountMock = createMockContext({
    selectResult: { data: null, error: null, count: null },
  });
  assert.deepEqual(
    await getUserNoteCount({ context: nullCountMock.context }),
    {
      ok: false,
      status: 500,
      code: "NOTE_FAILED",
      error: "Unexpected response while counting notes.",
    },
  );
});

test("listUserNotes and getUserNoteById reject malformed joined rows while accepting valid single-element arrays", async () => {
  const validSingleArrayRow = {
    ...makeNoteJoinedRow(),
    documents: [
      {
        source_type: "note",
        embedding_status: "ready",
        embedding_error: null,
        chunk_count: 2,
        embedded_at: "2026-12-15T10:06:00Z",
      },
    ],
  };

  const singleArrayListMock = createMockContext({
    selectResult: { data: [validSingleArrayRow], error: null },
  });
  const validListRes = await listUserNotes(
    {},
    { context: singleArrayListMock.context },
  );
  assert.equal(validListRes.ok, true);

  const singleArrayGetMock = createMockContext({
    selectResult: { data: validSingleArrayRow, error: null },
  });
  const validGetRes = await getUserNoteById(TEST_NOTE_ID, {
    context: singleArrayGetMock.context,
  });
  assert.equal(validGetRes.ok, true);

  const malformedJoinedRows: unknown[] = [
    null,
    "not-an-object",
    { ...makeNoteJoinedRow(), documents: null },
    { ...makeNoteJoinedRow(), documents: [] },
    {
      ...makeNoteJoinedRow(),
      documents: [
        {
          source_type: "note",
          embedding_status: "ready",
          embedding_error: null,
          chunk_count: 1,
          embedded_at: null,
        },
        {
          source_type: "note",
          embedding_status: "ready",
          embedding_error: null,
          chunk_count: 1,
          embedded_at: null,
        },
      ],
    },
    {
      ...makeNoteJoinedRow(),
      documents: {
        source_type: "pdf",
        embedding_status: "ready",
        embedding_error: null,
        chunk_count: 1,
        embedded_at: null,
      },
    },
    {
      ...makeNoteJoinedRow(),
      documents: {
        source_type: "note",
        embedding_status: "unknown",
        embedding_error: null,
        chunk_count: 1,
        embedded_at: null,
      },
    },
    {
      ...makeNoteJoinedRow(),
      documents: {
        source_type: "note",
        embedding_status: "ready",
        embedding_error: null,
        chunk_count: -1,
        embedded_at: null,
      },
    },
    { ...makeNoteJoinedRow(), id: "not-a-uuid" },
    { ...makeNoteJoinedRow(), title: "   " },
    { ...makeNoteJoinedRow(), content_version: 0 },
    { ...makeNoteJoinedRow(), updated_at: "not-a-timestamp" },
  ];

  for (const badRow of malformedJoinedRows) {
    const listBadMock = createMockContext({
      selectResult: { data: [makeNoteJoinedRow(), badRow], error: null },
    });
    const listBadRes = await listUserNotes(
      {},
      { context: listBadMock.context },
    );
    assert.equal(listBadRes.ok, false);
    if (!listBadRes.ok) {
      assert.equal(listBadRes.status, 500);
      assert.equal(listBadRes.code, "NOTE_FAILED");
    }

    if (badRow !== null) {
      const getBadMock = createMockContext({
        selectResult: { data: badRow, error: null },
      });
      const getBadRes = await getUserNoteById(TEST_NOTE_ID, {
        context: getBadMock.context,
      });
      assert.equal(getBadRes.ok, false);
      if (!getBadRes.ok) {
        assert.equal(getBadRes.status, 500);
        assert.equal(getBadRes.code, "NOTE_FAILED");
      }
    }
  }
});

test("notes CRUD and count services catch unexpected thrown exceptions without leaking internals", async () => {
  const secretBoom = new Error(
    "ECONNREFUSED 10.0.0.42:5432 secret_internal_credentials",
  );

  const countThrowMock = createMockContext({ throwFromError: secretBoom });
  const countThrowRes = await getUserNoteCount({
    context: countThrowMock.context,
  });
  assert.equal(countThrowRes.ok, false);
  if (!countThrowRes.ok) {
    assert.equal(countThrowRes.status, 500);
    assert.equal(countThrowRes.code, "NOTE_FAILED");
    assert.equal(countThrowRes.error.includes("10.0.0.42"), false);
    assert.equal(
      countThrowRes.error.includes("secret_internal_credentials"),
      false,
    );
  }

  const listRejectMock = createMockContext({ selectError: secretBoom });
  const listRejectRes = await listUserNotes(
    {},
    { context: listRejectMock.context },
  );
  assert.equal(listRejectRes.ok, false);
  if (!listRejectRes.ok) {
    assert.equal(listRejectRes.status, 500);
    assert.equal(listRejectRes.code, "NOTE_FAILED");
    assert.equal(listRejectRes.error.includes("10.0.0.42"), false);
  }

  const getRejectMock = createMockContext({ selectError: secretBoom });
  const getRejectRes = await getUserNoteById(TEST_NOTE_ID, {
    context: getRejectMock.context,
  });
  assert.equal(getRejectRes.ok, false);
  if (!getRejectRes.ok) {
    assert.equal(getRejectRes.status, 500);
    assert.equal(getRejectRes.code, "NOTE_FAILED");
    assert.equal(
      getRejectRes.error.includes("secret_internal_credentials"),
      false,
    );
  }

  const rpcRejectMock = createMockContext({
    rpcHandler: async () => {
      throw secretBoom;
    },
  });

  const createThrowRes = await createUserNote(
    { title: "Throw test" },
    { context: rpcRejectMock.context },
  );
  assert.equal(createThrowRes.ok, false);
  if (!createThrowRes.ok) {
    assert.equal(createThrowRes.status, 500);
    assert.equal(createThrowRes.code, "NOTE_FAILED");
    assert.equal(createThrowRes.error.includes("ECONNREFUSED"), false);
  }

  const updateThrowRes = await updateUserNote(
    TEST_NOTE_ID,
    { title: "Updated" },
    { context: rpcRejectMock.context },
  );
  assert.equal(updateThrowRes.ok, false);
  if (!updateThrowRes.ok) {
    assert.equal(updateThrowRes.status, 500);
    assert.equal(updateThrowRes.code, "NOTE_FAILED");
    assert.equal(updateThrowRes.error.includes("ECONNREFUSED"), false);
  }

  const deleteThrowRes = await deleteUserNote(TEST_NOTE_ID, {
    context: rpcRejectMock.context,
  });
  assert.equal(deleteThrowRes.ok, false);
  if (!deleteThrowRes.ok) {
    assert.equal(deleteThrowRes.status, 500);
    assert.equal(deleteThrowRes.code, "NOTE_FAILED");
    assert.equal(deleteThrowRes.error.includes("ECONNREFUSED"), false);
  }
});

test("notes CRUD services validate malformed request shapes, bad IDs, and DB errors consistently", async () => {
  const noOpMock = createMockContext();

  // Non-object payloads return 400 INVALID_REQUEST rather than throwing 500
  const nullListRes = await listUserNotes(
    null as unknown as Record<string, unknown>,
    { context: noOpMock.context },
  );
  assert.equal(nullListRes.ok, false);
  if (!nullListRes.ok) {
    assert.equal(nullListRes.status, 400);
    assert.equal(nullListRes.code, "INVALID_REQUEST");
  }

  const arrayCreateRes = await createUserNote(
    [] as unknown as Record<string, unknown>,
    { context: noOpMock.context },
  );
  assert.equal(arrayCreateRes.ok, false);
  if (!arrayCreateRes.ok) {
    assert.equal(arrayCreateRes.status, 400);
    assert.equal(arrayCreateRes.code, "INVALID_REQUEST");
  }

  const nullUpdateRes = await updateUserNote(
    TEST_NOTE_ID,
    null as unknown as Record<string, unknown>,
    { context: noOpMock.context },
  );
  assert.equal(nullUpdateRes.ok, false);
  if (!nullUpdateRes.ok) {
    assert.equal(nullUpdateRes.status, 400);
    assert.equal(nullUpdateRes.code, "INVALID_REQUEST");
  }

  // Empty update with only expectedContentVersion rejects cleanly before RPC
  const emptyUpdateRes = await updateUserNote(
    TEST_NOTE_ID,
    { expectedContentVersion: 1 },
    { context: noOpMock.context },
  );
  assert.equal(emptyUpdateRes.ok, false);
  if (!emptyUpdateRes.ok) {
    assert.equal(emptyUpdateRes.status, 400);
    assert.equal(emptyUpdateRes.code, "INVALID_REQUEST");
  }

  // Invalid UUIDs on update & delete reject before calling RPC
  const badUpdateIdRes = await updateUserNote(
    "bad-id",
    { title: "Updated" },
    { context: noOpMock.context },
  );
  assert.equal(badUpdateIdRes.ok, false);
  if (!badUpdateIdRes.ok) {
    assert.equal(badUpdateIdRes.status, 400);
    assert.equal(badUpdateIdRes.code, "INVALID_REQUEST");
  }

  const badDeleteIdRes = await deleteUserNote("bad-id", {
    context: noOpMock.context,
  });
  assert.equal(badDeleteIdRes.ok, false);
  if (!badDeleteIdRes.ok) {
    assert.equal(badDeleteIdRes.status, 400);
    assert.equal(badDeleteIdRes.code, "INVALID_REQUEST");
  }
  assert.equal(noOpMock.ops.length, 0);
  assert.equal(noOpMock.rpcCalls.length, 0);

  // deleteUserNote maps missing/cross-user P0002 cleanly to 404 NOT_FOUND
  const deleteMissingMock = createMockContext({
    rpcHandler: async () => ({
      data: null,
      error: { code: "P0002", message: "Note not found." },
    }),
  });
  const deleteMissingRes = await deleteUserNote(TEST_NOTE_ID, {
    context: deleteMissingMock.context,
  });
  assert.deepEqual(deleteMissingRes, {
    ok: false,
    status: 404,
    code: "NOT_FOUND",
    error: "Note not found.",
  });

  // listUserNotes and getUserNoteById sanitize Postgres errors
  const dbErrMock = createMockContext({
    selectResult: {
      data: null,
      error: { code: "42P01", message: "internal_secret_schema_error" },
    },
  });
  const listErrRes = await listUserNotes({}, { context: dbErrMock.context });
  assert.equal(listErrRes.ok, false);
  if (!listErrRes.ok) {
    assert.equal(listErrRes.status, 500);
    assert.equal(listErrRes.code, "NOTE_FAILED");
    assert.equal(listErrRes.error.includes("internal_secret"), false);
  }

  const getErrRes = await getUserNoteById(TEST_NOTE_ID, {
    context: dbErrMock.context,
  });
  assert.equal(getErrRes.ok, false);
  if (!getErrRes.ok) {
    assert.equal(getErrRes.status, 500);
    assert.equal(getErrRes.code, "NOTE_FAILED");
    assert.equal(getErrRes.error.includes("internal_secret"), false);
  }
});
