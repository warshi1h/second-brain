import assert from "node:assert/strict";
import test from "node:test";
import { buildPdfPageUrl } from "../../../features/library/lib/pdf-url";
import {
  formatQueryEmbeddingPrompt,
  GEMINI_EMBEDDING_DIMENSIONS,
} from "../../gemini/constants";
import {
  computeVectorL2Norm,
  GeminiEmbeddingError,
  validateEmbeddingsResponseBatch,
} from "../../gemini/validation";
import {
  classifySearchEmbeddingError,
  classifySearchRpcError,
  formatPgVectorLiteral,
  mapMatchDocumentChunksRow,
} from "../rpc";
import {
  SEARCH_DEFAULT_MATCH_COUNT,
  SEARCH_DEFAULT_MATCH_THRESHOLD,
  SEARCH_MAX_MATCH_COUNT,
  SEARCH_MAX_MATCH_THRESHOLD,
  SEARCH_MIN_MATCH_COUNT,
  SEARCH_MIN_MATCH_THRESHOLD,
  SEARCH_QUERY_MAX_LENGTH,
  SEARCH_QUERY_MIN_LENGTH,
  SEARCH_SOURCE_TYPES,
} from "../constants";
import {
  normalizeSearchQuery,
  validateMatchCount,
  validateMatchThreshold,
  validateSearchQuery,
  validateSearchRequest,
  validateSourceTypes,
} from "../validation";

test("search constants align with database RPC bounds and defaults", () => {
  assert.equal(SEARCH_QUERY_MIN_LENGTH, 2);
  assert.equal(SEARCH_QUERY_MAX_LENGTH, 500);
  assert.equal(SEARCH_MIN_MATCH_THRESHOLD, 0.0);
  assert.equal(SEARCH_DEFAULT_MATCH_THRESHOLD, 0.45);
  assert.equal(SEARCH_MAX_MATCH_THRESHOLD, 1.0);
  assert.equal(SEARCH_MIN_MATCH_COUNT, 1);
  assert.equal(SEARCH_DEFAULT_MATCH_COUNT, 8);
  assert.equal(SEARCH_MAX_MATCH_COUNT, 25);
  assert.deepEqual(SEARCH_SOURCE_TYPES, ["pdf", "note"]);
  assert.equal(GEMINI_EMBEDDING_DIMENSIONS, 768);
});

test("normalizeSearchQuery and validateSearchQuery sanitize and bound user queries", () => {
  assert.equal(
    normalizeSearchQuery("  vector\u0000   search \n\t  engine  "),
    "vector search engine",
  );

  const validShort = validateSearchQuery("  AI ");
  assert.deepEqual(validShort, { ok: true, data: "AI" });

  const validTechnical = validateSearchQuery("  pgvector <=> cosine   similarity ");
  assert.deepEqual(validTechnical, {
    ok: true,
    data: "pgvector <=> cosine similarity",
  });

  const boundaryMax = "a".repeat(SEARCH_QUERY_MAX_LENGTH);
  assert.deepEqual(validateSearchQuery(boundaryMax), {
    ok: true,
    data: boundaryMax,
  });

  assert.equal(validateSearchQuery(null).ok, false);
  assert.equal(validateSearchQuery(123).ok, false);
  assert.equal(validateSearchQuery("   \u0000\n ").ok, false);
  assert.equal(validateSearchQuery("a").ok, false);
  assert.equal(validateSearchQuery("a".repeat(SEARCH_QUERY_MAX_LENGTH + 1)).ok, false);
});

test("validateMatchThreshold handles defaults, valid numbers/strings, and invalid inputs", () => {
  assert.deepEqual(validateMatchThreshold(undefined), { ok: true, data: 0.45 });
  assert.deepEqual(validateMatchThreshold(null), { ok: true, data: 0.45 });
  assert.deepEqual(validateMatchThreshold("   "), { ok: true, data: 0.45 });

  assert.deepEqual(validateMatchThreshold(0), { ok: true, data: 0 });
  assert.deepEqual(validateMatchThreshold(1), { ok: true, data: 1 });
  assert.deepEqual(validateMatchThreshold("0.72"), { ok: true, data: 0.72 });

  assert.equal(validateMatchThreshold(-0.01).ok, false);
  assert.equal(validateMatchThreshold(1.01).ok, false);
  assert.equal(validateMatchThreshold(Number.NaN).ok, false);
  assert.equal(validateMatchThreshold(Number.POSITIVE_INFINITY).ok, false);
  assert.equal(validateMatchThreshold(Number.NEGATIVE_INFINITY).ok, false);
  assert.equal(validateMatchThreshold("NaN").ok, false);
  assert.equal(validateMatchThreshold("Infinity").ok, false);
  assert.equal(validateMatchThreshold("0.5px").ok, false);
  assert.equal(validateMatchThreshold(true).ok, false);
  assert.equal(validateMatchThreshold({}).ok, false);
});

test("validateMatchCount enforces integer range 1..25 and default 8", () => {
  assert.deepEqual(validateMatchCount(undefined), { ok: true, data: 8 });
  assert.deepEqual(validateMatchCount(null), { ok: true, data: 8 });
  assert.deepEqual(validateMatchCount(""), { ok: true, data: 8 });

  assert.deepEqual(validateMatchCount(1), { ok: true, data: 1 });
  assert.deepEqual(validateMatchCount(25), { ok: true, data: 25 });
  assert.deepEqual(validateMatchCount("12"), { ok: true, data: 12 });

  assert.equal(validateMatchCount(0).ok, false);
  assert.equal(validateMatchCount(-5).ok, false);
  assert.equal(validateMatchCount(26).ok, false);
  assert.equal(validateMatchCount(4.5).ok, false);
  assert.equal(validateMatchCount("4.5").ok, false);
  assert.equal(validateMatchCount(Number.NaN).ok, false);
  assert.equal(validateMatchCount(Number.POSITIVE_INFINITY).ok, false);
  assert.equal(validateMatchCount("abc").ok, false);
  assert.equal(validateMatchCount([]).ok, false);
});

test("validateSourceTypes supports omitted default, deduplication, and rejects invalid values", () => {
  assert.deepEqual(validateSourceTypes(undefined), { ok: true, data: null });
  assert.deepEqual(validateSourceTypes(null), { ok: true, data: null });
  assert.deepEqual(validateSourceTypes([]), { ok: true, data: null });
  assert.deepEqual(validateSourceTypes(["pdf"]), { ok: true, data: ["pdf"] });
  assert.deepEqual(validateSourceTypes(["  NOTE ", "pdf", "note"]), {
    ok: true,
    data: ["note", "pdf"],
  });

  assert.equal(validateSourceTypes("pdf").ok, false);
  assert.equal(validateSourceTypes(123).ok, false);
  assert.equal(validateSourceTypes(["docx"]).ok, false);
  assert.equal(validateSourceTypes(["pdf", 42]).ok, false);
  assert.equal(validateSourceTypes([""]).ok, false);
});

test("validateSearchRequest validates combined search payload sequentially", () => {
  const withDefaults = validateSearchRequest({
    query: "  chunked retrieval pipeline  ",
  });
  assert.deepEqual(withDefaults, {
    ok: true,
    data: {
      query: "chunked retrieval pipeline",
      matchThreshold: 0.45,
      matchCount: 8,
      sourceTypes: null,
    },
  });

  const withOverrides = validateSearchRequest({
    query: "attention mechanism",
    matchThreshold: 0.65,
    matchCount: 15,
    sourceTypes: ["note", "pdf"],
  });
  assert.deepEqual(withOverrides, {
    ok: true,
    data: {
      query: "attention mechanism",
      matchThreshold: 0.65,
      matchCount: 15,
      sourceTypes: ["note", "pdf"],
    },
  });

  const badSourceTypes = validateSearchRequest({
    query: "valid query",
    sourceTypes: ["image"],
  });
  assert.equal(badSourceTypes.ok, false);

  const badQuery = validateSearchRequest({
    query: "x",
    matchThreshold: 0.5,
    matchCount: 10,
  });
  assert.equal(badQuery.ok, false);

  const badThreshold = validateSearchRequest({
    query: "valid query",
    matchThreshold: 1.5,
    matchCount: 10,
  });
  assert.equal(badThreshold.ok, false);

  const badCount = validateSearchRequest({
    query: "valid query",
    matchThreshold: 0.5,
    matchCount: 100,
  });
  assert.equal(badCount.ok, false);
});

test("query embedding prompt uses exact gemini-embedding-2 retrieval prefix", () => {
  const validated = validateSearchQuery("  hybrid   rag architecture ");
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(
      formatQueryEmbeddingPrompt(validated.data),
      "task: search result | query: hybrid rag architecture",
    );
  }
});

test("validateEmbeddingsResponseBatch enforces exact vector count, 768 dimensions, finiteness, and normalization", () => {
  const unnormalized = new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(3);
  const vectors = validateEmbeddingsResponseBatch([{ values: unnormalized }], 1);
  assert.equal(vectors.length, 1);
  assert.equal(vectors[0]?.length, 768);
  assert.ok(Math.abs(computeVectorL2Norm(vectors[0]!) - 1) < 1e-6);

  assert.throws(
    () => validateEmbeddingsResponseBatch(undefined, 1),
    (err: unknown) =>
      err instanceof GeminiEmbeddingError &&
      err.code === "INVALID_RESPONSE" &&
      err.httpStatus === 502 &&
      err.retryable === false,
  );

  assert.throws(
    () =>
      validateEmbeddingsResponseBatch(
        [{ values: unnormalized }, { values: unnormalized }],
        1,
      ),
    (err: unknown) =>
      err instanceof GeminiEmbeddingError && err.code === "INVALID_RESPONSE",
  );

  const zeroVec = new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(0);
  assert.throws(
    () => validateEmbeddingsResponseBatch([{ values: zeroVec }], 1),
    (err: unknown) =>
      err instanceof GeminiEmbeddingError && err.code === "INVALID_RESPONSE",
  );

  const shortVec = new Array<number>(767).fill(1);
  assert.throws(
    () => validateEmbeddingsResponseBatch([{ values: shortVec }], 1),
    (err: unknown) =>
      err instanceof GeminiEmbeddingError && err.code === "INVALID_RESPONSE",
  );

  const infVec = new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(0);
  infVec[5] = Number.POSITIVE_INFINITY;
  assert.throws(
    () => validateEmbeddingsResponseBatch([{ values: infVec }], 1),
    (err: unknown) =>
      err instanceof GeminiEmbeddingError && err.code === "INVALID_RESPONSE",
  );
});

test("formatPgVectorLiteral serializes 768-dim finite vectors and rejects malformed inputs", () => {
  const vec = new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(0);
  vec[0] = 0.5;
  vec[1] = -0.25;

  const literal = formatPgVectorLiteral(vec);
  assert.ok(literal.startsWith("[0.5,-0.25,"));
  assert.ok(literal.endsWith(",0]"));
  assert.equal(literal.slice(1, -1).split(",").length, 768);

  assert.throws(() => formatPgVectorLiteral([0.1, 0.2]));

  const badVec = [...vec];
  badVec[100] = Number.NaN;
  assert.throws(() => formatPgVectorLiteral(badVec));
});

test("mapMatchDocumentChunksRow preserves nullable metadata, maps sourceType/noteId, and normalizes similarity", () => {
  const mapped = mapMatchDocumentChunksRow({
    chunk_id: "chunk-1",
    document_id: "doc-1",
    document_title: "Architecture Spec",
    file_name: "spec.pdf",
    source_type: "pdf",
    note_id: null,
    chunk_index: 4,
    page_number: null,
    content: "Relevant excerpt from specification.",
    token_count: null,
    similarity: 0.875,
  });

  assert.deepEqual(mapped, {
    chunkId: "chunk-1",
    documentId: "doc-1",
    documentTitle: "Architecture Spec",
    fileName: "spec.pdf",
    sourceType: "pdf",
    noteId: null,
    chunkIndex: 4,
    pageNumber: null,
    content: "Relevant excerpt from specification.",
    tokenCount: null,
    similarity: 0.875,
  });

  const noteMapped = mapMatchDocumentChunksRow({
    chunk_id: "chunk-note-1",
    document_id: "doc-note-1",
    document_title: "System Design Notes",
    file_name: "note.md",
    source_type: "note",
    note_id: "  note-uuid-1  ",
    chunk_index: 0,
    page_number: null,
    content: "Notes chunk excerpt.",
    token_count: 14,
    similarity: 0.91,
  });
  assert.equal(noteMapped.sourceType, "note");
  assert.equal(noteMapped.noteId, "note-uuid-1");
  assert.equal(noteMapped.pageNumber, null);

  const clamped = mapMatchDocumentChunksRow({
    chunk_id: "chunk-2",
    document_id: "doc-2",
    document_title: "Doc 2",
    file_name: "doc2.pdf",
    source_type: "unexpected",
    note_id: "should-be-ignored-for-pdf",
    chunk_index: 0,
    page_number: 3,
    content: "Body",
    token_count: 120,
    similarity: 1.000001,
  });
  assert.equal(clamped.sourceType, "pdf");
  assert.equal(clamped.noteId, null);
  assert.equal(clamped.pageNumber, 3);
  assert.equal(clamped.tokenCount, 120);
  assert.equal(clamped.similarity, 1);

  const nonFiniteSimilarity = mapMatchDocumentChunksRow({
    chunk_id: "chunk-3",
    document_id: "doc-3",
    document_title: "Doc 3",
    file_name: "doc3.pdf",
    chunk_index: 1,
    page_number: 1,
    content: "Text",
    token_count: 10,
    similarity: Number.NaN,
  });
  assert.equal(nonFiniteSimilarity.similarity, 0);
});

test("search RPC and embedding error classifiers map codes cleanly without leaking secrets", () => {
  assert.deepEqual(classifySearchRpcError({ code: "42501", message: "auth" }), {
    status: 401,
    code: "UNAUTHORIZED",
    error: "Authentication required.",
  });

  assert.deepEqual(
    classifySearchRpcError({
      code: "22023",
      message: "Match threshold must be a finite number between 0.0 and 1.0.",
    }),
    {
      status: 400,
      code: "INVALID_REQUEST",
      error: "Match threshold must be a finite number between 0.0 and 1.0.",
    },
  );

  assert.equal(
    classifySearchRpcError({ code: "57014", message: "canceling statement due to statement timeout" })
      .status,
    504,
  );
  assert.equal(
    classifySearchRpcError({ code: "42P01", message: "internal relation error" }).status,
    500,
  );

  const missingKeyErr = new GeminiEmbeddingError({
    code: "MISSING_API_KEY",
    message: "GEMINI_API_KEY missing",
    retryable: false,
    httpStatus: 503,
  });
  assert.equal(classifySearchEmbeddingError(missingKeyErr).status, 503);
  assert.equal(classifySearchEmbeddingError(missingKeyErr).code, "EMBEDDING_UNAVAILABLE");

  const rateLimitErr = new GeminiEmbeddingError({
    code: "RATE_LIMITED",
    message: "Too many requests",
    retryable: true,
    httpStatus: 429,
  });
  assert.equal(classifySearchEmbeddingError(rateLimitErr).status, 429);
  assert.equal(classifySearchEmbeddingError(rateLimitErr).code, "RATE_LIMITED");

  const upstreamCredErr = new GeminiEmbeddingError({
    code: "INVALID_REQUEST",
    message: "Bad server key",
    retryable: false,
    httpStatus: 502,
  });
  assert.equal(classifySearchEmbeddingError(upstreamCredErr).status, 502);
  assert.equal(classifySearchEmbeddingError(upstreamCredErr).code, "EMBEDDING_UNAVAILABLE");

  const tokenLimitErr = new GeminiEmbeddingError({
    code: "TOKEN_LIMIT_EXCEEDED",
    message: "Too many tokens",
    retryable: false,
    httpStatus: 422,
  });
  assert.equal(classifySearchEmbeddingError(tokenLimitErr).status, 400);
  assert.equal(classifySearchEmbeddingError(tokenLimitErr).code, "INVALID_REQUEST");

  const unknownErr = classifySearchEmbeddingError(new Error("boom"));
  assert.equal(unknownErr.status, 502);
  assert.equal(unknownErr.code, "EMBEDDING_UNAVAILABLE");

  assert.deepEqual(classifySearchRpcError({ code: "22023", message: "" }), {
    status: 400,
    code: "INVALID_REQUEST",
    error: "Invalid search parameters.",
  });
});

test("buildPdfPageUrl appends #page fragment cleanly when page number is valid", () => {
  const signed =
    "https://example.supabase.co/storage/v1/object/sign/documents/u/d/file.pdf?token=abc123";

  assert.equal(buildPdfPageUrl(signed, 7), `${signed}#page=7`);
  assert.equal(buildPdfPageUrl(`${signed}#page=2`, 9), `${signed}#page=9`);
  assert.equal(buildPdfPageUrl(signed, null), signed);
  assert.equal(buildPdfPageUrl(signed, 0), signed);
  assert.equal(buildPdfPageUrl(signed, -2), signed);
  assert.equal(buildPdfPageUrl(signed, 2.5), signed);
  assert.equal(buildPdfPageUrl("/api/documents/1/download#old", 4), "/api/documents/1/download#page=4");
});

test("POST /api/search forwards sourceTypes filters to searchUserDocuments and match_document_chunks RPC", async () => {
  const Module = await import("node:module");
  const path = await import("node:path");
  const { NextRequest } = await import("next/server");

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key";
  }
  if (!process.env.GEMINI_API_KEY) {
    process.env.GEMINI_API_KEY = "test-gemini-key";
  }

  const nodeModule = Module.default as unknown as {
    _resolveFilename: (
      request: string,
      parent: unknown,
      isMain: boolean,
      options: unknown,
    ) => string;
  };
  const originalResolve = nodeModule._resolveFilename;
  nodeModule._resolveFilename = function resolveWithAlias(
    request: string,
    parent: unknown,
    isMain: boolean,
    options: unknown,
  ): string {
    if (request === "server-only") {
      return path.resolve(process.cwd(), "src/types/search.ts");
    }
    if (request.startsWith("@/")) {
      return originalResolve.call(
        this,
        path.resolve(process.cwd(), "src", request.slice(2)),
        parent,
        isMain,
        options,
      );
    }
    return originalResolve.call(this, request, parent, isMain, options);
  };

  const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
  const nextHeadersPath = require.resolve("next/headers");
  const supabaseSsrPath = require.resolve("@supabase/ssr");
  const embeddingsPath = path.resolve(
    process.cwd(),
    "src/lib/gemini/embeddings.ts",
  );

  require.cache[nextHeadersPath] = {
    id: nextHeadersPath,
    filename: nextHeadersPath,
    loaded: true,
    exports: {
      cookies: async () => ({ getAll: () => [], set: () => undefined }),
    },
  } as unknown as NodeJS.Module;

  require.cache[supabaseSsrPath] = {
    id: supabaseSsrPath,
    filename: supabaseSsrPath,
    loaded: true,
    exports: {
      createServerClient: () => ({
        auth: {
          getUser: async () => ({
            data: { user: { id: "11111111-1111-4111-8111-111111111111" } },
            error: null,
          }),
        },
        rpc: async (fn: string, args: Record<string, unknown>) => {
          rpcCalls.push({ fn, args });
          return {
            data: [
              {
                chunk_id: "chunk-note-1",
                document_id: "doc-note-1",
                document_title: "My Personal Note",
                file_name: "note.md",
                source_type: "note",
                note_id: "22222222-2222-4222-8222-222222222222",
                chunk_index: 0,
                page_number: null,
                content: "Note search passage.",
                token_count: 8,
                similarity: 0.92,
              },
            ],
            error: null,
          };
        },
      }),
    },
  } as unknown as NodeJS.Module;

  const unitVec = new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(0);
  unitVec[0] = 1;
  require.cache[embeddingsPath] = {
    id: embeddingsPath,
    filename: embeddingsPath,
    loaded: true,
    exports: {
      embedSearchQuery: async () => unitVec,
    },
  } as unknown as NodeJS.Module;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const searchRoute = require("../../../app/api/search/route.ts") as typeof import("../../../app/api/search/route");

    const noteOnlyRes = await searchRoute.POST(
      new NextRequest("http://localhost/api/search", {
        method: "POST",
        body: JSON.stringify({
          query: "distributed consensus",
          sourceTypes: ["note"],
        }),
      }),
    );
    assert.equal(noteOnlyRes.status, 200);
    const body = (await noteOnlyRes.json()) as {
      sourceTypes: string[] | null;
      matches: { sourceType: string; noteId: string | null }[];
    };
    assert.deepEqual(body.sourceTypes, ["note"]);
    assert.equal(body.matches[0]?.sourceType, "note");
    assert.equal(
      body.matches[0]?.noteId,
      "22222222-2222-4222-8222-222222222222",
    );
    assert.equal(rpcCalls[0]?.fn, "match_document_chunks");
    assert.deepEqual(rpcCalls[0]?.args.p_source_types, ["note"]);

    const badSourceRes = await searchRoute.POST(
      new NextRequest("http://localhost/api/search", {
        method: "POST",
        body: JSON.stringify({
          query: "distributed consensus",
          sourceTypes: ["audio"],
        }),
      }),
    );
    assert.equal(badSourceRes.status, 400);
  } finally {
    nodeModule._resolveFilename = originalResolve;
  }
});
