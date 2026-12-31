# Second Brain — API Contract

---

## Conventions

- **Base Path**: `/api` (Next.js App Router Route Handlers under `src/app/api/`)
- **Data Format**: `application/json; charset=utf-8`
- **Caching**: Protected endpoints return `Cache-Control: no-store`.
- **Authentication**: Protected endpoints resolve the authenticated user via `getAuthenticatedContext()` (`supabase.auth.getUser()` + `supabase.auth.getClaims()`) using session cookies before reading request bodies or querying data. Unauthenticated requests or incomplete password-recovery sessions (`sb_recovery_only` cookie or `recovery` AMR claim) return `401 Unauthorized` (`{ "error": "..." }` or `{ "error": "...", "code": "UNAUTHORIZED" }`).
- **Rate Limiting Note**: Upstream Gemini HTTP `429` limits are surfaced cleanly; application-level distributed rate limiting (e.g., Redis/Upstash or edge quotas) is documented as a future hardening enhancement and is not bundled.

---

## Implemented Endpoints

### Health Check
- `GET /api/health/supabase` — Checks Supabase env configuration, server client initialization, and Auth health endpoint reachability (`Cache-Control: no-store`).

### Documents (Task 007)
- `GET /api/documents` — List authenticated user's documents ordered by `created_at DESC`.
- `POST /api/documents/prepare` — Validate PDF metadata (`fileName`, `fileSize <= 25 MiB`, `mimeType = "application/pdf"`), insert a `public.documents` row (`status = 'uploading'`) owned by `auth.uid()`, and return `{ documentId, filePath, signedUrl, token }`.
- `POST /api/documents/[id]/finalize` — Verify the object exists in private Storage, inspect bytes `0..4` for the `%PDF-` header, and transition `status` to `'ready'` (or clean up & mark `'failed'` on invalid content).
- `POST /api/documents/[id]/abort` — Clean up partial Storage objects and remove or mark `'failed'` an aborted/interrupted upload. Accepts an optional JSON body (`max 16 KiB`: `{ reason?: string, removeRecord?: boolean }`); empty bodies fall back to defaults (`200 OK`), while non-empty malformed or non-object JSON returns `400 Bad Request` (`Cache-Control: no-store`).
- `GET /api/documents/[id]/download` — Verify ownership and `status = 'ready'`, returning a 60-second signed Storage URL (`?download=1` adds attachment filename disposition).
- `DELETE /api/documents/[id]` — Delete the Storage object first (tolerating already-absent objects for retry safety) and delete the `public.documents` record.

### Document Extraction (Task 008)
- `POST /api/documents/[id]/process` — Atomically claim a `ready` or `failed` document (or reclaim a stale `processing` lock older than 3 minutes) with a `processing_attempt_id` fencing token, download the private PDF under user RLS, extract per-page text with `unpdf` (bounded by page count, pixel area, UTF-8 text byte limits, and timeout guards), and atomically replace `public.document_pages` rows via `public.replace_document_pages` (invalidating any stale staged or published chunks) (`200 OK` with `{ document, extraction: { pageCount, totalCharCount, totalBytes, warning } }`, `409 Conflict` if already processing/embedding/superseded, `422` for unprocessable PDFs, `504` on timeout).

### Document Chunking & Vector Embeddings (Task 009)
- `POST /api/documents/[id]/embed` — Accepts optional `{ attemptId?: string, force?: boolean }`. Validates authenticated ownership, chunks extracted `document_pages` deterministically within page bounds (rejecting zero-chunk documents with `422`), acquires/resumes an `embedding_attempt_id` fencing token via `claim_or_resume_document_embedding`, validates input tokens via `countTokens` on `gemini-embedding-2`, generates separate 768-dimensional unit-normalized embeddings in small batches (`15` chunks/batch, up to `4` batches per serverless slice), persists batches to `document_chunk_staging`, and atomically publishes completed `0..N-1` chunks to `document_chunks` via `publish_staged_document_chunks` (`200 OK` with `{ document, embedding: { done, attemptId, processedChunks, totalChunks, model, dimensions } }`, `409 Conflict` on concurrent/stale attempt, `422` on chunk/token limits, `429`/`502`/`503`/`504` on Gemini failures).

### Semantic Search (Task 010)
- `POST /api/search` — Authenticated semantic vector similarity search across the signed-in user's published document chunks (`runtime = "nodejs"`, `dynamic = "force-dynamic"`, `maxDuration = 30`, `Cache-Control: no-store`).
  - **Authentication**: Resolves session cookies via `getAuthenticatedContext()` (`supabase.auth.getUser()`) before processing search payloads; unauthenticated requests return `401` (`{ error, code: "UNAUTHORIZED" }`).
  - **Request Body (`application/json`)**:
    - `query` (`string`, required): NUL-stripped and whitespace-normalized; `2..500` characters.
    - `matchThreshold` (`number | string`, optional, default `0.45`): finite cosine similarity threshold in `[0.0, 1.0]`.
    - `matchCount` (`number | string`, optional, default `8`): integer result limit in `[1, 25]`.
    - `sourceTypes` (`("pdf" | "note")[]`, optional): filter by source type (`["pdf"]`, `["note"]`, or omitted/`[]` for both).
  - **Execution**: Generates a server-side 768-dimensional L2-normalized query vector using `gemini-embedding-2` with prompt prefix `task: search result | query: ${query}` (`GEMINI_API_KEY` remains server-only) and queries `public.match_document_chunks` via Supabase RPC.
  - **Success Response (`200 OK`)**:
    - `{ query, matchThreshold, matchCount, sourceTypes, totalMatches, matches }`, where each item in `matches` contains `{ chunkId, documentId, documentTitle, fileName, sourceType, noteId, chunkIndex, pageNumber, content, tokenCount, similarity }`.
  - **Error Responses (`{ error: string, code: SearchErrorCode }`)**:
    - `401` (`UNAUTHORIZED`): Missing/invalid user session or SQLSTATE `42501`.
    - `400` (`INVALID_REQUEST`): Empty, malformed, or non-object JSON payload; invalid `query`, `matchThreshold`, or `matchCount`; token limit exceeded; or SQLSTATE `22023`.
    - `429` (`RATE_LIMITED`): Gemini query embedding rate limit exceeded.
    - `502` / `503` (`EMBEDDING_UNAVAILABLE`): Missing/invalid server `GEMINI_API_KEY` or upstream Gemini API/vector failure.
    - `504` (`TIMEOUT`): Query embedding deadline timeout or PostgreSQL RPC `5s` statement timeout (`57014`).
    - `500` (`SEARCH_FAILED`): Unexpected database/RPC error (internal SQL details withheld).

### Notes CRUD (Task 012 Stage 2D)

> **Migration dependency:** Notes API routes require `supabase/migrations/20261212100000_notes_knowledge_management.sql` to be applied to the target Supabase database.

All Notes routes set `dynamic = "force-dynamic"`, return `Cache-Control: no-store`, authenticate session cookies via `getAuthenticatedContext()` before reading request payloads or touching the database, and return `{ error: string, code: NoteErrorCode }` on error.

- `GET /api/notes` — List authenticated user's notes ordered by `is_pinned DESC, updated_at DESC, id DESC`.
  - **Query Parameters** (unsupported or duplicate keys return `400 INVALID_REQUEST`):
    - `query` (`string`, optional, max 200 chars): literal case-insensitive substring search across note `title` and `content`.
    - `tag` (`string`, optional, max 32 chars): trimmed lowercase tag containment filter.
    - `pinned` (`"true" | "false"`, optional): filter by pin state.
    - `limit` (`integer`, optional, `1..100`, default `50`).
  - **Success Response (`200 OK`)**: `{ notes: NoteSummary[], limit: number, hasMore: boolean }`.
  - **Errors**: `401 UNAUTHORIZED`, `400 INVALID_REQUEST`, `504 TIMEOUT`, `500 NOTE_FAILED`.

- `POST /api/notes` — Create a personal Markdown note (including empty drafts) and its backing `documents` row (`source_type = 'note'`) atomically via `public.create_note`.
  - **Request Body (`application/json`, max 512 KiB, optional / empty allowed as `{}`)**: `{ title?: string, content?: string, tags?: string[], isPinned?: boolean }` (unsupported keys rejected).
  - **Success Response (`201 Created`)**: `{ note: NoteRecord }`.
  - **Errors**: `401 UNAUTHORIZED`, `400 INVALID_REQUEST`, `413 PAYLOAD_TOO_LARGE`, `500 NOTE_FAILED`.

- `GET /api/notes/[id]` — Fetch a single authenticated user note by UUID.
  - **Success Response (`200 OK`)**: `{ note: NoteRecord }`.
  - **Errors**: `401 UNAUTHORIZED`, `400 INVALID_REQUEST`, `404 NOT_FOUND`, `500 NOTE_FAILED`.

- `PATCH /api/notes/[id]` — Update note content and/or metadata (`title`, `content`, `tags`, `isPinned`, optional `expectedContentVersion`) atomically via `public.update_note`. Preserves `contentVersion` and indexing state when only metadata changes or `title`/`content` are unchanged.
  - **Request Body (`application/json`, max 512 KiB)**: at least one of `{ title, content, tags, isPinned }`, plus optional positive integer `expectedContentVersion` (unsupported keys rejected).
  - **Success Response (`200 OK`)**: `{ note: NoteRecord }`.
  - **Errors**: `401 UNAUTHORIZED`, `400 INVALID_REQUEST`, `413 PAYLOAD_TOO_LARGE`, `404 NOT_FOUND`, `409 VERSION_CONFLICT`, `500 NOTE_FAILED`.

- `DELETE /api/notes/[id]` — Permanently delete an authenticated user note and its backing document/chunks atomically via `public.delete_note`.
  - **Success Response (`200 OK`)**: `{ deletedId: string }`.
  - **Errors**: `401 UNAUTHORIZED`, `400 INVALID_REQUEST`, `404 NOT_FOUND`, `500 NOTE_FAILED`.

- `POST /api/notes/[id]/embed` — Generate and atomically publish 768-dimensional `gemini-embedding-2` vectors for an authenticated user note (`runtime = "nodejs"`, `maxDuration = 60`).
  - **Request Body (`application/json`, max 512 KiB, optional / empty allowed as `{}`)**: `{ expectedContentVersion?: number, force?: boolean }` (unsupported keys rejected).
  - **Execution**: Rejects empty/whitespace-only drafts (`422 EMPTY_NOTE`), verifies `expectedContentVersion`, chunks Markdown via `chunkNoteContent()`, acquires a claim token via `public.claim_note_embedding` (short-circuiting idempotently if `already_ready = true`), embeds batches via `gemini-embedding-2`, and publishes atomically via `public.publish_note_chunks` fenced by `(attempt_id, content_version, content_hash)` (calling `fail_note_embedding` best-effort on generation failure).
  - **Success Response (`200 OK`)**: `{ note: NoteRecord, embedding: { done: true, attemptId, processedChunks, totalChunks, model, dimensions } }`.
  - **Errors**: `401 UNAUTHORIZED`, `400 INVALID_REQUEST`, `404 NOT_FOUND`, `409 VERSION_CONFLICT` / `EMBEDDING_IN_PROGRESS`, `413 PAYLOAD_TOO_LARGE`, `422 EMPTY_NOTE` / `TOKEN_LIMIT_EXCEEDED`, `429 RATE_LIMITED`, `502`/`503 EMBEDDING_UNAVAILABLE`, `504 TIMEOUT`, `500 NOTE_FAILED`.

### Grounded RAG Chat & Conversations (Task 011 & Task 012 Stage 2F)
All AI chat endpoints set `dynamic = "force-dynamic"`, return `Cache-Control: no-store`, authenticate via `getAuthenticatedContext()` prior to parsing request payloads, enforce bounded request bodies (`32 KiB`), and return `{ error: string, code: ChatErrorCode }` on failure.

- `POST /api/ai/ask` — Authenticated grounded RAG Q&A across indexed PDFs and Notes (`runtime = "nodejs"`, `maxDuration = 60`, `Cache-Control: no-store`).
  - **Request Body (`application/json`, max 32 KiB)**: `{ question: string (2..2000 chars), conversationId?: string (UUID), matchThreshold?: number | string (0.0..1.0, default 0.45), matchCount?: number | string (1..10, default 8) }`.
  - **Execution**:
    - Verifies optional existing conversation ownership (`404 NOT_FOUND` if missing or owned by another user) and loads up to `6` recent history turns (trimmed to `6,000` chars).
    - Retrieves ranked PDF and Note chunks via `searchUserDocuments()` within a shared `50s` total AI budget (`10s` headroom below Vercel's `60s` limit) and forwards client request cancellation (`request.signal`).
    - When retrieval returns `0` matches, returns a deterministic insufficient-evidence fallback without invoking Gemini generation.
    - Otherwise generates a grounded Markdown answer via `gemini-3.8-flash` (overridable via `GEMINI_CHAT_MODEL`) with `thinkingLevel: "LOW"`, `38s` per-attempt timeout, `47s` generation deadline cap, and up to `3` total attempts (exponential backoff + jitter respecting `Retry-After` / `RetryInfo` for transient failures).
    - Persists `conversations`, `messages`, and deduplicated `message_sources` only after generation succeeds, with compensating cleanup on partial write failure.
  - **Success Response (`200 OK`)**: `{ conversation, userMessage, assistantMessage, groundedMatchCount }`, where each citation in `sources` includes `sourceId?`, `sourceType` (`"pdf" | "note"`), `noteId`, `documentId`, `documentTitle`, `fileName`, `chunkId`, `chunkIndex`, `pageNumber`, `content`, and `similarity`.
  - **Errors**: `401 UNAUTHORIZED`, `400 INVALID_REQUEST`, `404 NOT_FOUND`, `413` oversized JSON (`INVALID_REQUEST`), `429 RATE_LIMITED`, `502`/`503 AI_UNAVAILABLE`, `504 TIMEOUT`, `500 CHAT_FAILED`.
- `GET /api/ai/conversations` — List authenticated user conversations ordered by `updated_at DESC` (`200 OK` `{ conversations }`).
- `GET /api/ai/conversations/[id]` — Fetch conversation metadata (`conversation`), chronological `messages`, and joined source-aware (`PDF` / `Note`) citations (`200 OK`, `400 INVALID_REQUEST`, `404 NOT_FOUND`).
- `PATCH /api/ai/conversations/[id]` — Rename a user-owned conversation (`{ title: string (1..120 chars) }`, `200 OK` `{ conversation }`, `400`/`404`).
- `DELETE /api/ai/conversations/[id]` — Delete a user-owned conversation and cascade-remove its messages and citation links (`200 OK` `{ deletedId }`, `400`/`404`).

---

## Future Hardening & Planned Endpoints

- Hybrid keyword (`tsvector`) + vector search extensions across PDFs and Notes.
- Distributed per-user rate limiting (e.g., Redis/Upstash or edge quota enforcement) across AI generation, search, extraction, and embedding routes.
