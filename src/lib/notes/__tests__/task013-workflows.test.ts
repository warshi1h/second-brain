import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import type { NoteRecord } from "../../../types/notes";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_CONV_ID = "22222222-2222-4222-8222-222222222222";
const TEST_DOC_ID = "33333333-3333-4333-8333-333333333333";
const TEST_NOTE_ID = "44444444-4444-4444-8444-444444444444";

if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
}
if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key";
}
if (!process.env.GEMINI_API_KEY) {
  process.env.GEMINI_API_KEY = "test_gemini_key_unit_only";
}

interface MockConversationState {
  user: { id: string; email: string } | null;
  conversationRow: Record<string, unknown> | null;
  messageRows: Array<Record<string, unknown>>;
  sourceRows: Array<Record<string, unknown>>;
  searchMatches: Array<Record<string, unknown>>;
  generateCalls: number;
}

const mockState: MockConversationState = {
  user: null,
  conversationRow: null,
  messageRows: [],
  sourceRows: [],
  searchMatches: [],
  generateCalls: 0,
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
    return path.resolve(process.cwd(), "src/types/chat.ts");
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
        countTokens: async () => ({ totalTokens: 8 }),
        embedContent: async () => ({
          embeddings: [
            {
              values: Array.from({ length: 768 }, (_, idx) =>
                idx === 0 ? 1 : 0,
              ),
            },
          ],
        }),
        generateContent: async () => {
          mockState.generateCalls += 1;
          return {
            text: "Raft is covered in your PDF [1] and personal note [2].",
            candidates: [{ finishReason: "STOP" }],
          };
        },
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
          mockState.user
            ? { data: { user: mockState.user }, error: null }
            : { data: { user: null }, error: null },
      },
      rpc: async (fn: string) => {
        if (fn === "match_document_chunks") {
          return { data: mockState.searchMatches, error: null };
        }
        return { data: null, error: null };
      },
      from: (table: string) => {
        const makeResult = () => {
          if (table === "conversations") {
            return {
              data: mockState.conversationRow ? [mockState.conversationRow] : [],
              error: null,
            };
          }
          if (table === "messages") {
            return { data: mockState.messageRows, error: null };
          }
          if (table === "message_sources") {
            return { data: mockState.sourceRows, error: null };
          }
          return { data: [], error: null };
        };
        const builder = {
          select: () => builder,
          eq: () => builder,
          in: () => builder,
          order: () => builder,
          limit: () => builder,
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => ({
                data: {
                  id:
                    table === "conversations"
                      ? TEST_CONV_ID
                      : crypto.randomUUID(),
                  user_id: TEST_USER_ID,
                  title: payload.title ?? "Conversation",
                  conversation_id: payload.conversation_id ?? TEST_CONV_ID,
                  role: payload.role ?? "user",
                  content: payload.content ?? "",
                  created_at: payload.created_at ?? "2026-12-21T10:00:00Z",
                  updated_at: "2026-12-21T10:00:00Z",
                },
                error: null,
              }),
              then: (resolve: (value: { data: unknown[]; error: null }) => void) =>
                resolve({ data: [], error: null }),
            }),
            then: (resolve: (value: { error: null }) => void) =>
              resolve({ error: null }),
          }),
          update: () => builder,
          delete: () => builder,
          maybeSingle: async () => {
            if (table === "conversations") {
              return { data: mockState.conversationRow, error: null };
            }
            return { data: null, error: null };
          },
          single: async () => {
            if (table === "conversations") {
              return { data: mockState.conversationRow, error: null };
            }
            return { data: null, error: null };
          },
          then: (resolve: (value: { data: unknown[]; error: null }) => void) =>
            resolve(makeResult()),
        };
        return builder;
      },
    }),
  },
} as unknown as NodeJS.Module;

/* eslint-disable @typescript-eslint/no-require-imports */
const {
  buildNotePatchPayload,
  draftFromNoteRecord,
  hasNoteContentChanges,
  hasNoteMetadataChanges,
  removeNoteSummary,
  selectNonStaleNoteRecord,
  toNoteSummaryFromRecord,
  upsertNoteSummaryIfNotStale,
} = require("../ui") as typeof import("../ui");
const { validateNoteTags } = require("../validation") as typeof import("../validation");
const askRoute = require("../../../app/api/ai/ask/route") as typeof import("../../../app/api/ai/ask/route");
const convListRoute = require("../../../app/api/ai/conversations/route") as typeof import("../../../app/api/ai/conversations/route");
const convByIdRoute = require("../../../app/api/ai/conversations/[id]/route") as typeof import("../../../app/api/ai/conversations/[id]/route");
/* eslint-enable @typescript-eslint/no-require-imports */

function makeSampleNote(overrides: Partial<NoteRecord> = {}): NoteRecord {
  return {
    id: TEST_NOTE_ID,
    userId: TEST_USER_ID,
    documentId: TEST_DOC_ID,
    title: "Distributed Systems",
    content: "# Consensus\n\nRaft separates leader election and log replication.",
    tags: ["systems"],
    isPinned: false,
    contentVersion: 2,
    contentHash: "hash-v2",
    embeddingStatus: "ready",
    indexingState: "ready",
    embeddingError: null,
    chunkCount: 2,
    embeddedAt: "2026-12-21T09:00:00Z",
    createdAt: "2026-12-21T08:00:00Z",
    updatedAt: "2026-12-21T09:00:00Z",
    ...overrides,
  };
}

test("Chat API routes enforce authentication, UUID validation, and Cache-Control: no-store", async () => {
  mockState.user = null;

  const askUnauth = await askRoute.POST(
    new NextRequest("http://localhost:3000/api/ai/ask", {
      method: "POST",
      body: "{bad",
    }),
  );
  assert.equal(askUnauth.status, 401);
  assert.equal(askUnauth.headers.get("cache-control"), "no-store");

  const listUnauth = await convListRoute.GET();
  assert.equal(listUnauth.status, 401);
  assert.equal(listUnauth.headers.get("cache-control"), "no-store");

  const getUnauth = await convByIdRoute.GET(
    new NextRequest(`http://localhost:3000/api/ai/conversations/${TEST_CONV_ID}`),
    { params: Promise.resolve({ id: TEST_CONV_ID }) },
  );
  assert.equal(getUnauth.status, 401);
  assert.equal(getUnauth.headers.get("cache-control"), "no-store");

  mockState.user = { id: TEST_USER_ID, email: "tester@example.com" };
  mockState.conversationRow = null;

  const badIdGet = await convByIdRoute.GET(
    new NextRequest("http://localhost:3000/api/ai/conversations/not-a-uuid"),
    { params: Promise.resolve({ id: "not-a-uuid" }) },
  );
  assert.equal(badIdGet.status, 400);

  const missingDelete = await convByIdRoute.DELETE(
    new NextRequest(`http://localhost:3000/api/ai/conversations/${TEST_CONV_ID}`, {
      method: "DELETE",
    }),
    { params: Promise.resolve({ id: TEST_CONV_ID }) },
  );
  assert.equal(missingDelete.status, 404);
});

test("POST /api/ai/ask returns deterministic insufficient-evidence fallback on zero matches", async () => {
  mockState.user = { id: TEST_USER_ID, email: "tester@example.com" };
  mockState.conversationRow = null;
  mockState.searchMatches = [];
  mockState.generateCalls = 0;

  const res = await askRoute.POST(
    new NextRequest("http://localhost:3000/api/ai/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is the unknown dark matter formula?" }),
    }),
  );

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(mockState.generateCalls, 0);
  const json = (await res.json()) as {
    groundedMatchCount: number;
    assistantMessage: { content: string; sources: unknown[] };
  };
  assert.equal(json.groundedMatchCount, 0);
  assert.equal(json.assistantMessage.sources.length, 0);
  assert.match(json.assistantMessage.content, /could not find relevant passages/i);
});

test("POST /api/ai/ask synthesizes grounded answer with both PDF and Note citations", async () => {
  mockState.user = { id: TEST_USER_ID, email: "tester@example.com" };
  mockState.conversationRow = null;
  mockState.generateCalls = 0;
  mockState.searchMatches = [
    {
      chunk_id: "55555555-5555-4555-8555-555555555555",
      document_id: TEST_DOC_ID,
      document_title: "Distributed Systems Paper",
      file_name: "paper.pdf",
      source_type: "pdf",
      note_id: null,
      chunk_index: 0,
      page_number: 3,
      content: "Raft elects a single leader per term.",
      token_count: 10,
      similarity: 0.89,
    },
    {
      chunk_id: "66666666-6666-4666-8666-666666666666",
      document_id: "77777777-7777-4777-8777-777777777777",
      document_title: "Raft Study Note",
      file_name: "note.md",
      source_type: "note",
      note_id: TEST_NOTE_ID,
      chunk_index: 0,
      page_number: null,
      content: "Leader election uses randomized election timeouts.",
      token_count: 9,
      similarity: 0.84,
    },
  ];

  const res = await askRoute.POST(
    new NextRequest("http://localhost:3000/api/ai/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "How does Raft leader election work?" }),
    }),
  );

  assert.equal(res.status, 200);
  assert.equal(mockState.generateCalls, 1);
  const json = (await res.json()) as {
    groundedMatchCount: number;
    assistantMessage: {
      content: string;
      sources: Array<{
        sourceType: string;
        noteId: string | null;
        pageNumber: number | null;
        documentTitle: string;
      }>;
    };
  };
  assert.equal(json.groundedMatchCount, 2);
  assert.equal(json.assistantMessage.sources.length, 2);
  assert.equal(json.assistantMessage.sources[0]?.sourceType, "pdf");
  assert.equal(json.assistantMessage.sources[0]?.pageNumber, 3);
  assert.equal(json.assistantMessage.sources[1]?.sourceType, "note");
  assert.equal(json.assistantMessage.sources[1]?.noteId, TEST_NOTE_ID);
  assert.equal(json.assistantMessage.sources[1]?.pageNumber, null);
});

test("validateNoteTags supports comma-split >32 char total input while enforcing per-tag limits", () => {
  const commaCombined = "distributed-systems, consensus-raft, vector-search"
    .split(",")
    .map((s) => s.trim());
  const combinedResult = validateNoteTags(commaCombined, {
    allowDefaultEmpty: false,
  });
  assert.equal(combinedResult.ok, true);
  if (combinedResult.ok) {
    assert.deepEqual(combinedResult.data, [
      "distributed-systems",
      "consensus-raft",
      "vector-search",
    ]);
  }

  const singleTooLong = validateNoteTags(["a".repeat(33)], {
    allowDefaultEmpty: false,
  });
  assert.equal(singleTooLong.ok, false);

  const dedupedToTwenty = validateNoteTags(
    [
      "Alpha",
      "alpha",
      ...Array.from({ length: 19 }, (_, idx) => `topic-${idx}`),
    ],
    { allowDefaultEmpty: false },
  );
  assert.equal(dedupedToTwenty.ok, true);
  if (dedupedToTwenty.ok) {
    assert.equal(dedupedToTwenty.data.length, 20);
  }
});

test("Notes autosave diffs, version override, stale indexing rejection, and delete cleanup behave safely", () => {
  const serverNote = makeSampleNote({ contentVersion: 2 });
  const draft = draftFromNoteRecord(serverNote);

  // Metadata-only update preserves content and includes expectedContentVersion.
  const metadataDraft = {
    ...draft,
    isPinned: true,
    tags: ["systems", "consensus"],
  };
  assert.equal(hasNoteContentChanges(metadataDraft, serverNote), false);
  assert.equal(hasNoteMetadataChanges(metadataDraft, serverNote), true);

  const metaPatch = buildNotePatchPayload(metadataDraft, serverNote, {
    includeExpectedVersion: true,
  });
  assert.equal(metaPatch.ok, true);
  if (metaPatch.ok && metaPatch.payload) {
    assert.equal(metaPatch.payload.expectedContentVersion, 2);
    assert.equal("content" in metaPatch.payload, false);
    assert.equal(metaPatch.payload.isPinned, true);
  }

  // Overwrite conflict resolution omits expectedContentVersion intentionally.
  const editedDraft = {
    ...draft,
    content: "# Consensus\n\nUpdated Raft notes.",
  };
  assert.equal(hasNoteContentChanges(editedDraft, serverNote), true);
  const overwritePatch = buildNotePatchPayload(editedDraft, serverNote, {
    includeExpectedVersion: false,
  });
  assert.equal(overwritePatch.ok, true);
  if (overwritePatch.ok && overwritePatch.payload) {
    assert.equal("expectedContentVersion" in overwritePatch.payload, false);
    assert.equal(overwritePatch.payload.content, editedDraft.content);
  }

  // Stale indexing response from v2 must never overwrite saved v3 state.
  const v3Note = makeSampleNote({
    contentVersion: 3,
    content: editedDraft.content,
    embeddingStatus: "pending",
    indexingState: "pending",
    chunkCount: null,
  });
  const staleV2Indexed = makeSampleNote({
    contentVersion: 2,
    embeddingStatus: "ready",
    indexingState: "ready",
    chunkCount: 2,
  });
  assert.equal(
    selectNonStaleNoteRecord(v3Note, staleV2Indexed)?.contentVersion,
    3,
  );
  const listAfterStale = upsertNoteSummaryIfNotStale(
    [toNoteSummaryFromRecord(v3Note)],
    staleV2Indexed,
  );
  assert.equal(listAfterStale[0]?.contentVersion, 3);
  assert.equal(listAfterStale[0]?.indexingState, "pending");

  const afterDelete = removeNoteSummary(listAfterStale, v3Note.id);
  assert.equal(afterDelete.length, 0);
});
