import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { NoteRecord, NoteSummary } from "../../../types/notes";
import {
  buildCreateDraftPayload,
  buildNotePatchPayload,
  buildNotesApiQueryString,
  collectUniqueNoteTags,
  draftFromNoteRecord,
  formatNoteApiError,
  getNoteIndexingPresentation,
  hasNoteContentChanges,
  hasNoteMetadataChanges,
  hasUnsavedNoteChanges,
  removeNoteSummary,
  selectNonStaleNoteRecord,
  sortNotesByPinnedAndUpdated,
  toNoteSummaryFromRecord,
  upsertNoteSummaryFromRecord,
  upsertNoteSummaryIfNotStale,
} from "../ui";

const tsxCache = new Map<string, unknown>();

function loadWorkspaceTsModule<T>(absPath: string): T {
  if (tsxCache.has(absPath)) {
    return tsxCache.get(absPath) as T;
  }

  const source = fs.readFileSync(absPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: absPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} as Record<string, unknown> };
  tsxCache.set(absPath, mod.exports);

  const localRequire = (specifier: string): unknown => {
    if (specifier === "next/link") {
      return {
        __esModule: true,
        default: ({
          href,
          children,
          ...rest
        }: {
          href?: string;
          children?: React.ReactNode;
        }) => React.createElement("a", { href, ...rest }, children),
      };
    }

    if (specifier.startsWith("@/")) {
      const base = path.resolve(process.cwd(), "src", specifier.slice(2));
      for (const candidate of [base, `${base}.tsx`, `${base}.ts`]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return loadWorkspaceTsModule(candidate);
        }
      }
    }

    if (specifier.startsWith(".")) {
      const base = path.resolve(path.dirname(absPath), specifier);
      for (const candidate of [base, `${base}.tsx`, `${base}.ts`]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return loadWorkspaceTsModule(candidate);
        }
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(specifier);
  };

  const factory = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    outputText,
  );
  factory(mod.exports, localRequire, mod, absPath, path.dirname(absPath));
  tsxCache.set(absPath, mod.exports);
  return mod.exports as T;
}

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
  if (request.startsWith("@/")) {
    const mapped = path.resolve(process.cwd(), "src", request.slice(2));
    return originalResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

const { NotesSidebar } = loadWorkspaceTsModule<
  typeof import("../../../features/notes/components/notes-sidebar")
>(path.resolve(process.cwd(), "src/features/notes/components/notes-sidebar.tsx"));
const { NoteEditor } = loadWorkspaceTsModule<
  typeof import("../../../features/notes/components/note-editor")
>(path.resolve(process.cwd(), "src/features/notes/components/note-editor.tsx"));
const { MarkdownRenderer } = loadWorkspaceTsModule<
  typeof import("../../../components/ui/markdown-renderer")
>(path.resolve(process.cwd(), "src/components/ui/markdown-renderer.tsx"));
const { DeleteNoteDialog } = loadWorkspaceTsModule<
  typeof import("../../../features/notes/components/delete-note-dialog")
>(
  path.resolve(
    process.cwd(),
    "src/features/notes/components/delete-note-dialog.tsx",
  ),
);
const notesClient = loadWorkspaceTsModule<
  typeof import("../../../features/notes/lib/notes-client")
>(path.resolve(process.cwd(), "src/features/notes/lib/notes-client.ts"));

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_NOTE_ID = "22222222-2222-4222-8222-222222222222";
const TEST_DOC_ID = "33333333-3333-4333-8333-333333333333";

function makeNoteRecord(overrides: Partial<NoteRecord> = {}): NoteRecord {
  return {
    id: TEST_NOTE_ID,
    userId: TEST_USER_ID,
    documentId: TEST_DOC_ID,
    title: "Architecture Notes",
    content: "# Overview\n\n- Line one\n- **Bold** item",
    tags: ["architecture", "rag"],
    isPinned: false,
    contentVersion: 3,
    contentHash: "hash-v3",
    embeddingStatus: "ready",
    indexingState: "ready",
    embeddingError: null,
    chunkCount: 2,
    embeddedAt: "2026-12-19T10:05:00Z",
    createdAt: "2026-12-19T09:00:00Z",
    updatedAt: "2026-12-19T10:00:00Z",
    ...overrides,
  };
}

function makeNoteSummary(overrides: Partial<NoteSummary> = {}): NoteSummary {
  return {
    ...toNoteSummaryFromRecord(makeNoteRecord()),
    ...overrides,
  };
}

test("notes UI helpers sort pinned-first, update lists immutably, and build query strings", () => {
  const unpinnedNewer = makeNoteSummary({
    id: "aaaa",
    isPinned: false,
    updatedAt: "2026-12-19T12:00:00Z",
    tags: ["rag", "zeta"],
  });
  const pinnedOlder = makeNoteSummary({
    id: "bbbb",
    isPinned: true,
    updatedAt: "2026-12-19T08:00:00Z",
    tags: ["alpha"],
  });

  const sorted = sortNotesByPinnedAndUpdated([unpinnedNewer, pinnedOlder]);
  assert.equal(sorted[0]?.id, "bbbb");
  assert.equal(sorted[1]?.id, "aaaa");

  assert.deepEqual(collectUniqueNoteTags(sorted), ["alpha", "rag", "zeta"]);

  const upserted = upsertNoteSummaryFromRecord(
    sorted,
    makeNoteRecord({
      id: "aaaa",
      isPinned: true,
      updatedAt: "2026-12-19T13:00:00Z",
    }),
  );
  assert.equal(upserted[0]?.id, "aaaa");
  assert.equal(upserted.length, 2);

  assert.equal(removeNoteSummary(upserted, "aaaa").length, 1);

  assert.equal(buildNotesApiQueryString({}), "");
  assert.equal(
    buildNotesApiQueryString({
      query: "  pgvector  ",
      tag: "  Architecture ",
      pinnedOnly: true,
      limit: 25,
    }),
    "?query=pgvector&tag=architecture&pinned=true&limit=25",
  );
  assert.equal(buildNotesApiQueryString({ limit: 50 }), "");
});

test("buildNotePatchPayload preserves exact Markdown, detects metadata-only changes, and prevents no-op saves", () => {
  const serverNote = makeNoteRecord();
  const identicalDraft = draftFromNoteRecord(serverNote);

  assert.equal(hasUnsavedNoteChanges(identicalDraft, serverNote), false);
  assert.deepEqual(buildNotePatchPayload(identicalDraft, serverNote), {
    ok: true,
    payload: null,
  });

  // Metadata-only change sends only metadata + expectedContentVersion, keeping contentChanged false
  const pinnedDraft = {
    ...identicalDraft,
    isPinned: true,
    tags: ["architecture", "rag", "pinned"],
  };
  assert.equal(hasNoteMetadataChanges(pinnedDraft, serverNote), true);
  assert.equal(hasNoteContentChanges(pinnedDraft, serverNote), false);
  assert.deepEqual(buildNotePatchPayload(pinnedDraft, serverNote), {
    ok: true,
    payload: {
      tags: ["architecture", "rag", "pinned"],
      isPinned: true,
      expectedContentVersion: 3,
    },
  });

  // Markdown whitespace/indentation is preserved verbatim without trimming content
  const markdownContent = "  # Indented\n\n```ts\n  const x = 1;\n```\n\n";
  const contentDraft = { ...identicalDraft, content: markdownContent };
  assert.equal(hasNoteContentChanges(contentDraft, serverNote), true);
  assert.deepEqual(buildNotePatchPayload(contentDraft, serverNote), {
    ok: true,
    payload: {
      content: markdownContent,
      expectedContentVersion: 3,
    },
  });

  // Blank title rejects cleanly before network call
  const blankTitleDraft = { ...identicalDraft, title: "   " };
  assert.equal(buildNotePatchPayload(blankTitleDraft, serverNote).ok, false);

  // Conflict overwrite omits expectedContentVersion when explicitly requested
  assert.deepEqual(
    buildNotePatchPayload(contentDraft, serverNote, {
      includeExpectedVersion: false,
    }),
    {
      ok: true,
      payload: {
        content: markdownContent,
      },
    },
  );

  assert.deepEqual(buildCreateDraftPayload(), {
    title: "Untitled Note",
    content: "",
    tags: [],
    isPinned: false,
  });
});

test("indexing presentation and API error formatting handle all lifecycle states and 401 expiry", () => {
  assert.equal(getNoteIndexingPresentation("empty").canRetry, false);
  assert.equal(getNoteIndexingPresentation("processing").label, "Indexing...");
  assert.equal(
    getNoteIndexingPresentation("ready", null, 4).label,
    "Indexed (4 chunks)",
  );
  assert.equal(
    getNoteIndexingPresentation("failed", "Rate limit").canRetry,
    true,
  );
  assert.equal(
    getNoteIndexingPresentation("failed", "Rate limit").description,
    "Rate limit",
  );
  assert.equal(getNoteIndexingPresentation("pending").label, "Pending index");

  assert.match(
    formatNoteApiError(401, { error: "unauthorized" }, "fallback"),
    /session has expired/i,
  );
  assert.equal(
    formatNoteApiError(409, { error: "Conflict detected." }, "fallback"),
    "Conflict detected.",
  );
});

test("NotesSidebar, NoteEditor, and DeleteNoteDialog render loading, empty, markdown preview, and conflict states safely", () => {
  const sidebarLoadingHtml = renderToStaticMarkup(
    React.createElement(NotesSidebar, {
      notes: [],
      activeNoteId: null,
      isLoadingList: true,
      isLoadingMore: false,
      listError: null,
      hasMore: false,
      searchInput: "",
      selectedTag: null,
      pinnedOnly: false,
      availableTags: [],
      isCreating: false,
      onSearchChange: () => undefined,
      onSelectTag: () => undefined,
      onTogglePinnedOnly: () => undefined,
      onClearFilters: () => undefined,
      onRefresh: () => undefined,
      onLoadMore: () => undefined,
      onSelectNote: () => undefined,
      onCreateNote: () => undefined,
    }),
  );
  assert.match(sidebarLoadingHtml, /aria-busy="true"/);

  const sidebarFilteredEmptyHtml = renderToStaticMarkup(
    React.createElement(NotesSidebar, {
      notes: [],
      activeNoteId: null,
      isLoadingList: false,
      isLoadingMore: false,
      listError: null,
      hasMore: false,
      searchInput: "nonexistent",
      selectedTag: "rag",
      pinnedOnly: true,
      availableTags: ["rag"],
      isCreating: false,
      onSearchChange: () => undefined,
      onSelectTag: () => undefined,
      onTogglePinnedOnly: () => undefined,
      onClearFilters: () => undefined,
      onRefresh: () => undefined,
      onLoadMore: () => undefined,
      onSelectNote: () => undefined,
      onCreateNote: () => undefined,
    }),
  );
  assert.match(sidebarFilteredEmptyHtml, /No matching notes/);
  assert.match(sidebarFilteredEmptyHtml, /Clear filters/);

  const sidebarListHtml = renderToStaticMarkup(
    React.createElement(NotesSidebar, {
      notes: [makeNoteSummary({ isPinned: true })],
      activeNoteId: TEST_NOTE_ID,
      isLoadingList: false,
      isLoadingMore: false,
      listError: "Temporary error",
      hasMore: true,
      searchInput: "",
      selectedTag: null,
      pinnedOnly: false,
      availableTags: ["architecture", "rag"],
      isCreating: false,
      onSearchChange: () => undefined,
      onSelectTag: () => undefined,
      onTogglePinnedOnly: () => undefined,
      onClearFilters: () => undefined,
      onRefresh: () => undefined,
      onLoadMore: () => undefined,
      onSelectNote: () => undefined,
      onCreateNote: () => undefined,
    }),
  );
  assert.match(sidebarListHtml, /Architecture Notes/);
  assert.match(sidebarListHtml, /Load more notes/);
  assert.match(sidebarListHtml, /Temporary error/);

  // NoteEditor renders Markdown preview safely (blocks raw HTML/javascript links) and conflict banner
  const unsafeMarkdown = [
    "# Heading One",
    "",
    "<script>alert('xss')</script>",
    "",
    "[bad](javascript:alert(1))",
    "",
    "| Col A | Col B |",
    "| --- | --- |",
    "| Val 1 | Val 2 |",
  ].join("\n");
  const conflictNote = makeNoteRecord({
    content: unsafeMarkdown,
    embeddingStatus: "failed",
    indexingState: "failed",
    embeddingError: "Upstream rate limit.",
  });

  const editorHtml = renderToStaticMarkup(
    React.createElement(NoteEditor, {
      note: conflictNote,
      draft: draftFromNoteRecord(conflictNote),
      isLoadingNote: false,
      detailError: null,
      saveStatus: "conflict",
      saveError: "Modified concurrently.",
      lastSavedAt: conflictNote.updatedAt,
      isIndexing: false,
      indexNotice: null,
      isCreating: false,
      onRetryLoadNote: () => undefined,
      onCreateNote: () => undefined,
      onChangeTitle: () => undefined,
      onChangeContent: () => undefined,
      onChangeTags: () => undefined,
      onTogglePin: () => undefined,
      onSaveNow: () => undefined,
      onRetrySave: () => undefined,
      onReloadConflict: () => undefined,
      onOverwriteConflict: () => undefined,
      onRequestDelete: () => undefined,
      onTriggerIndexing: () => undefined,
    }),
  );
  assert.match(editorHtml, /Version conflict detected/);
  assert.match(editorHtml, /Reload latest/);
  assert.match(editorHtml, /Overwrite with mine/);
  assert.match(editorHtml, /Retry index/);
  assert.match(editorHtml, /Heading One/);
  assert.match(editorHtml, /Val 1/);
  assert.match(editorHtml, /200,000 bytes/);

  const previewHtml = renderToStaticMarkup(
    React.createElement(MarkdownRenderer, { content: unsafeMarkdown }),
  );
  assert.match(previewHtml, /<h1[^>]*>Heading One<\/h1>/);
  assert.match(previewHtml, /<table/);
  assert.equal(previewHtml.includes("<script>"), false);
  assert.equal(previewHtml.includes("javascript:alert"), false);

  const deleteHtml = renderToStaticMarkup(
    React.createElement(DeleteNoteDialog, {
      noteTitle: "Architecture Notes",
      isDeleting: false,
      errorMessage: null,
      onConfirm: () => undefined,
      onCancel: () => undefined,
    }),
  );
  assert.match(deleteHtml, /Delete note\?/);
  assert.match(deleteHtml, /Architecture Notes/);
  assert.match(deleteHtml, /aria-modal="true"/);
  assert.match(deleteHtml, /tabindex="-1"/i);

  const { LocalTimestamp, formatTimestamp } = loadWorkspaceTsModule<
    typeof import("../../../components/ui/local-timestamp")
  >(path.resolve(process.cwd(), "src/components/ui/local-timestamp.tsx"));
  const { DeleteDocumentDialog } = loadWorkspaceTsModule<
    typeof import("../../../features/library/components/delete-document-dialog")
  >(
    path.resolve(
      process.cwd(),
      "src/features/library/components/delete-document-dialog.tsx",
    ),
  );
  const { DeleteConversationDialog } = loadWorkspaceTsModule<
    typeof import("../../../features/chat/components/delete-conversation-dialog")
  >(
    path.resolve(
      process.cwd(),
      "src/features/chat/components/delete-conversation-dialog.tsx",
    ),
  );

  assert.equal(
    formatTimestamp("2026-12-20T15:04:05Z", "date", { useUtc: true }),
    "Dec 20, 2026",
  );
  const timeMarkup = renderToStaticMarkup(
    React.createElement(LocalTimestamp, {
      value: "2026-12-20T15:04:05Z",
      preset: "date",
    }),
  );
  assert.match(timeMarkup, /dateTime="2026-12-20T15:04:05Z"/);
  assert.match(timeMarkup, /Dec 20, 2026/);

  const deleteDocHtml = renderToStaticMarkup(
    React.createElement(DeleteDocumentDialog, {
      documentTitle: "Spec PDF",
      isDeleting: false,
      errorMessage: null,
      onConfirm: () => undefined,
      onCancel: () => undefined,
    }),
  );
  assert.match(deleteDocHtml, /Delete document\?/);
  assert.match(deleteDocHtml, /aria-modal="true"/);

  const deleteConvHtml = renderToStaticMarkup(
    React.createElement(DeleteConversationDialog, {
      conversationTitle: "RAG Thread",
      isDeleting: false,
      errorMessage: null,
      onConfirm: () => undefined,
      onCancel: () => undefined,
    }),
  );
  assert.match(deleteConvHtml, /Delete conversation\?/);
  assert.match(deleteConvHtml, /aria-modal="true"/);
});

test("notes-client maps 409 conflict, 401 expiry, and abort cleanly", async () => {
  const originalFetch = globalThis.fetch;

  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: "Version conflict.",
          code: "VERSION_CONFLICT",
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    const conflictRes = await notesClient.updateNoteRequest(TEST_NOTE_ID, {
      title: "Updated",
      expectedContentVersion: 1,
    });
    assert.deepEqual(conflictRes, {
      ok: false,
      status: 409,
      code: "VERSION_CONFLICT",
      error: "Version conflict.",
    });

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "Expired", code: "UNAUTHORIZED" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

    const authRes = await notesClient.listNotesRequest({});
    assert.equal(authRes.ok, false);
    if (!authRes.ok) {
      assert.equal(authRes.status, 401);
      assert.equal(authRes.code, "UNAUTHORIZED");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("stale external indexing updates never overwrite newer saved note versions", () => {
  const newerRecord = makeNoteRecord({
    contentVersion: 3,
    content: "Newer saved content",
    embeddingStatus: "pending",
    indexingState: "pending",
    chunkCount: null,
  });
  const staleIndexedRecord = makeNoteRecord({
    contentVersion: 2,
    content: "Older indexed content",
    embeddingStatus: "ready",
    indexingState: "ready",
    chunkCount: 2,
  });

  const activeAfterStale = selectNonStaleNoteRecord(
    newerRecord,
    staleIndexedRecord,
  );
  assert.equal(activeAfterStale?.contentVersion, 3);
  assert.equal(activeAfterStale?.embeddingStatus, "pending");

  const activeAfterFresh = selectNonStaleNoteRecord(
    newerRecord,
    makeNoteRecord({
      contentVersion: 3,
      content: "Newer saved content",
      embeddingStatus: "ready",
      indexingState: "ready",
      chunkCount: 4,
    }),
  );
  assert.equal(activeAfterFresh?.embeddingStatus, "ready");
  assert.equal(activeAfterFresh?.chunkCount, 4);

  const summaryList = [toNoteSummaryFromRecord(newerRecord)];
  const listAfterStale = upsertNoteSummaryIfNotStale(
    summaryList,
    staleIndexedRecord,
  );
  assert.equal(listAfterStale[0]?.contentVersion, 3);
  assert.equal(listAfterStale[0]?.indexingState, "pending");
});
