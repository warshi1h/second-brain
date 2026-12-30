import assert from "node:assert/strict";
import test from "node:test";
import type { SearchMatch } from "../../../types/search";
import * as geminiValidation from "../../gemini/validation";
import {
  buildGeminiDiagnosticLog,
  classifyGeminiApiError,
  GeminiEmbeddingError,
} from "../../gemini/validation";
import {
  normalizeMathDelimiters,
  sanitizeMarkdownLinkHref,
} from "../markdown";
import {
  buildMessageSourceInsertPayloads,
  buildSequentialMessageTimestamps,
  classifyChatDbError,
  classifyChatGenerationError,
  classifySearchFailureForChat,
  mapConversationRow,
  mapMessageSourceJoinedRow,
  orderMessagesChronologically,
} from "../persistence";
import {
  buildCitationPreview,
  formatChatApiError,
  hasMissingHistoricalSources,
  isInsufficientEvidenceMessage,
  sortConversationsByUpdatedAt,
  upsertConversationSummary,
} from "../ui";
import {
  CHAT_DEFAULT_MATCH_COUNT,
  CHAT_DEFAULT_MATCH_THRESHOLD,
  CHAT_DEFAULT_MODEL,
  CHAT_GENERATION_DEADLINE_MS,
  CHAT_GENERATION_MAX_RETRIES,
  CHAT_GENERATION_TIMEOUT_MS,
  CHAT_GENERATION_TIMEOUT_RETRY_MIN_REMAINING_MS,
  CHAT_GENERATION_TRANSIENT_RETRY_MIN_REMAINING_MS,
  CHAT_HISTORY_CONTEXT_LIMIT,
  CHAT_HISTORY_MAX_CHARS,
  CHAT_MAX_MATCH_COUNT,
  CHAT_QUESTION_MAX_LENGTH,
  CHAT_QUESTION_MIN_LENGTH,
  CHAT_REQUEST_TOTAL_BUDGET_MS,
  CONVERSATION_TITLE_MAX_LENGTH,
  DEFAULT_CONVERSATION_TITLE,
  NO_RELEVANT_DOCUMENTS_RESPONSE,
  RAG_GROUNDED_SYSTEM_INSTRUCTION,
} from "../constants";
import {
  buildGroundedRagPrompt,
  buildInsufficientEvidenceResponse,
  deduplicateSearchMatches,
  deriveConversationTitle,
  normalizeChatQuestion,
  parseGeneratedAnswerText,
  parseJsonObjectText,
  toChatCitations,
  validateAskChatRequest,
  validateChatQuestion,
  validateConversationId,
  validateConversationTitle,
} from "../validation";

function makeMatch(overrides: Partial<SearchMatch> = {}): SearchMatch {
  return {
    chunkId: "11111111-1111-4111-8111-111111111111",
    documentId: "22222222-2222-4222-8222-222222222222",
    documentTitle: "Operating Systems Notes",
    fileName: "os-notes.pdf",
    sourceType: "pdf",
    noteId: null,
    chunkIndex: 0,
    pageNumber: 3,
    content: "The scheduler allocates CPU slices to runnable threads.",
    tokenCount: 12,
    similarity: 0.84,
    ...overrides,
  };
}

test("chat constants define defaults, grounding prompt, and default model", () => {
  assert.equal(CHAT_DEFAULT_MODEL, "gemini-3.8-flash");
  assert.equal(CHAT_GENERATION_MAX_RETRIES, 2);
  assert.equal(CHAT_GENERATION_TIMEOUT_MS, 38_000);
  assert.equal(CHAT_GENERATION_DEADLINE_MS, 47_000);
  assert.equal(CHAT_REQUEST_TOTAL_BUDGET_MS, 50_000);
  assert.equal(CHAT_GENERATION_TIMEOUT_RETRY_MIN_REMAINING_MS, 18_000);
  assert.equal(CHAT_GENERATION_TRANSIENT_RETRY_MIN_REMAINING_MS, 4_000);
  assert.equal(CHAT_HISTORY_MAX_CHARS, 6_000);
  assert.equal(CHAT_QUESTION_MIN_LENGTH, 2);
  assert.equal(CHAT_QUESTION_MAX_LENGTH, 2_000);
  assert.equal(CHAT_DEFAULT_MATCH_THRESHOLD, 0.45);
  assert.equal(CHAT_DEFAULT_MATCH_COUNT, 6);
  assert.equal(CHAT_MAX_MATCH_COUNT, 10);
  assert.equal(CHAT_HISTORY_CONTEXT_LIMIT, 6);
  assert.match(RAG_GROUNDED_SYSTEM_INSTRUCTION, /insufficient evidence/i);
  assert.match(RAG_GROUNDED_SYSTEM_INSTRUCTION, /\[Source N\]/);
});

test("normalizeChatQuestion and validateChatQuestion enforce clean length bounds", () => {
  assert.equal(
    normalizeChatQuestion("  What\u0000 is RAG?\r\n\r\n\r\nPlease explain.  "),
    "What is RAG?\n\nPlease explain.",
  );

  assert.deepEqual(validateChatQuestion("  Why? "), {
    ok: true,
    data: "Why?",
  });

  const maxQuestion = "x".repeat(CHAT_QUESTION_MAX_LENGTH);
  assert.deepEqual(validateChatQuestion(maxQuestion), {
    ok: true,
    data: maxQuestion,
  });

  assert.equal(validateChatQuestion(null).ok, false);
  assert.equal(validateChatQuestion("   \n\u0000 ").ok, false);
  assert.equal(validateChatQuestion("a").ok, false);
  assert.equal(
    validateChatQuestion("x".repeat(CHAT_QUESTION_MAX_LENGTH + 1)).ok,
    false,
  );
});

test("validateConversationId, validateConversationTitle, and deriveConversationTitle handle edge cases", () => {
  assert.deepEqual(validateConversationId(undefined), { ok: true, data: null });
  assert.deepEqual(validateConversationId(null), { ok: true, data: null });
  assert.deepEqual(validateConversationId("   "), { ok: true, data: null });

  const uuid = "AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE";
  assert.deepEqual(validateConversationId(` ${uuid} `), {
    ok: true,
    data: uuid.toLowerCase(),
  });

  assert.equal(validateConversationId("not-a-uuid").ok, false);
  assert.equal(validateConversationId(123).ok, false);

  assert.deepEqual(validateConversationTitle("  Distributed   Systems  "), {
    ok: true,
    data: "Distributed Systems",
  });
  assert.equal(validateConversationTitle("").ok, false);
  assert.equal(
    validateConversationTitle("t".repeat(CONVERSATION_TITLE_MAX_LENGTH + 1)).ok,
    false,
  );

  assert.equal(deriveConversationTitle("   "), DEFAULT_CONVERSATION_TITLE);
  const longQuestion =
    "How does PostgreSQL HNSW approximate nearest-neighbor search interact with row-level security policies in multi-tenant setups?";
  const derived = deriveConversationTitle(longQuestion);
  assert.ok(derived.length <= 80);
  assert.ok(derived.endsWith("..."));
});

test("validateAskChatRequest validates question, optional conversationId, threshold, and max 10 chunks", () => {
  const defaults = validateAskChatRequest({
    question: "  How does chunking preserve page numbers?  ",
  });
  assert.deepEqual(defaults, {
    ok: true,
    data: {
      question: "How does chunking preserve page numbers?",
      conversationId: null,
      matchThreshold: 0.45,
      matchCount: 6,
    },
  });

  const explicit = validateAskChatRequest({
    question: "Summarize key takeaways",
    conversationId: "11111111-1111-4111-8111-111111111111",
    matchThreshold: 0.6,
    matchCount: 10,
  });
  assert.deepEqual(explicit, {
    ok: true,
    data: {
      question: "Summarize key takeaways",
      conversationId: "11111111-1111-4111-8111-111111111111",
      matchThreshold: 0.6,
      matchCount: 10,
    },
  });

  assert.equal(
    validateAskChatRequest({
      question: "Summarize key takeaways",
      matchCount: 11,
    }).ok,
    false,
  );

  assert.equal(
    validateAskChatRequest({
      question: "Summarize key takeaways",
      matchThreshold: 1.2,
    }).ok,
    false,
  );
});

test("deduplicateSearchMatches and toChatCitations preserve rank order and number sources sequentially", () => {
  const m1 = makeMatch({
    chunkId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    chunkIndex: 2,
    pageNumber: 5,
    similarity: 0.91,
  });
  const duplicateM1 = makeMatch({
    chunkId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    similarity: 0.5,
  });
  const m2 = makeMatch({
    chunkId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    chunkIndex: 4,
    pageNumber: null,
    similarity: 0.77,
  });

  const deduped = deduplicateSearchMatches([m1, duplicateM1, m2]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0]?.similarity, 0.91);

  const citations = toChatCitations(deduped);
  assert.equal(citations[0]?.citationNumber, 1);
  assert.equal(citations[0]?.pageNumber, 5);
  assert.equal(citations[1]?.citationNumber, 2);
  assert.equal(citations[1]?.pageNumber, null);
});

test("buildGroundedRagPrompt formats bounded history, numbered sources, and rejects empty sources", () => {
  assert.throws(() =>
    buildGroundedRagPrompt({
      question: "What is the CPU policy?",
      citations: [],
    }),
  );

  assert.equal(
    buildInsufficientEvidenceResponse(),
    NO_RELEVANT_DOCUMENTS_RESPONSE,
  );

  const citations = toChatCitations([
    makeMatch({ pageNumber: 4, chunkIndex: 1, similarity: 0.88 }),
    makeMatch({
      chunkId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      pageNumber: null,
      chunkIndex: 2,
      similarity: 0.72,
      content: "Second excerpt without explicit page number.",
    }),
  ]);

  const longHistory = Array.from({ length: 10 }, (_, idx) => ({
    role: idx % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: `Turn ${idx}`,
  }));

  const prompt = buildGroundedRagPrompt({
    question: "How is CPU time scheduled?",
    citations,
    history: longHistory,
  });

  assert.ok(!prompt.includes("Turn 0"));
  assert.ok(prompt.includes("Turn 4"));
  assert.ok(prompt.includes("Turn 9"));
  assert.ok(prompt.includes("[Source 1]"));
  assert.ok(prompt.includes("Page 4 | Chunk 1 | Similarity: 88%"));
  assert.ok(prompt.includes("[Source 2]"));
  assert.ok(prompt.includes("Page N/A | Chunk 2 | Similarity: 72%"));
  assert.ok(prompt.includes("USER QUESTION:\nHow is CPU time scheduled?"));
});

test("parseGeneratedAnswerText extracts valid text and rejects blocked or empty responses", () => {
  assert.deepEqual(
    parseGeneratedAnswerText({
      text: "  According to [Source 1], CPU slices are allocated fairly.  ",
      candidates: [{ finishReason: "STOP" }],
    }),
    {
      ok: true,
      data: "According to [Source 1], CPU slices are allocated fairly.",
    },
  );

  assert.equal(
    parseGeneratedAnswerText({
      text: "Blocked output",
      promptFeedback: { blockReason: "SAFETY" },
    }).ok,
    false,
  );

  assert.equal(
    parseGeneratedAnswerText({
      text: "Partial",
      candidates: [{ finishReason: "RECITATION" }],
    }).ok,
    false,
  );

  assert.equal(parseGeneratedAnswerText({ text: "   " }).ok, false);
});

test("persistence mappers preserve metadata, handle array relations, and deduplicate citations", () => {
  const conv = mapConversationRow({
    id: "conv-1",
    title: "OS Concepts",
    created_at: "2026-12-09T10:00:00.000Z",
    updated_at: "2026-12-09T10:05:00.000Z",
  });
  assert.equal(conv.title, "OS Concepts");

  const mappedObject = mapMessageSourceJoinedRow(
    {
      id: "src-1",
      message_id: "msg-1",
      document_id: "doc-1",
      chunk_id: "chunk-1",
      page_number: 4,
      chunk_index: 2,
      similarity_score: 0.89,
      documents: { title: "OS Book", file_name: "os.pdf" },
      document_chunks: { content: "Scheduler runs ready queue." },
    },
    1,
  );
  assert.deepEqual(mappedObject, {
    citationNumber: 1,
    sourceId: "src-1",
    chunkId: "chunk-1",
    documentId: "doc-1",
    documentTitle: "OS Book",
    fileName: "os.pdf",
    sourceType: "pdf",
    noteId: null,
    chunkIndex: 2,
    pageNumber: 4,
    content: "Scheduler runs ready queue.",
    similarity: 0.89,
  });

  const mappedNoteSource = mapMessageSourceJoinedRow(
    {
      id: "src-note-1",
      message_id: "msg-1",
      document_id: "doc-note-1",
      chunk_id: "chunk-note-1",
      page_number: null,
      chunk_index: 1,
      similarity_score: 0.85,
      documents: {
        title: "Raft Study Note",
        file_name: "note.md",
        source_type: "note",
        note_id: "55555555-5555-4555-8555-555555555555",
      },
      document_chunks: { content: "Term numbers increase monotonically." },
    },
    2,
  );
  assert.equal(mappedNoteSource?.sourceType, "note");
  assert.equal(
    mappedNoteSource?.noteId,
    "55555555-5555-4555-8555-555555555555",
  );
  assert.equal(mappedNoteSource?.pageNumber, null);

  const mappedArray = mapMessageSourceJoinedRow(
    {
      id: "src-2",
      message_id: "msg-1",
      document_id: "doc-2",
      chunk_id: "chunk-2",
      page_number: null,
      chunk_index: 0,
      similarity_score: 1.2,
      documents: [{ title: "Notes", file_name: "notes.pdf" }],
      document_chunks: [{ content: "Body" }],
    },
    2,
  );
  assert.equal(mappedArray?.pageNumber, null);
  assert.equal(mappedArray?.similarity, 1);

  assert.equal(
    mapMessageSourceJoinedRow(
      {
        id: "src-3",
        message_id: "msg-1",
        document_id: "doc-3",
        chunk_id: "chunk-3",
        page_number: 1,
        chunk_index: 0,
        similarity_score: 0.7,
        documents: null,
        document_chunks: { content: "Orphaned" },
      },
      3,
    ),
    null,
  );

  const payloads = buildMessageSourceInsertPayloads({
    messageId: "msg-1",
    userId: "user-1",
    citations: [
      { ...mappedObject!, citationNumber: 1, similarity: 0.91 },
      { ...mappedObject!, citationNumber: 2, similarity: 0.45 },
      { ...mappedArray!, citationNumber: 3, similarity: 0.78 },
    ],
  });
  assert.equal(payloads.length, 2);
  assert.equal(payloads[0]?.similarity_score, 0.91);
  assert.equal(payloads[1]?.chunk_id, "chunk-2");
  assert.equal(payloads[1]?.similarity_score, 0.78);
});

test("sequential timestamps and chronological message sorting break ties safely", () => {
  const { userCreatedAt, assistantCreatedAt } =
    buildSequentialMessageTimestamps(new Date("2026-12-09T10:00:00.000Z"));
  assert.equal(userCreatedAt, "2026-12-09T10:00:00.000Z");
  assert.equal(assistantCreatedAt, "2026-12-09T10:00:00.001Z");

  const sorted = orderMessagesChronologically([
    {
      id: "b",
      conversation_id: "conv-1",
      role: "assistant",
      content: "Answer",
      created_at: "2026-12-09T10:00:00.000Z",
    },
    {
      id: "a",
      conversation_id: "conv-1",
      role: "user",
      content: "Question",
      created_at: "2026-12-09T10:00:00.000Z",
    },
  ]);
  assert.equal(sorted[0]?.role, "user");
  assert.equal(sorted[1]?.role, "assistant");
});

test("chat search, generation, and database error classifiers map codes safely", () => {
  assert.deepEqual(
    classifySearchFailureForChat({
      status: 503,
      code: "EMBEDDING_UNAVAILABLE",
      error: "Embedding config missing.",
    }),
    {
      status: 503,
      code: "AI_UNAVAILABLE",
      error: "Embedding config missing.",
    },
  );

  assert.equal(
    classifyChatGenerationError(
      new GeminiEmbeddingError({
        code: "MISSING_API_KEY",
        message: "secret key",
        retryable: false,
        httpStatus: 503,
      }),
    ).status,
    503,
  );
  const authFailure = classifyChatGenerationError(
    new GeminiEmbeddingError({
      code: "AUTH_ERROR",
      message: "invalid credentials",
      retryable: false,
      httpStatus: 502,
    }),
  );
  assert.equal(authFailure.status, 503);
  assert.equal(authFailure.code, "AI_UNAVAILABLE");
  assert.match(authFailure.error, /authentication/i);
  assert.doesNotMatch(authFailure.error, /temporarily unavailable/i);
  assert.equal(
    classifyChatGenerationError(
      new GeminiEmbeddingError({
        code: "RATE_LIMITED",
        message: "quota",
        retryable: true,
        httpStatus: 429,
      }),
    ).code,
    "RATE_LIMITED",
  );
  assert.equal(
    classifyChatGenerationError(
      new GeminiEmbeddingError({
        code: "INVALID_RESPONSE",
        message: "Gemini blocked the response (SAFETY).",
        retryable: false,
        httpStatus: 502,
      }),
    ).status,
    502,
  );

  assert.equal(classifyChatDbError({ code: "42501", message: "auth" }).status, 401);
  assert.equal(classifyChatDbError({ code: "P0002", message: "missing" }).status, 404);
  assert.equal(classifyChatDbError({ code: "23503", message: "fk violation" }).status, 409);
  assert.equal(classifyChatDbError({ code: "23514", message: "check" }).status, 400);
  const internalErr = classifyChatDbError({
    code: "42P01",
    message: "relation does not exist",
  });
  assert.equal(internalErr.status, 500);
  assert.ok(!internalErr.error.includes("relation"));
});

test("parseJsonObjectText validates non-empty object JSON payloads", () => {
  assert.deepEqual(
    parseJsonObjectText('{"question":"What is pgvector?"}'),
    {
      ok: true,
      data: { question: "What is pgvector?" },
    },
  );
  assert.equal(parseJsonObjectText("   ").ok, false);
  assert.equal(parseJsonObjectText("{bad json").ok, false);
  assert.equal(parseJsonObjectText("[]").ok, false);
  assert.equal(parseJsonObjectText("null").ok, false);
  assert.equal(parseJsonObjectText('"hello"').ok, false);
});

test("chat UI helpers sort conversations and distinguish zero-match vs cascade-removed sources", () => {
  const older = {
    id: "1",
    title: "Older",
    createdAt: "2026-12-09T08:00:00.000Z",
    updatedAt: "2026-12-09T09:00:00.000Z",
  };
  const newer = {
    id: "2",
    title: "Newer",
    createdAt: "2026-12-09T09:30:00.000Z",
    updatedAt: "2026-12-09T10:00:00.000Z",
  };

  const sorted = sortConversationsByUpdatedAt([older, newer]);
  assert.equal(sorted[0]?.id, "2");

  const updatedOlder = {
    ...older,
    updatedAt: "2026-12-09T11:00:00.000Z",
  };
  const upserted = upsertConversationSummary(sorted, updatedOlder);
  assert.equal(upserted[0]?.id, "1");
  assert.equal(upserted.length, 2);

  assert.equal(
    isInsufficientEvidenceMessage({
      role: "assistant",
      content: NO_RELEVANT_DOCUMENTS_RESPONSE,
      sources: [],
    }),
    true,
  );
  assert.equal(
    hasMissingHistoricalSources({
      role: "assistant",
      content: NO_RELEVANT_DOCUMENTS_RESPONSE,
      sources: [],
    }),
    false,
  );
  assert.equal(
    hasMissingHistoricalSources({
      role: "assistant",
      content: "According to [Source 1], virtual memory isolates processes.",
      sources: [],
    }),
    true,
  );

  const preview = buildCitationPreview("word ".repeat(60), 50);
  assert.equal(preview.isTruncated, true);
  assert.ok(preview.preview.endsWith("..."));

  assert.match(
    formatChatApiError(401, { error: "nope" }, "fallback"),
    /session has expired/i,
  );
  assert.equal(
    formatChatApiError(400, { error: "Question is too short." }, "fallback"),
    "Question is too short.",
  );
});

test("normalizeMathDelimiters converts inline and multiline display math outside code", () => {
  assert.equal(
    normalizeMathDelimiters(
      "Inline \\(a^2 + b^2 = c^2\\) and spaced \\( x + y \\).",
    ),
    "Inline $a^2 + b^2 = c^2$ and spaced $x + y$.",
  );

  const multilineInput = [
    "Equation:",
    "\\[",
    "g^x \\equiv h \\pmod{p}",
    "\\]",
  ].join("\n");
  assert.equal(
    normalizeMathDelimiters(multilineInput),
    ["Equation:", "$$", "g^x \\equiv h \\pmod{p}", "$$"].join("\n"),
  );

  const withCode = [
    "Inline code `\\(not_math\\)` and ``\\[also_code\\]`` stay literal.",
    "",
    "```latex",
    "\\(code_block_inline\\)",
    "\\[",
    "code_block_display",
    "\\]",
    "```",
    "",
    "Outside code: \\(E = mc^2\\).",
  ].join("\n");

  const normalizedWithCode = normalizeMathDelimiters(withCode);
  assert.ok(normalizedWithCode.includes("`\\(not_math\\)`"));
  assert.ok(normalizedWithCode.includes("``\\[also_code\\]``"));
  assert.ok(normalizedWithCode.includes("\\(code_block_inline\\)"));
  assert.ok(normalizedWithCode.includes("\\[\ncode_block_display\n\\]"));
  assert.ok(normalizedWithCode.includes("Outside code: $E = mc^2$."));

  assert.equal(
    normalizeMathDelimiters("Escaped \\\\(literal\\\\) and \\\\(unclosed"),
    "Escaped \\\\(literal\\\\) and \\\\(unclosed",
  );
  assert.equal(
    normalizeMathDelimiters("Unclosed \\(x + y and empty \\(  \\)"),
    "Unclosed \\(x + y and empty \\(  \\)",
  );
  assert.equal(
    normalizeMathDelimiters("Unclosed \\(x + y and valid \\(a + b\\)"),
    "Unclosed \\(x + y and valid $a + b$",
  );
  assert.equal(
    normalizeMathDelimiters("Unclosed \\(only"),
    "Unclosed \\(only",
  );
  assert.equal(
    normalizeMathDelimiters("Double backslash inside \\[a \\\\ b\\]"),
    "Double backslash inside $$a \\\\ b$$",
  );
});

test("sanitizeMarkdownLinkHref allows safe URLs and rejects dangerous or malformed targets", () => {
  assert.equal(
    sanitizeMarkdownLinkHref("  HTTPS://Example.COM/docs?q=1#top  "),
    "https://example.com/docs?q=1#top",
  );
  assert.equal(
    sanitizeMarkdownLinkHref("http://localhost:3000/test"),
    "http://localhost:3000/test",
  );
  assert.equal(
    sanitizeMarkdownLinkHref("MailTo:user@example.com"),
    "mailto:user@example.com",
  );
  assert.equal(sanitizeMarkdownLinkHref("#section-1"), "#section-1");
  assert.equal(
    sanitizeMarkdownLinkHref("/dashboard/library?doc=1#page=3"),
    "/dashboard/library?doc=1#page=3",
  );

  assert.equal(sanitizeMarkdownLinkHref(undefined), undefined);
  assert.equal(sanitizeMarkdownLinkHref("   "), undefined);
  assert.equal(sanitizeMarkdownLinkHref("javascript:alert(1)"), undefined);
  assert.equal(sanitizeMarkdownLinkHref("JaVaScRiPt:alert(1)"), undefined);
  assert.equal(sanitizeMarkdownLinkHref("java\nscript:alert(1)"), undefined);
  assert.equal(
    sanitizeMarkdownLinkHref("data:text/html,<script>alert(1)</script>"),
    undefined,
  );
  assert.equal(sanitizeMarkdownLinkHref("vbscript:msgbox(1)"), undefined);
  assert.equal(sanitizeMarkdownLinkHref("//evil.example.com/phish"), undefined);
  assert.equal(sanitizeMarkdownLinkHref("/\\evil.example.com"), undefined);
  assert.equal(sanitizeMarkdownLinkHref("mailto:"), undefined);
  assert.equal(sanitizeMarkdownLinkHref("https://[invalid-host"), undefined);
  assert.equal(sanitizeMarkdownLinkHref("relative/path/no-slash"), undefined);
});

test("classifyGeminiApiError handles nested fetch timeout causes, circular causes, and network codes", () => {
  for (const timeoutCode of [
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
    "ETIMEDOUT",
  ]) {
    const fetchErr = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("connect timed out"), {
        name: "ConnectTimeoutError",
        code: timeoutCode,
      }),
    });

    const genErr = classifyGeminiApiError(fetchErr, "generation");
    assert.equal(genErr.code, "TIMEOUT");
    assert.equal(genErr.retryable, true);
    assert.equal(genErr.httpStatus, 504);
    assert.equal(
      genErr.message,
      "Gemini response generation timed out. Please retry.",
    );

    const embErr = classifyGeminiApiError(fetchErr, "embedding");
    assert.equal(embErr.code, "TIMEOUT");
    assert.equal(
      embErr.message,
      "Gemini embedding request timed out. Please retry.",
    );
  }

  for (const netCode of [
    "ECONNRESET",
    "ECONNREFUSED",
    "EAI_AGAIN",
    "UND_ERR_SOCKET",
  ]) {
    const netErr = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("socket glitch"), { code: netCode }),
    });
    const classified = classifyGeminiApiError(netErr, "generation");
    assert.equal(classified.code, "TRANSIENT_API_ERROR");
    assert.equal(classified.retryable, true);
    assert.equal(classified.httpStatus, 502);
    assert.match(classified.message, /response generation/i);
  }

  const circularA: { name: string; message: string; cause?: unknown } = {
    name: "CustomError",
    message: "mystery failure",
  };
  const circularB = { name: "Inner", message: "loop", cause: circularA };
  circularA.cause = circularB;

  const unknownErr = classifyGeminiApiError(circularA, "generation");
  assert.equal(unknownErr.code, "TRANSIENT_API_ERROR");
  assert.equal(unknownErr.retryable, false);
  assert.equal(unknownErr.httpStatus, 502);
  assert.equal(unknownErr.message, "Failed to generate a response from Gemini.");
});

test("classifyGeminiApiError distinguishes 429, 500, 503, 504, auth, invalid requests, and operation wording", () => {
  const explicitTimeout = classifyGeminiApiError(
    Object.assign(new Error("aborted"), { name: "TimeoutError" }),
    "generation",
  );
  assert.equal(explicitTimeout.code, "TIMEOUT");
  assert.equal(explicitTimeout.httpStatus, 504);
  assert.match(explicitTimeout.message, /response generation timed out/i);

  const gatewayTimeout = classifyGeminiApiError({ status: 504 }, "embedding");
  assert.equal(gatewayTimeout.code, "TIMEOUT");
  assert.equal(gatewayTimeout.httpStatus, 504);

  const rateLimited = classifyGeminiApiError(
    { status: 429, message: "RESOURCE_EXHAUSTED" },
    "generation",
  );
  assert.equal(rateLimited.code, "RATE_LIMITED");
  assert.equal(rateLimited.retryable, true);
  assert.equal(rateLimited.httpStatus, 429);
  assert.match(rateLimited.message, /generation rate limit/i);

  const err500 = classifyGeminiApiError({ status: 500 }, "generation");
  assert.equal(err500.code, "TRANSIENT_API_ERROR");
  assert.equal(err500.retryable, true);

  const err503 = classifyGeminiApiError({ status: 503 }, "embedding");
  assert.equal(err503.code, "TRANSIENT_API_ERROR");
  assert.equal(err503.retryable, true);
  assert.match(err503.message, /embedding service/i);

  const auth401 = classifyGeminiApiError({ status: 401 }, "generation");
  assert.equal(auth401.code, "AUTH_ERROR");
  assert.equal(auth401.retryable, false);
  assert.equal(auth401.httpStatus, 502);

  const auth403 = classifyGeminiApiError(
    {
      status: 403,
      message: JSON.stringify({
        error: {
          code: 403,
          message: "API key not valid",
          status: "PERMISSION_DENIED",
        },
      }),
    },
    "generation",
  );
  assert.equal(auth403.code, "AUTH_ERROR");
  assert.equal(auth403.retryable, false);

  const statusBeatsText503 = classifyGeminiApiError(
    {
      status: 503,
      message: "Backend timeout exceeded while scheduling",
    },
    "generation",
  );
  assert.equal(statusBeatsText503.code, "TRANSIENT_API_ERROR");
  assert.equal(statusBeatsText503.retryable, true);
  assert.equal(statusBeatsText503.httpStatus, 502);

  const statusBeatsText400 = classifyGeminiApiError(
    {
      status: 400,
      message: "invalid payload mentioning rate limit",
    },
    "generation",
  );
  assert.equal(statusBeatsText400.code, "INVALID_REQUEST");
  assert.equal(statusBeatsText400.retryable, false);
  assert.equal(statusBeatsText400.httpStatus, 422);

  const invalid404 = classifyGeminiApiError(
    { status: 404, message: "model not found" },
    "generation",
  );
  assert.equal(invalid404.code, "INVALID_REQUEST");
  assert.equal(invalid404.retryable, false);
  assert.equal(invalid404.httpStatus, 422);
  assert.match(invalid404.message, /generation request payload/i);
});

test("buildGeminiDiagnosticLog outputs strictly allowlisted fields and excludes secrets and user content", () => {
  const secretToken = "AIzaSySecretApiKey1234567890";
  const userQuestion = "What is the BSGS algorithm complexity in my PDF?";
  const rawError = Object.assign(
    new TypeError(
      `fetch failed for ?key=${secretToken} question=${userQuestion} vector=[0.12,0.34]`,
    ),
    {
      status: 503,
      cause: Object.assign(
        new Error(`Authorization: Bearer ${secretToken} pdf=secret_text`),
        {
          name: "ConnectTimeoutError",
          code: "UND_ERR_CONNECT_TIMEOUT",
        },
      ),
    },
  );

  const classified = classifyGeminiApiError(rawError, "generation");
  const entry = buildGeminiDiagnosticLog({
    operation: "generation",
    model: "gemini-3.8-flash",
    attempt: 1,
    durationMs: 1234.6,
    rawError,
    classifiedError: classified,
  });

  assert.deepEqual(Object.keys(entry).sort(), [
    "attempt",
    "causeCode",
    "configuredTimeoutMs",
    "durationMs",
    "errorCategory",
    "errorName",
    "event",
    "googleErrorStatus",
    "httpStatus",
    "model",
    "operation",
    "remainingDeadlineMs",
    "retryable",
  ]);
  assert.equal(entry.event, "gemini_request_failed");
  assert.equal(entry.operation, "generation");
  assert.equal(entry.model, "gemini-3.8-flash");
  assert.equal(entry.attempt, 1);
  assert.equal(entry.durationMs, 1235);
  assert.equal(entry.configuredTimeoutMs, null);
  assert.equal(entry.remainingDeadlineMs, null);
  assert.equal(entry.httpStatus, 503);
  assert.equal(entry.googleErrorStatus, null);
  assert.equal(entry.errorName, "TypeError");
  assert.equal(entry.errorCategory, "TIMEOUT");
  assert.equal(entry.causeCode, "UND_ERR_CONNECT_TIMEOUT");

  const serialized = JSON.stringify(entry);
  assert.ok(!serialized.includes(secretToken));
  assert.ok(!serialized.includes("BSGS"));
  assert.ok(!serialized.includes("0.12"));
  assert.ok(!serialized.includes("Bearer"));

  const apiError = Object.assign(
    new Error(
      JSON.stringify({
        error: {
          code: 503,
          status: "UNAVAILABLE",
          message: `High demand for prompt ${userQuestion} key=${secretToken}`,
        },
      }),
    ),
    { name: "ApiError", status: 503 },
  );
  const apiClassified = classifyGeminiApiError(apiError, "generation");
  const apiEntry = buildGeminiDiagnosticLog({
    operation: "generation",
    model: "gemini-3.8-flash",
    attempt: 2,
    durationMs: 412,
    rawError: apiError,
    classifiedError: apiClassified,
    configuredTimeoutMs: 38_000,
    remainingDeadlineMs: 44_200,
  });
  assert.equal(apiEntry.httpStatus, 503);
  assert.equal(apiEntry.googleErrorStatus, "UNAVAILABLE");
  assert.equal(apiEntry.errorCategory, "TRANSIENT_API_ERROR");
  assert.equal(apiEntry.causeCode, "UPSTREAM_TRANSIENT_ERROR");
  assert.equal(apiEntry.configuredTimeoutMs, 38_000);
  assert.equal(apiEntry.remainingDeadlineMs, 44_200);
  assert.equal(apiEntry.retryable, true);
  assert.equal(apiEntry.attempt, 2);
  assert.equal(apiEntry.durationMs, 412);
  const serializedApi = JSON.stringify(apiEntry);
  assert.ok(!serializedApi.includes(secretToken));
  assert.ok(!serializedApi.includes("BSGS"));
});

test("RAG prompt, citations, and ChatMessageList distinguish PDF and Note sources cleanly", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const ts = await import("typescript");

  const tsxCache = new Map<string, unknown>();
  const loadWorkspaceTsModule = <T,>(absPath: string): T => {
    if (tsxCache.has(absPath)) {
      return tsxCache.get(absPath) as T;
    }

    const source = fs.default.readFileSync(absPath, "utf8");
    const { outputText } = ts.default.transpileModule(source, {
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
            children?: import("react").ReactNode;
          }) => React.default.createElement("a", { href, ...rest }, children),
        };
      }

      if (specifier.startsWith("@/")) {
        const base = path.default.resolve(
          process.cwd(),
          "src",
          specifier.slice(2),
        );
        for (const candidate of [base, `${base}.tsx`, `${base}.ts`]) {
          if (
            fs.default.existsSync(candidate) &&
            fs.default.statSync(candidate).isFile()
          ) {
            return loadWorkspaceTsModule(candidate);
          }
        }
      }

      if (specifier.startsWith(".")) {
        const base = path.default.resolve(path.default.dirname(absPath), specifier);
        for (const candidate of [base, `${base}.tsx`, `${base}.ts`]) {
          if (
            fs.default.existsSync(candidate) &&
            fs.default.statSync(candidate).isFile()
          ) {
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
    factory(
      mod.exports,
      localRequire,
      mod,
      absPath,
      path.default.dirname(absPath),
    );
    tsxCache.set(absPath, mod.exports);
    return mod.exports as T;
  };

  const pdfMatch = makeMatch({
    chunkId: "11111111-1111-4111-8111-111111111111",
    documentTitle: "OS Paper",
    fileName: "os-paper.pdf",
    sourceType: "pdf",
    noteId: null,
    pageNumber: 7,
    chunkIndex: 2,
    similarity: 0.9,
  });
  const noteMatch = makeMatch({
    chunkId: "22222222-2222-4222-8222-222222222222",
    documentId: "33333333-3333-4333-8333-333333333333",
    documentTitle: "Virtual Memory Summary",
    fileName: "note.md",
    sourceType: "note",
    noteId: "44444444-4444-4444-8444-444444444444",
    pageNumber: null,
    chunkIndex: 0,
    content: "TLB caches recent virtual-to-physical translations.",
    similarity: 0.87,
  });

  const citations = toChatCitations([pdfMatch, noteMatch]);
  assert.equal(citations[0]?.sourceType, "pdf");
  assert.equal(citations[1]?.sourceType, "note");
  assert.equal(
    citations[1]?.noteId,
    "44444444-4444-4444-8444-444444444444",
  );

  const prompt = buildGroundedRagPrompt({
    question: "How does virtual memory translate addresses?",
    citations,
  });
  assert.match(prompt, /Type: PDF \| Title: OS Paper \| File: os-paper\.pdf \| Page 7/);
  assert.match(
    prompt,
    /Type: Note \| Title: Virtual Memory Summary \| Note ID: 44444444-4444-4444-8444-444444444444 \| Chunk 0/,
  );
  assert.equal(prompt.includes("note.md"), false);

  const { ChatMessageList } = loadWorkspaceTsModule<
    typeof import("../../../features/chat/components/chat-message-list")
  >(
    path.default.resolve(
      process.cwd(),
      "src/features/chat/components/chat-message-list.tsx",
    ),
  );
  const html = renderToStaticMarkup(
    React.default.createElement(ChatMessageList, {
      messages: [
        {
          id: "msg-1",
          conversationId: "conv-1",
          role: "assistant",
          content: "Grounded answer citing [Source 1] and [Source 2].",
          createdAt: "2026-12-19T10:00:00Z",
          sources: [
            ...citations,
            {
              citationNumber: 3,
              chunkId: "66666666-6666-4666-8666-666666666666",
              documentId: "77777777-7777-4777-8777-777777777777",
              documentTitle: "Removed Note",
              fileName: "note.md",
              sourceType: "note",
              noteId: null,
              chunkIndex: 0,
              pageNumber: null,
              content: "Orphan excerpt.",
              similarity: 0.65,
            },
          ],
        },
        {
          id: "msg-deleted",
          conversationId: "conv-1",
          role: "assistant",
          content: "Earlier answer referencing [Source 1].",
          createdAt: "2026-12-19T10:05:00Z",
          sources: [],
        },
      ],
      isLoadingThread: false,
      threadError: null,
      isSending: false,
      pendingQuestion: null,
      indexedDocumentCount: 2,
      onSelectStarterPrompt: () => undefined,
      onRetryLoadThread: () => undefined,
    }),
  );

  assert.match(html, /Open PDF \(p\. 7\)/);
  assert.match(
    html,
    /\/dashboard\/notes\?note=44444444-4444-4444-8444-444444444444/,
  );
  assert.match(html, /Open note/);
  assert.match(html, /Note unavailable/);
  assert.match(html, /referenced document or note may have been deleted/i);
});

test("Gemini generation retries, backoff/Retry-After, permanent errors, cancellation, shared deadlines, and sanitized logs", async () => {
  const Module = await import("node:module");
  const path = await import("node:path");

  const prevApiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "unit-test-secret-key-do-not-log";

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
      return path.resolve(process.cwd(), "src/types/chat.ts");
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

  const googleGenAiPath = require.resolve("@google/genai");
  const originalGoogleGenAiCache = require.cache[googleGenAiPath];

  let nextGenerateHandlers: Array<
    (args: {
      model?: string;
      contents?: string;
      config?: {
        systemInstruction?: string;
        temperature?: number;
        maxOutputTokens?: number;
        thinkingConfig?: { thinkingLevel?: string };
        abortSignal?: AbortSignal;
      };
    }) => Promise<{
      text?: string;
      candidates?: Array<{ finishReason?: string }>;
    }>
  > = [];
  const capturedGenerateConfigs: Array<Record<string, unknown>> = [];

  require.cache[googleGenAiPath] = {
    id: googleGenAiPath,
    filename: googleGenAiPath,
    loaded: true,
    exports: {
      GoogleGenAI: class MockGoogleGenAI {
        models = {
          countTokens: async () => ({ totalTokens: 5 }),
          embedContent: async () => ({
            embeddings: [
              {
                values: Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0)),
              },
            ],
          }),
          generateContent: async (args: {
            model?: string;
            contents?: string;
            config?: {
              systemInstruction?: string;
              temperature?: number;
              maxOutputTokens?: number;
              thinkingConfig?: { thinkingLevel?: string };
              abortSignal?: AbortSignal;
            };
          }) => {
            if (args.config) {
              capturedGenerateConfigs.push(args.config as Record<string, unknown>);
            }
            const handler = nextGenerateHandlers.shift();
            if (!handler) {
              throw new Error("No mock generateContent handler queued.");
            }
            return handler(args);
          },
        };
      },
    },
  } as unknown as NodeJS.Module;

  const clientPath = path.resolve(process.cwd(), "src/lib/gemini/client.ts");
  const genPath = path.resolve(process.cwd(), "src/lib/gemini/generation.ts");
  const ragPath = path.resolve(process.cwd(), "src/services/ai/rag-chat.ts");
  const embPath = path.resolve(process.cwd(), "src/lib/gemini/embeddings.ts");
  const validationPath = path.resolve(
    process.cwd(),
    "src/lib/gemini/validation.ts",
  );
  const originalValidationCache = require.cache[validationPath];
  require.cache[validationPath] = {
    id: validationPath,
    filename: validationPath,
    loaded: true,
    exports: geminiValidation,
  } as unknown as NodeJS.Module;
  delete require.cache[clientPath];
  delete require.cache[genPath];
  delete require.cache[ragPath];
  delete require.cache[embPath];

  const originalConsoleError = console.error;
  const loggedLines: string[] = [];
  console.error = (...args: unknown[]) => {
    loggedLines.push(args.map((a) => String(a)).join(" "));
  };

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { runGeminiWithRetries } = require(clientPath) as typeof import("../../gemini/client");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { generateRagAnswer } = require(genPath) as typeof import("../../gemini/generation");

    const sampleCitation = {
      ...toChatCitations([makeMatch()])[0]!,
    };

    // 1. 503 followed by successful retry
    loggedLines.length = 0;
    nextGenerateHandlers = [
      async () => {
        throw Object.assign(
          new Error(
            JSON.stringify({
              error: {
                code: 503,
                status: "UNAVAILABLE",
                message: "Model overloaded; prompt secret_user_doc_text",
              },
            }),
          ),
          { name: "ApiError", status: 503 },
        );
      },
      async () => ({
        text: "Recovered after one 503 [Source 1].",
        candidates: [{ finishReason: "STOP" }],
      }),
    ];
    const okAfterOne = await generateRagAnswer({
      question: "Explain CPU slices?",
      citations: [sampleCitation],
    });
    assert.equal(okAfterOne.answer, "Recovered after one 503 [Source 1].");
    assert.equal(loggedLines.length, 1);
    const parsedLog1 = JSON.parse(
      loggedLines[0]!.replace(/^\[Gemini\]\s*/, ""),
    ) as Record<string, unknown>;
    assert.equal(parsedLog1.httpStatus, 503);
    assert.equal(parsedLog1.googleErrorStatus, "UNAVAILABLE");
    assert.equal(parsedLog1.errorCategory, "TRANSIENT_API_ERROR");
    assert.equal(parsedLog1.causeCode, "UPSTREAM_TRANSIENT_ERROR");
    assert.equal(parsedLog1.configuredTimeoutMs, 38_000);
    assert.ok((parsedLog1.remainingDeadlineMs as number) > 40_000);
    assert.equal(parsedLog1.attempt, 1);
    assert.equal(parsedLog1.retryable, true);
    assert.ok(!loggedLines[0]!.includes("secret_user_doc_text"));
    assert.ok(!loggedLines[0]!.includes("unit-test-secret-key"));

    // 2. Two consecutive 503 failures followed by 3rd attempt success (CHAT_GENERATION_MAX_RETRIES = 2)
    loggedLines.length = 0;
    const make503 = () =>
      Object.assign(
        new Error(
          JSON.stringify({
            error: {
              code: 503,
              status: "UNAVAILABLE",
              message: "Temporary spike",
            },
          }),
        ),
        { name: "ApiError", status: 503 },
      );
    nextGenerateHandlers = [
      async () => {
        throw make503();
      },
      async () => {
        throw make503();
      },
      async () => ({
        text: "Succeeded on 3rd attempt [Source 1].",
        candidates: [{ finishReason: "STOP" }],
      }),
    ];
    const okAfterTwo = await generateRagAnswer({
      question: "Explain CPU slices?",
      citations: [sampleCitation],
    });
    assert.equal(okAfterTwo.answer, "Succeeded on 3rd attempt [Source 1].");
    assert.equal(loggedLines.length, 2);

    // 3. Exhausted retries (3 consecutive 503 failures -> 3 logged attempts)
    loggedLines.length = 0;
    nextGenerateHandlers = [
      async () => {
        throw make503();
      },
      async () => {
        throw make503();
      },
      async () => {
        throw make503();
      },
    ];
    await assert.rejects(
      () =>
        generateRagAnswer({
          question: "Explain CPU slices?",
          citations: [sampleCitation],
        }),
      (err: unknown) =>
        err instanceof GeminiEmbeddingError &&
        err.code === "TRANSIENT_API_ERROR" &&
        err.retryable === true,
    );
    assert.equal(loggedLines.length, 3);
    assert.deepEqual(
      loggedLines.map(
        (line) =>
          (
            JSON.parse(line.replace(/^\[Gemini\]\s*/, "")) as {
              attempt: number;
            }
          ).attempt,
      ),
      [1, 2, 3],
    );

    // 4. 429 handling (retried with Retry-After / RetryInfo honored)
    loggedLines.length = 0;
    nextGenerateHandlers = [
      async () => {
        throw Object.assign(
          new Error(
            JSON.stringify({
              error: {
                code: 429,
                status: "RESOURCE_EXHAUSTED",
                message: "Quota exhausted",
                details: [
                  {
                    "@type": "type.googleapis.com/google.rpc.RetryInfo",
                    retryDelay: "1.2s",
                  },
                ],
              },
            }),
          ),
          { name: "ApiError", status: 429 },
        );
      },
      async () => ({
        text: "Recovered after 429 [Source 1].",
        candidates: [{ finishReason: "STOP" }],
      }),
    ];
    const start429Ms = Date.now();
    const okAfter429 = await generateRagAnswer({
      question: "Explain CPU slices?",
      citations: [sampleCitation],
    });
    assert.ok(Date.now() - start429Ms >= 1_000);
    assert.equal(okAfter429.answer, "Recovered after 429 [Source 1].");
    const parsed429 = JSON.parse(
      loggedLines[0]!.replace(/^\[Gemini\]\s*/, ""),
    ) as Record<string, unknown>;
    assert.equal(parsed429.httpStatus, 429);
    assert.equal(parsed429.googleErrorStatus, "RESOURCE_EXHAUSTED");
    assert.equal(parsed429.errorCategory, "RATE_LIMITED");

    // 4. Permanent 400 error is NOT retried (1 attempt only)
    let badReqCalls = 0;
    await assert.rejects(
      () =>
        runGeminiWithRetries(
          async () => {
            badReqCalls += 1;
            throw Object.assign(
              new Error(
                JSON.stringify({
                  error: {
                    code: 400,
                    status: "INVALID_ARGUMENT",
                    message: "Bad payload",
                  },
                }),
              ),
              { name: "ApiError", status: 400 },
            );
          },
          {
            deadlineMs: Date.now() + 20_000,
            maxRetries: 2,
            operationType: "generation",
            model: "gemini-3.8-flash",
          },
        ),
      (err: unknown) =>
        err instanceof GeminiEmbeddingError &&
        err.code === "INVALID_REQUEST" &&
        err.retryable === false,
    );
    assert.equal(badReqCalls, 1);

    // 5. Authentication failures (401/403) are NOT retried & classify as AUTH_ERROR
    let authCalls = 0;
    await assert.rejects(
      () =>
        runGeminiWithRetries(
          async () => {
            authCalls += 1;
            throw Object.assign(
              new Error(
                JSON.stringify({
                  error: {
                    code: 401,
                    status: "UNAUTHENTICATED",
                    message: "Invalid API key",
                  },
                }),
              ),
              { name: "ApiError", status: 401 },
            );
          },
          {
            deadlineMs: Date.now() + 20_000,
            maxRetries: 2,
            operationType: "generation",
            model: "gemini-3.8-flash",
          },
        ),
      (err: unknown) =>
        err instanceof GeminiEmbeddingError &&
        err.code === "AUTH_ERROR" &&
        err.retryable === false,
    );
    assert.equal(authCalls, 1);

    // 6. Request cancellation mid-backoff stops immediately without running attempt 2
    const abortController = new AbortController();
    let abortedAttempts = 0;
    setTimeout(() => abortController.abort(), 60);
    const abortStartMs = Date.now();
    await assert.rejects(
      () =>
        runGeminiWithRetries(
          async () => {
            abortedAttempts += 1;
            throw make503();
          },
          {
            deadlineMs: Date.now() + 20_000,
            maxRetries: 2,
            abortSignal: abortController.signal,
            operationType: "generation",
            model: "gemini-3.8-flash",
          },
        ),
      (err: unknown) =>
        err instanceof GeminiEmbeddingError && err.code === "TIMEOUT",
    );
    assert.equal(abortedAttempts, 1);
    assert.ok(Date.now() - abortStartMs < 800);

    // 7. Deadline exhaustion prevents retrying when remaining budget cannot cover backoff + attempt
    let tightDeadlineCalls = 0;
    await assert.rejects(
      () =>
        runGeminiWithRetries(
          async () => {
            tightDeadlineCalls += 1;
            throw make503();
          },
          {
            deadlineMs: Date.now() + 1_500,
            maxRetries: 2,
            requestTimeoutMs: 25_000,
            operationType: "generation",
            model: "gemini-3.8-flash",
          },
        ),
      (err: unknown) =>
        err instanceof GeminiEmbeddingError &&
        err.code === "TRANSIENT_API_ERROR",
    );
    assert.equal(tightDeadlineCalls, 1);

    // 9. Shared deadline inside askRagAssistant caps generation to remaining budget
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { askRagAssistant } = require(ragPath) as typeof import("../../../services/ai/rag-chat");
    let generationAttemptStartedAt = 0;
    loggedLines.length = 0;
    nextGenerateHandlers = [
      async () => {
        generationAttemptStartedAt = Date.now();
        throw make503();
      },
    ];
    const sharedDeadlineMs = Date.now() + 1_600;
    const mockContext = {
      user: { id: "11111111-1111-4111-8111-111111111111", email: "a@b.com" },
      supabase: {
        rpc: async () => ({
          data: [
            {
              chunk_id: "11111111-1111-4111-8111-111111111111",
              document_id: "22222222-2222-4222-8222-222222222222",
              document_title: "OS Notes",
              file_name: "os.pdf",
              source_type: "pdf",
              note_id: null,
              chunk_index: 0,
              page_number: 1,
              content: "Scheduler excerpt.",
              token_count: 4,
              similarity: 0.9,
            },
          ],
          error: null,
        }),
      },
    } as unknown as NonNullable<Parameters<typeof askRagAssistant>[1]>["context"];

    const ragFailure = await askRagAssistant(
      { question: "What is the scheduler?" },
      {
        context: mockContext,
        deadlineMs: sharedDeadlineMs,
      },
    );
    assert.equal(ragFailure.ok, false);
    if (!ragFailure.ok) {
      assert.equal(ragFailure.code, "AI_UNAVAILABLE");
    }
    assert.ok(generationAttemptStartedAt > 0);
    assert.equal(nextGenerateHandlers.length, 0);
    const sharedEntry = JSON.parse(
      loggedLines[0]!.replace(/^\[Gemini\]\s*/, ""),
    ) as Record<string, unknown>;
    assert.equal(sharedEntry.causeCode, "UPSTREAM_TRANSIENT_ERROR");
    assert.ok(typeof sharedEntry.configuredTimeoutMs === "number");
    assert.ok((sharedEntry.configuredTimeoutMs as number) <= 1_600);
    assert.ok(typeof sharedEntry.remainingDeadlineMs === "number");

    // 10. Thinking configuration, 38s timeout budget, and ATTEMPT_TIMEOUT retry policy
    capturedGenerateConfigs.length = 0;
    loggedLines.length = 0;
    nextGenerateHandlers = [
      async ({ config }) => {
        assert.deepEqual(config?.thinkingConfig, { thinkingLevel: "LOW" });
        assert.equal(config?.temperature, 0.2);
        assert.equal(config?.maxOutputTokens, 1_536);
        assert.ok(config?.abortSignal);
        return {
          text: "Low-thinking grounded answer [Source 1].",
          candidates: [{ finishReason: "STOP" }],
        };
      },
    ];
    const okThinking = await generateRagAnswer({
      question: "How does thinking config work?",
      citations: [sampleCitation],
    });
    assert.equal(okThinking.answer, "Low-thinking grounded answer [Source 1].");
    assert.equal(capturedGenerateConfigs.length, 1);

    // 11. Attempt 1 timeout with <18s remaining stops without retrying (ATTEMPT_TIMEOUT)
    const rejectOnAbort = (signal?: AbortSignal) =>
      new Promise<never>((_, reject) => {
        if (signal?.aborted) {
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        signal?.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        );
      });

    loggedLines.length = 0;
    let insufficientBudgetCalls = 0;
    nextGenerateHandlers = [
      async ({ config }) => {
        insufficientBudgetCalls += 1;
        return rejectOnAbort(config?.abortSignal);
      },
    ];
    await assert.rejects(
      () =>
        generateRagAnswer({
          question: "Explain slow query?",
          citations: [sampleCitation],
          requestTimeoutMs: 80,
          deadlineMs: Date.now() + 3_000,
        }),
      (err: unknown) =>
        err instanceof GeminiEmbeddingError && err.code === "TIMEOUT",
    );
    assert.equal(insufficientBudgetCalls, 1);
    assert.equal(loggedLines.length, 1);
    const attemptTimeoutLog = JSON.parse(
      loggedLines[0]!.replace(/^\[Gemini\]\s*/, ""),
    ) as Record<string, unknown>;
    assert.equal(attemptTimeoutLog.causeCode, "ATTEMPT_TIMEOUT");
    assert.equal(attemptTimeoutLog.configuredTimeoutMs, 80);
    assert.ok((attemptTimeoutLog.remainingDeadlineMs as number) > 500);

    // 12. Attempt 1 timeout with >=18s remaining retries Attempt 2 cleanly
    loggedLines.length = 0;
    nextGenerateHandlers = [
      async ({ config }) => rejectOnAbort(config?.abortSignal),
      async () => ({
        text: "Recovered on attempt 2 after sufficient remaining budget [Source 1].",
        candidates: [{ finishReason: "STOP" }],
      }),
    ];
    const okAfterTimeoutRetry = await generateRagAnswer({
      question: "Explain slow query with sufficient budget?",
      citations: [sampleCitation],
      requestTimeoutMs: 70,
      deadlineMs: Date.now() + 26_000,
    });
    assert.equal(
      okAfterTimeoutRetry.answer,
      "Recovered on attempt 2 after sufficient remaining budget [Source 1].",
    );
    assert.equal(loggedLines.length, 1);
    const retryTimeoutLog = JSON.parse(
      loggedLines[0]!.replace(/^\[Gemini\]\s*/, ""),
    ) as Record<string, unknown>;
    assert.equal(retryTimeoutLog.causeCode, "ATTEMPT_TIMEOUT");

    // 13. Clamped deadline timeout logs DEADLINE_EXCEEDED
    loggedLines.length = 0;
    nextGenerateHandlers = [
      async ({ config }) => rejectOnAbort(config?.abortSignal),
    ];
    await assert.rejects(
      () =>
        generateRagAnswer({
          question: "Deadline clamped question?",
          citations: [sampleCitation],
          requestTimeoutMs: 38_000,
          deadlineMs: Date.now() + 90,
        }),
      (err: unknown) =>
        err instanceof GeminiEmbeddingError && err.code === "TIMEOUT",
    );
    const clampedLog = JSON.parse(
      loggedLines[0]!.replace(/^\[Gemini\]\s*/, ""),
    ) as Record<string, unknown>;
    assert.equal(clampedLog.causeCode, "DEADLINE_EXCEEDED");
    assert.ok((clampedLog.configuredTimeoutMs as number) <= 95);

    // 14. Client cancellation logs CLIENT_ABORTED and stops immediately
    loggedLines.length = 0;
    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
      () =>
        generateRagAnswer({
          question: "Cancelled question?",
          citations: [sampleCitation],
          abortSignal: preAborted.signal,
        }),
      (err: unknown) =>
        err instanceof GeminiEmbeddingError && err.code === "TIMEOUT",
    );
    const clientAbortedLog = JSON.parse(
      loggedLines[0]!.replace(/^\[Gemini\]\s*/, ""),
    ) as Record<string, unknown>;
    assert.equal(clientAbortedLog.causeCode, "CLIENT_ABORTED");

    // 15. History character limit preserves newest turns & retrieved sources untouched
    const oversizedSource = "Critical authoritative source excerpt about B-Trees.";
    const oversizedPrompt = buildGroundedRagPrompt({
      question: "Summarize B-Trees.",
      citations: toChatCitations([
        makeMatch({ content: oversizedSource }),
      ]),
      history: [
        { role: "user", content: "Oldest turn " + "a".repeat(3_500) },
        { role: "assistant", content: "Old reply " + "b".repeat(3_500) },
        { role: "user", content: "Recent question about indexing." },
        { role: "assistant", content: "Recent grounded reply [Source 1]." },
      ],
    });
    const historySectionStart = oversizedPrompt.indexOf("CONVERSATION HISTORY:\n");
    const sourcesSectionStart = oversizedPrompt.indexOf("\n\nRETRIEVED SOURCES:\n");
    assert.ok(historySectionStart === 0 && sourcesSectionStart > 0);
    const historyBody = oversizedPrompt.slice(
      "CONVERSATION HISTORY:\n".length,
      sourcesSectionStart,
    );
    assert.ok(historyBody.length <= CHAT_HISTORY_MAX_CHARS);
    assert.match(historyBody, /Recent grounded reply/);
    assert.ok(!historyBody.includes("Oldest turn"));
    assert.ok(oversizedPrompt.includes(oversizedSource));
  } finally {
    console.error = originalConsoleError;
    nodeModule._resolveFilename = originalResolve;
    if (originalGoogleGenAiCache) {
      require.cache[googleGenAiPath] = originalGoogleGenAiCache;
    } else {
      delete require.cache[googleGenAiPath];
    }
    delete require.cache[clientPath];
    delete require.cache[genPath];
    delete require.cache[ragPath];
    delete require.cache[embPath];
    if (originalValidationCache) {
      require.cache[validationPath] = originalValidationCache;
    } else {
      delete require.cache[validationPath];
    }
    if (prevApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = prevApiKey;
    }
  }
});
