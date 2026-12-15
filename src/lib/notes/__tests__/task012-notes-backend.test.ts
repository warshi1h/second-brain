import assert from "node:assert/strict";
import test from "node:test";
import {
  CHUNKER_VERSION,
  ChunkingError,
  chunkDocumentPages,
  estimateChunkTokens,
} from "../../documents/chunk";
import { GEMINI_EMBEDDING_DIMENSIONS } from "../../gemini/constants";
import { GeminiEmbeddingError } from "../../gemini/validation";
import { chunkNoteContent, normalizeNoteChunkText } from "../chunk";
import {
  NOTE_CONTENT_MAX_BYTES,
  NOTE_DEFAULT_TITLE,
  NOTE_EMBEDDING_BATCH_SIZE,
  NOTE_EMBEDDING_SLICE_BUDGET_MS,
  NOTE_MAX_CHUNKS,
  NOTE_MAX_TAGS,
  NOTE_TAG_MAX_LENGTH,
  NOTE_TITLE_MAX_LENGTH,
  NOTES_DEFAULT_LIST_LIMIT,
  NOTES_MAX_LIST_LIMIT,
} from "../constants";
import {
  buildClaimNoteEmbeddingRpcArgs,
  buildCreateNoteRpcArgs,
  buildDeleteNoteRpcArgs,
  buildFailNoteEmbeddingRpcArgs,
  buildNoteExcerpt,
  buildPublishNoteChunksPayload,
  buildPublishNoteChunksRpcArgs,
  buildUpdateNoteRpcArgs,
  classifyNoteDbError,
  classifyNoteEmbeddingError,
  mapNoteJoinedRowToRecord,
  mapNoteJoinedRowToSummary,
  mapNoteRpcRowToRecord,
  partitionNoteChunksIntoBatches,
} from "../rpc";
import {
  buildNotesSearchOrFilter,
  deriveNoteIndexingState,
  escapePostgrestIlikePattern,
  utf8ByteLength,
  validateCreateNoteInput,
  validateEmbedNoteInput,
  validateListNotesInput,
  validateNoteContent,
  validateNoteEmbeddingBatchSize,
  validateNoteId,
  validateNoteTags,
  validateNoteTitle,
  validateUpdateNoteInput,
} from "../validation";

function makeUnitVector(seed = 1): number[] {
  const value = seed / Math.sqrt(GEMINI_EMBEDDING_DIMENSIONS);
  return new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(value);
}

test("notes constants align with Task012 SQL constraints and embedding limits", () => {
  assert.equal(NOTE_DEFAULT_TITLE, "Untitled Note");
  assert.equal(NOTE_TITLE_MAX_LENGTH, 200);
  assert.equal(NOTE_CONTENT_MAX_BYTES, 200_000);
  assert.equal(NOTE_MAX_TAGS, 20);
  assert.equal(NOTE_TAG_MAX_LENGTH, 32);
  assert.equal(NOTE_MAX_CHUNKS, 500);
  assert.equal(NOTE_EMBEDDING_BATCH_SIZE, 15);
  assert.equal(NOTE_EMBEDDING_SLICE_BUDGET_MS, 45_000);
  assert.equal(NOTES_DEFAULT_LIST_LIMIT, 50);
  assert.equal(NOTES_MAX_LIST_LIMIT, 100);
});

test("note validation enforces title, UTF-8 byte limits, tag constraints, and rejects NUL bytes", () => {
  assert.deepEqual(
    validateNoteTitle(undefined, { allowDefaultOnNullish: true }),
    { ok: true, data: "Untitled Note" },
  );
  assert.equal(
    validateNoteTitle("   ", { allowDefaultOnNullish: true }).ok,
    false,
  );
  assert.equal(
    validateNoteTitle("Bad\u0000Title", { allowDefaultOnNullish: true }).ok,
    false,
  );
  assert.equal(
    validateNoteTitle("x".repeat(NOTE_TITLE_MAX_LENGTH + 1), {
      allowDefaultOnNullish: true,
    }).ok,
    false,
  );
  // Multi-byte Unicode char_length parity: 200 emoji = 200 code points (valid)
  const unicodeTitle = "\u{1F9E0}".repeat(NOTE_TITLE_MAX_LENGTH);
  assert.equal(
    validateNoteTitle(unicodeTitle, { allowDefaultOnNullish: false }).ok,
    true,
  );

  // Markdown content preserves indentation, tables, and trailing newlines while allowing drafts
  const markdownDraft = "  ## Heading\n\n```ts\n  const x = 1;\n```\n\n| A | B |\n| - | - |\n";
  assert.deepEqual(
    validateNoteContent(markdownDraft, { allowDefaultEmpty: false }),
    { ok: true, data: markdownDraft },
  );
  assert.deepEqual(validateNoteContent("", { allowDefaultEmpty: false }), {
    ok: true,
    data: "",
  });
  assert.equal(
    validateNoteContent("has\u0000nul", { allowDefaultEmpty: true }).ok,
    false,
  );

  // 4-byte UTF-8 byte boundary (50,000 * 4 = 200,000 bytes valid; +1 byte rejected)
  const exactMaxBytes = "\u{1F600}".repeat(50_000);
  assert.equal(utf8ByteLength(exactMaxBytes), NOTE_CONTENT_MAX_BYTES);
  assert.equal(
    validateNoteContent(exactMaxBytes, { allowDefaultEmpty: false }).ok,
    true,
  );
  assert.equal(
    validateNoteContent(`${exactMaxBytes}a`, { allowDefaultEmpty: false }).ok,
    false,
  );

  // Tags normalize, trim, lowercase, strip blank entries, deduplicate, and enforce bounds
  assert.deepEqual(
    validateNoteTags(["  Systems ", "", "   \t ", "ai", "SYSTEMS", "pgvector"], {
      allowDefaultEmpty: false,
    }),
    { ok: true, data: ["systems", "ai", "pgvector"] },
  );
  assert.deepEqual(
    validateNoteTags(["", "   ", "\n\t"], { allowDefaultEmpty: false }),
    { ok: true, data: [] },
  );
  assert.equal(
    validateNoteTags(["ok", 123], { allowDefaultEmpty: false }).ok,
    false,
  );
  assert.equal(
    validateNoteTags(["   \u0000  "], { allowDefaultEmpty: false }).ok,
    false,
  );
  assert.equal(
    validateNoteTags(["bad\u0000tag"], { allowDefaultEmpty: false }).ok,
    false,
  );
  assert.equal(
    validateNoteTags(["a".repeat(NOTE_TAG_MAX_LENGTH + 1)], {
      allowDefaultEmpty: false,
    }).ok,
    false,
  );

  // Deduplication and blank removal happen before checking NOTE_MAX_TAGS (20)
  const twentyWithDuplicatesAndBlanks = [
    ...Array.from({ length: NOTE_MAX_TAGS }, (_, idx) => `Tag-${idx}`),
    "tag-0",
    "  TAG-1  ",
    "",
    "   ",
  ];
  const dedupedMaxResult = validateNoteTags(twentyWithDuplicatesAndBlanks, {
    allowDefaultEmpty: false,
  });
  assert.equal(dedupedMaxResult.ok, true);
  if (dedupedMaxResult.ok) {
    assert.equal(dedupedMaxResult.data.length, NOTE_MAX_TAGS);
    assert.equal(dedupedMaxResult.data[0], "tag-0");
    assert.equal(dedupedMaxResult.data[19], "tag-19");
  }

  const twentyOneTags = Array.from({ length: 21 }, (_, idx) => `tag-${idx}`);
  assert.equal(
    validateNoteTags(twentyOneTags, { allowDefaultEmpty: false }).ok,
    false,
  );
});

test("create, update, list, embed, and state validators enforce concurrency and query safety", () => {
  assert.deepEqual(validateCreateNoteInput({}), {
    ok: true,
    data: {
      title: "Untitled Note",
      content: "",
      tags: [],
      isPinned: false,
    },
  });

  // Update requires at least one mutable field and positive integer expectedContentVersion
  assert.equal(validateUpdateNoteInput({}).ok, false);
  assert.equal(
    validateUpdateNoteInput({ expectedContentVersion: 2 }).ok,
    false,
  );
  assert.equal(
    validateUpdateNoteInput({ title: "Updated", expectedContentVersion: 0 }).ok,
    false,
  );
  assert.equal(
    validateUpdateNoteInput({ title: "Updated", expectedContentVersion: 1.5 }).ok,
    false,
  );
  assert.equal(
    validateUpdateNoteInput({ title: null }).ok,
    false,
  );
  assert.deepEqual(
    validateUpdateNoteInput({
      tags: [" Architecture "],
      isPinned: true,
      expectedContentVersion: 3,
    }),
    {
      ok: true,
      data: {
        title: null,
        content: null,
        tags: ["architecture"],
        isPinned: true,
        expectedContentVersion: 3,
      },
    },
  );

  assert.deepEqual(
    validateListNotesInput({
      query: "  hnsw ",
      tag: " Search ",
      pinned: "true",
      limit: "25",
    }),
    {
      ok: true,
      data: {
        query: "hnsw",
        tag: "search",
        pinned: true,
        limit: 25,
      },
    },
  );
  assert.equal(validateListNotesInput({ pinned: "yes" }).ok, false);
  assert.equal(validateListNotesInput({ limit: 101 }).ok, false);
  assert.equal(validateListNotesInput({ query: "bad\u0000" }).ok, false);

  assert.equal(
    escapePostgrestIlikePattern('100%_*test,(a.b): "q"\\'),
    '100\\%\\_\\*test\\,\\(a\\.b\\)\\: \\"q\\"\\\\',
  );
  assert.equal(
    buildNotesSearchOrFilter('a*b,title.ilike.%hack%'),
    'title.ilike."%a\\*b\\,title\\.ilike\\.\\%hack\\%%",content.ilike."%a\\*b\\,title\\.ilike\\.\\%hack\\%%"',
  );

  assert.deepEqual(
    validateEmbedNoteInput({ expectedContentVersion: 4, force: true }),
    { ok: true, data: { expectedContentVersion: 4, force: true } },
  );
  assert.equal(
    validateEmbedNoteInput({ expectedContentVersion: -1 }).ok,
    false,
  );
  assert.equal(validateEmbedNoteInput({ force: "true" }).ok, false);

  assert.deepEqual(validateNoteEmbeddingBatchSize(undefined), {
    ok: true,
    data: NOTE_EMBEDDING_BATCH_SIZE,
  });
  assert.deepEqual(validateNoteEmbeddingBatchSize(10), {
    ok: true,
    data: 10,
  });
  assert.equal(validateNoteEmbeddingBatchSize(0).ok, false);
  assert.equal(validateNoteEmbeddingBatchSize(-3).ok, false);
  assert.equal(validateNoteEmbeddingBatchSize(2.5).ok, false);
  assert.equal(validateNoteEmbeddingBatchSize(Number.NaN).ok, false);
  assert.equal(validateNoteEmbeddingBatchSize(Number.POSITIVE_INFINITY).ok, false);
  assert.equal(validateNoteEmbeddingBatchSize("15").ok, false);

  assert.deepEqual(
    validateNoteId("  22222222-2222-4222-8222-222222222222  "),
    { ok: true, data: "22222222-2222-4222-8222-222222222222" },
  );
  assert.equal(validateNoteId("bad-id").ok, false);

  assert.equal(deriveNoteIndexingState("   \n\t ", "pending"), "empty");
  assert.equal(deriveNoteIndexingState("# Real note", "ready"), "ready");
});

test("chunkNoteContent preserves Markdown formatting, avoids page numbers, and leaves PDF chunking untouched", () => {
  // Draft notes throw EMPTY_CHUNKS and never enter embedding
  assert.throws(
    () => chunkNoteContent("Draft", "   \n\t\u0000  "),
    (err: unknown) => err instanceof ChunkingError && err.code === "EMPTY_CHUNKS",
  );

  const markdown = [
    "# Distributed Consensus",
    "",
    "| Algorithm | Guarantees |",
    "| --- | --- |",
    "| Raft | Leader-based safety |",
    "",
    "```ts",
    "export function vote(term: number): boolean {",
    "  if (term > 0) {",
    "    return true;",
    "  }",
    "  return false;",
    "}",
    "```",
    "",
    "Explanation paragraph that keeps going carefully. ".repeat(35),
    "",
    "## Recovery Section",
    "",
    "Snapshotting reduces replay latency significantly. ".repeat(35),
  ].join("\n");

  const normalized = normalizeNoteChunkText(markdown);
  assert.ok(normalized.includes("  if (term > 0) {"));
  assert.ok(normalized.includes("| Algorithm | Guarantees |"));

  const chunked = chunkNoteContent("Consensus Notes", markdown, {
    targetChars: 700,
    maxChars: 900,
    overlapChars: 100,
    maxChunks: 50,
  });

  assert.ok(chunked.chunks.length >= 3);
  assert.ok(chunked.chunks[0]!.content.includes("  if (term > 0) {"));
  assert.ok(chunked.chunks[0]!.content.includes("| Algorithm | Guarantees |"));

  for (let i = 0; i < chunked.chunks.length; i += 1) {
    const chunk = chunked.chunks[i]!;
    assert.equal(chunk.chunkIndex, i);
    assert.equal(chunk.tokenCount, estimateChunkTokens(chunk.content));
    assert.equal("pageNumber" in chunk, false);
  }

  // Deterministic spec hash changes when content or title changes
  const changedTitle = chunkNoteContent("Consensus v2", markdown, {
    targetChars: 700,
    maxChars: 900,
    overlapChars: 100,
    maxChunks: 50,
  });
  assert.notEqual(chunked.chunkSpecHash, changedTitle.chunkSpecHash);

  // Verify maxChunks cap
  assert.throws(
    () =>
      chunkNoteContent("Large Note", markdown, {
        targetChars: 200,
        maxChars: 300,
        overlapChars: 20,
        maxChunks: 2,
      }),
    (err: unknown) => err instanceof ChunkingError && err.code === "TOO_MANY_CHUNKS",
  );

  // Confirm Task009 PDF chunking preserves horizontal-space normalization, version, & pageNumber
  assert.equal(CHUNKER_VERSION, "page-recursive-v1");
  const pdfResult = chunkDocumentPages("PDF Title", [
    { pageNumber: 1, content: "Two   spaces\tand\nline breaks." },
  ]);
  assert.equal(pdfResult.chunks[0]?.pageNumber, 1);
  assert.equal(pdfResult.chunks[0]?.content, "Two spaces and\nline breaks.");
});

test("chunkNoteContent preserves original paragraph, single-line, and sentence-split separators", () => {
  // 1. Long single paragraph split across sentence boundaries must rejoin with spaces (no fake \n\n)
  //    and carry exact unique tail overlap at the beginning of each subsequent chunk.
  const longSingleParagraph = Array.from(
    { length: 24 },
    (_, idx) => `Sentence explanation ends uniquely at token-${idx + 1}.`,
  ).join(" ");

  const paragraphResult = chunkNoteContent("Long Paragraph", longSingleParagraph, {
    targetChars: 360,
    maxChars: 480,
    overlapChars: 60,
    maxChunks: 20,
  });

  const noOverlapResult = chunkNoteContent("Long Paragraph", longSingleParagraph, {
    targetChars: 360,
    maxChars: 480,
    overlapChars: 0,
    maxChunks: 20,
  });

  assert.ok(paragraphResult.chunks.length >= 3);
  for (let i = 0; i < paragraphResult.chunks.length; i += 1) {
    const chunk = paragraphResult.chunks[i]!;
    assert.ok(chunk.content.length <= 480);
    assert.equal(chunk.content.includes("\n"), false);
    if (i > 0) {
      const prevContent = paragraphResult.chunks[i - 1]!.content;
      const uniqueTail = prevContent.split(" ").slice(-2).join(" ");
      const matchIdx = chunk.content.indexOf(uniqueTail);
      assert.ok(
        matchIdx >= 0 && matchIdx < 60,
        `Expected overlap ending "${uniqueTail}" near start of chunk ${i}, got: "${chunk.content.slice(0, 80)}"`,
      );
      const actualOverlap = chunk.content.slice(0, matchIdx + uniqueTail.length);
      assert.ok(
        prevContent.endsWith(actualOverlap),
        `Chunk ${i} must begin with exact tail suffix from chunk ${i - 1}`,
      );
      assert.equal(
        noOverlapResult.chunks[i]!.content.includes(uniqueTail),
        false,
        `Zero-overlap control should not carry "${uniqueTail}" into chunk ${i}`,
      );
    }
  }

  // Deterministic output & spec hash consistency across repeated calls
  const repeatParagraph = chunkNoteContent("Long Paragraph", longSingleParagraph, {
    targetChars: 360,
    maxChars: 480,
    overlapChars: 60,
    maxChunks: 20,
  });
  assert.equal(repeatParagraph.chunkSpecHash, paragraphResult.chunkSpecHash);
  assert.deepEqual(repeatParagraph.chunks, paragraphResult.chunks);

  // 2. Multiple Markdown paragraphs (where paragraph 1 splits internally at sentence boundaries)
  //    must keep " " inside the split paragraph and "\n\n" across paragraph boundaries
  const paraOne = Array.from(
    { length: 12 },
    (_, idx) => `Alpha sentence ${idx + 1} stays inside paragraph one.`,
  ).join(" ");
  const paraTwo =
    "Beta paragraph stays distinct after the first paragraph break cleanly.";
  const paraThree =
    "Gamma paragraph stays distinct after the second paragraph break cleanly.";

  const multiParaText = `${paraOne}\n\n${paraTwo}\n\n${paraThree}`;
  const multiParaResult = chunkNoteContent("Multi Paragraph", multiParaText, {
    targetChars: 380,
    maxChars: 480,
    overlapChars: 30,
    maxChunks: 20,
  });

  assert.ok(multiParaResult.chunks.length >= 2);
  assert.equal(multiParaResult.chunks[0]!.content.includes("\n"), false);
  assert.ok(
    multiParaResult.chunks.some((chunk) =>
      chunk.content.includes(
        "Alpha sentence 12 stays inside paragraph one.\n\nBeta paragraph",
      ),
    ),
  );
  assert.ok(
    multiParaResult.chunks.some((chunk) =>
      chunk.content.includes(`${paraTwo}\n\n${paraThree}`),
    ),
  );

  // 3. Single-line Markdown structures (headings + bullet lines + table rows) keep single \n boundaries
  const singleLineList = [
    "## Checklist",
    ...Array.from(
      { length: 14 },
      (_, idx) => `- Item ${idx + 1}: verify deterministic chunk boundaries cleanly.`,
    ),
  ].join("\n");

  const listResult = chunkNoteContent("Single Line List", singleLineList, {
    targetChars: 320,
    maxChars: 450,
    overlapChars: 50,
    maxChunks: 20,
  });

  assert.ok(listResult.chunks.length >= 2);
  for (const chunk of listResult.chunks) {
    assert.ok(chunk.content.length <= 450);
    assert.equal(chunk.content.includes("\n\n"), false);
    assert.ok(chunk.content.includes("\n- Item "));
  }

  // 4. Code blocks and tables retain structure cleanly when chunked across sections
  const structuredNote = [
    "| Key | Role |",
    "| --- | --- |",
    "| id | Primary key |",
    "| version | Optimistic lock |",
    "",
    "```ts",
    "export function nextVersion(current: number): number {",
    "  return current + 1;",
    "}",
    "```",
    "",
    ...Array.from(
      { length: 10 },
      (_, idx) => `Closing detail ${idx + 1} finishes the specification.`,
    ),
  ].join("\n");

  const structuredResult = chunkNoteContent("Structured Note", structuredNote, {
    targetChars: 300,
    maxChars: 420,
    overlapChars: 40,
    maxChunks: 20,
  });

  assert.ok(structuredResult.chunks.length >= 2);
  assert.ok(structuredResult.chunks[0]!.content.includes("| id | Primary key |"));
  assert.ok(
    structuredResult.chunks.some((chunk) =>
      chunk.content.includes("  return current + 1;"),
    ),
  );
  for (const chunk of structuredResult.chunks) {
    assert.ok(chunk.content.length <= 420);
  }
});

test("RPC arg builders, batch partitioning, payload validation, and row mappers match migration contracts", () => {
  const createArgs = buildCreateNoteRpcArgs({
    title: "Test Note",
    content: "# Body",
    tags: ["rag"],
    isPinned: true,
  });
  assert.deepEqual(createArgs, {
    p_title: "Test Note",
    p_content: "# Body",
    p_tags: ["rag"],
    p_is_pinned: true,
  });

  const updateArgs = buildUpdateNoteRpcArgs("note-1", {
    title: null,
    content: "# New",
    tags: null,
    isPinned: false,
    expectedContentVersion: 2,
  });
  assert.deepEqual(updateArgs, {
    p_note_id: "note-1",
    p_title: null,
    p_content: "# New",
    p_tags: null,
    p_is_pinned: false,
    p_expected_content_version: 2,
  });

  assert.deepEqual(buildDeleteNoteRpcArgs("note-1"), { p_note_id: "note-1" });

  assert.deepEqual(
    buildClaimNoteEmbeddingRpcArgs({
      noteId: "note-1",
      chunkSpecHash: "spec-abc",
      expectedChunkCount: 3,
      expectedContentVersion: 2,
      expectedContentHash: "pg-authoritative-hash",
      force: true,
    }),
    {
      p_note_id: "note-1",
      p_chunk_spec_hash: "spec-abc",
      p_expected_chunk_count: 3,
      p_expected_content_version: 2,
      p_expected_content_hash: "pg-authoritative-hash",
      p_force: true,
    },
  );

  assert.equal(
    buildFailNoteEmbeddingRpcArgs("note-1", "attempt-1", "x".repeat(600))
      .p_error_message.length,
    500,
  );

  const items = Array.from({ length: 32 }, (_, idx) => ({
    chunkIndex: idx,
    content: `chunk-${idx}`,
    tokenCount: 5,
  }));
  const batches = partitionNoteChunksIntoBatches(items, NOTE_EMBEDDING_BATCH_SIZE);
  assert.deepEqual(
    batches.map((b) => b.length),
    [15, 15, 2],
  );

  const twoChunks = items.slice(0, 2);
  const unitVec = makeUnitVector(1);
  const payload = buildPublishNoteChunksPayload(twoChunks, [unitVec, unitVec]);
  assert.equal(payload.length, 2);
  assert.equal("page_number" in payload[0]!, false);

  const publishArgs = buildPublishNoteChunksRpcArgs({
    noteId: "note-1",
    attemptId: "attempt-1",
    chunkSpecHash: "spec-abc",
    expectedContentVersion: 2,
    expectedContentHash: "pg-authoritative-hash",
    chunks: payload,
  });
  assert.equal(publishArgs.p_expected_content_version, 2);
  assert.equal(publishArgs.p_expected_content_hash, "pg-authoritative-hash");

  // Reject unnormalized, wrong-dim, and non-contiguous chunk payloads
  assert.throws(() =>
    buildPublishNoteChunksPayload(twoChunks, [
      unitVec,
      new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(0),
    ]),
  );
  assert.throws(() =>
    buildPublishNoteChunksPayload(twoChunks, [unitVec, [0.5, 0.5]]),
  );
  assert.throws(() =>
    buildPublishNoteChunksPayload(
      [
        { chunkIndex: 0, content: "a", tokenCount: 1 },
        { chunkIndex: 2, content: "b", tokenCount: 1 },
      ],
      [unitVec, unitVec],
    ),
  );

  const rpcRecord = mapNoteRpcRowToRecord({
    id: "n-1",
    user_id: "u-1",
    document_id: "d-1",
    title: "Draft",
    content: "",
    tags: null,
    is_pinned: false,
    content_version: 1,
    content_hash: "hash-from-pg",
    embedding_status: "pending",
    embedding_error: null,
    chunk_count: null,
    embedded_at: null,
    created_at: "2026-12-12T00:00:00Z",
    updated_at: "2026-12-12T00:00:00Z",
  });
  assert.equal(rpcRecord.indexingState, "empty");
  assert.deepEqual(rpcRecord.tags, []);
  assert.equal(rpcRecord.contentHash, "hash-from-pg");

  const joinedRow = {
    id: "n-2",
    user_id: "u-1",
    document_id: "d-2",
    title: "Indexed Note",
    content: "Line one\n\nLine two",
    tags: ["notes"],
    is_pinned: true,
    content_version: 3,
    content_hash: "hash-2",
    created_at: "2026-12-12T00:00:00Z",
    updated_at: "2026-12-12T00:01:00Z",
    documents: [
      {
        source_type: "note",
        embedding_status: "ready",
        embedding_error: null,
        chunk_count: 2,
        embedded_at: "2026-12-12T00:02:00Z",
      },
    ],
  };
  const joinedRecord = mapNoteJoinedRowToRecord(joinedRow);
  assert.equal(joinedRecord.indexingState, "ready");
  assert.equal(joinedRecord.chunkCount, 2);

  const summary = mapNoteJoinedRowToSummary(joinedRow);
  assert.equal(summary.excerpt, "Line one Line two");
  assert.equal(buildNoteExcerpt("a".repeat(300), 20).length, 20);
});

test("note DB and embedding error classifiers map conflict, empty, timeout, and rate-limit failures cleanly", () => {
  assert.equal(classifyNoteDbError({ code: "42501" }).code, "UNAUTHORIZED");
  assert.deepEqual(classifyNoteDbError({ code: "40001" }), {
    status: 409,
    code: "VERSION_CONFLICT",
    error:
      "This note was modified concurrently. Reload the latest version and try again.",
  });
  assert.equal(
    classifyNoteDbError({ code: "55P03" }).code,
    "EMBEDDING_IN_PROGRESS",
  );
  assert.equal(
    classifyNoteDbError(
      {
        code: "P0002",
        message: "Note content changed before embedding could be claimed.",
      },
      "claim",
    ).code,
    "VERSION_CONFLICT",
  );
  assert.equal(
    classifyNoteDbError({ code: "P0002", message: "Note not found." }, "crud")
      .status,
    404,
  );
  assert.equal(
    classifyNoteDbError({
      code: "22023",
      message: "Cannot embed an empty note.",
    }).status,
    422,
  );
  assert.equal(classifyNoteDbError({ code: "57014" }).status, 504);

  assert.equal(
    classifyNoteEmbeddingError(new ChunkingError("EMPTY_CHUNKS", "empty")).code,
    "EMPTY_NOTE",
  );
  assert.equal(
    classifyNoteEmbeddingError(
      new GeminiEmbeddingError({
        code: "RATE_LIMITED",
        message: "Rate limited",
        retryable: true,
        httpStatus: 429,
      }),
    ).status,
    429,
  );
  assert.equal(
    classifyNoteEmbeddingError(
      new GeminiEmbeddingError({
        code: "TIMEOUT",
        message: "Timed out",
        retryable: true,
        httpStatus: 504,
      }),
    ).status,
    504,
  );
  assert.equal(
    classifyNoteEmbeddingError(
      new GeminiEmbeddingError({
        code: "MISSING_API_KEY",
        message: "Missing key",
        retryable: false,
        httpStatus: 503,
      }),
    ).status,
    503,
  );
});
