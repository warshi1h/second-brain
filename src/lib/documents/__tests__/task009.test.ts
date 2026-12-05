import assert from "node:assert/strict";
import test from "node:test";
import {
  chunkDocumentPages,
  ChunkingError,
  computeChunkSpecHash,
  estimateChunkTokens,
} from "../chunk";
import {
  buildStagedChunkPayloads,
  isConcurrentLockRpcError,
  isStaleAttemptRpcError,
  selectMissingChunkIndices,
  takeNextEmbeddingBatches,
} from "../staging";
import {
  formatDocumentEmbeddingPrompt,
  formatQueryEmbeddingPrompt,
  GEMINI_EMBEDDING_DIMENSIONS,
} from "../../gemini/constants";
import {
  classifyGeminiApiError,
  computeRetryBackoffMs,
  computeVectorL2Norm,
  GeminiEmbeddingError,
  validateAndNormalizeEmbeddingVector,
} from "../../gemini/validation";

test("chunkDocumentPages rejects documents with zero usable text", () => {
  assert.throws(
    () =>
      chunkDocumentPages("Empty Doc", [
        { pageNumber: 1, content: "   \n\t \u0000 " },
        { pageNumber: 2, content: "" },
      ]),
    (err: unknown) =>
      err instanceof ChunkingError && err.code === "EMPTY_CHUNKS",
  );
});

test("chunkDocumentPages preserves page numbers, strips NUL bytes, and maintains contiguous chunkIndex", () => {
  const paragraph =
    "Second Brain organizes technical papers cleanly with exact citations and vector search. ".repeat(
      24,
    );

  const result = chunkDocumentPages(
    "Research Notes",
    [
      { pageNumber: 2, content: `Page two content\u0000.\n\n${paragraph}` },
      { pageNumber: 1, content: "Short intro page." },
    ],
    {
      targetChars: 500,
      maxChars: 650,
      overlapChars: 80,
      maxChunks: 100,
    },
  );

  assert.equal(result.chunks[0]?.pageNumber, 1);
  assert.equal(result.chunks[0]?.content, "Short intro page.");
  assert.ok(result.chunks.length >= 4);

  for (let i = 0; i < result.chunks.length; i += 1) {
    const chunk = result.chunks[i]!;
    assert.equal(chunk.chunkIndex, i);
    assert.ok(!chunk.content.includes("\u0000"));
    assert.ok(chunk.content.length <= 650);
    assert.equal(chunk.tokenCount, estimateChunkTokens(chunk.content));
    if (i > 0) {
      assert.equal(chunk.pageNumber, 2);
    }
  }
});

test("chunkDocumentPages handles unbroken long strings without infinite loops and enforces maxChunks", () => {
  const longToken = "a".repeat(2_000);
  const res = chunkDocumentPages(
    "Dense Token Doc",
    [{ pageNumber: 1, content: longToken }],
    {
      targetChars: 500,
      maxChars: 600,
      overlapChars: 100,
      maxChunks: 10,
    },
  );

  assert.ok(res.chunks.length >= 3);
  for (const chunk of res.chunks) {
    assert.ok(chunk.content.length <= 600);
  }

  assert.throws(
    () =>
      chunkDocumentPages(
        "Dense Token Doc",
        [{ pageNumber: 1, content: "word ".repeat(600) }],
        {
          targetChars: 200,
          maxChars: 250,
          overlapChars: 40,
          maxChunks: 5,
        },
      ),
    (err: unknown) =>
      err instanceof ChunkingError && err.code === "TOO_MANY_CHUNKS",
  );
});

test("computeChunkSpecHash is deterministic and invalidates when content or title changes", () => {
  const opts = { targetChars: 1550, maxChars: 1800, overlapChars: 220 };
  const hashA1 = computeChunkSpecHash(
    "Paper A",
    [{ pageNumber: 1, content: "Hello\r\nworld" }],
    opts,
  );
  const hashA2 = computeChunkSpecHash(
    "Paper A",
    [{ pageNumber: 1, content: "Hello\nworld" }],
    opts,
  );
  const hashB = computeChunkSpecHash(
    "Paper B",
    [{ pageNumber: 1, content: "Hello\nworld" }],
    opts,
  );

  assert.equal(hashA1, hashA2);
  assert.notEqual(hashA1, hashB);
});

test("prompt formatting uses official gemini-embedding-2 document and query prefixes", () => {
  assert.equal(
    formatDocumentEmbeddingPrompt("My PDF", "Chunk body"),
    "title: My PDF | text: Chunk body",
  );
  assert.equal(
    formatDocumentEmbeddingPrompt("   ", "Chunk body"),
    "title: none | text: Chunk body",
  );
  assert.equal(
    formatQueryEmbeddingPrompt("  semantic search  "),
    "task: search result | query: semantic search",
  );
});

test("validateAndNormalizeEmbeddingVector validates 768 dimensions, finiteness, and L2 norm", () => {
  const unitVec = new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(0);
  unitVec[0] = 1;
  const validatedUnit = validateAndNormalizeEmbeddingVector(unitVec);
  assert.equal(validatedUnit.length, 768);
  assert.ok(Math.abs(computeVectorL2Norm(validatedUnit) - 1) < 1e-6);

  const unnormalized = new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(2);
  const normalized = validateAndNormalizeEmbeddingVector(unnormalized);
  assert.ok(Math.abs(computeVectorL2Norm(normalized) - 1) < 1e-6);

  assert.throws(
    () => validateAndNormalizeEmbeddingVector([1, 2, 3]),
    (err: unknown) =>
      err instanceof GeminiEmbeddingError && err.code === "INVALID_RESPONSE",
  );

  const zeroVec = new Array<number>(GEMINI_EMBEDDING_DIMENSIONS).fill(0);
  assert.throws(
    () => validateAndNormalizeEmbeddingVector(zeroVec),
    (err: unknown) =>
      err instanceof GeminiEmbeddingError && err.code === "INVALID_RESPONSE",
  );

  const nanVec = [...unitVec];
  nanVec[10] = Number.NaN;
  assert.throws(
    () => validateAndNormalizeEmbeddingVector(nanVec),
    (err: unknown) =>
      err instanceof GeminiEmbeddingError && err.code === "INVALID_RESPONSE",
  );
});

test("classifyGeminiApiError distinguishes retryable vs fatal failures and computes backoff", () => {
  const rateLimitErr = classifyGeminiApiError({ status: 429, message: "quota" });
  assert.equal(rateLimitErr.code, "RATE_LIMITED");
  assert.equal(rateLimitErr.retryable, true);
  assert.equal(rateLimitErr.httpStatus, 429);

  const serverErr = classifyGeminiApiError({ status: 503, message: "unavailable" });
  assert.equal(serverErr.retryable, true);
  assert.equal(serverErr.httpStatus, 502);

  const authErr = classifyGeminiApiError({ status: 403, message: "forbidden" });
  assert.equal(authErr.retryable, false);

  const timeoutErr = classifyGeminiApiError(
    Object.assign(new Error("The operation timed out"), { name: "TimeoutError" }),
  );
  assert.equal(timeoutErr.code, "TIMEOUT");
  assert.equal(timeoutErr.retryable, true);
  assert.equal(timeoutErr.httpStatus, 504);

  assert.ok(computeRetryBackoffMs(0, 2_500, 0.5) >= 2_500);
});

test("staging slice helpers resume missing chunks cleanly and detect stale/lock RPC states", () => {
  const missing = selectMissingChunkIndices(6, [0, 1, 3]);
  assert.deepEqual(missing, [2, 4, 5]);

  const batches = takeNextEmbeddingBatches([0, 1, 2, 3, 4, 5, 6], 3, 2);
  assert.deepEqual(batches, [
    [0, 1, 2],
    [3, 4, 5],
  ]);

  const chunkResult = chunkDocumentPages("Doc", [
    { pageNumber: 1, content: "Alpha." },
  ]);
  const dummyVector = new Array<number>(768).fill(0);
  dummyVector[0] = 1;

  const payloads = buildStagedChunkPayloads(
    chunkResult.chunks,
    [0],
    [dummyVector],
  );
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0]?.chunk_index, 0);
  assert.equal(payloads[0]?.page_number, 1);

  assert.throws(() =>
    buildStagedChunkPayloads(chunkResult.chunks, [0], [dummyVector, dummyVector]),
  );

  assert.equal(isStaleAttemptRpcError("Stale or invalid embedding attempt."), true);
  assert.equal(
    isConcurrentLockRpcError("55P03", "Document embeddings are already being generated."),
    true,
  );
});
