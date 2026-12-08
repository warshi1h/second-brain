# Second Brain — API Contract

---

## Conventions

- **Base Path**: `/api` (Next.js App Router Route Handlers under `src/app/api/`)
- **Data Format**: `application/json; charset=utf-8`
- **Authentication**: Protected endpoints resolve the authenticated user via `supabase.auth.getUser()` using session cookies; unauthenticated requests return `401 Unauthorized` (`{ "error": "..." }`).

---

## Implemented Endpoints

### Health Check
- `GET /api/health/supabase` — Checks Supabase env configuration, server client initialization, and Auth health endpoint reachability (`Cache-Control: no-store`).

### Documents (Task 007)
- `GET /api/documents` — List authenticated user's documents ordered by `created_at DESC`.
- `POST /api/documents/prepare` — Validate PDF metadata (`fileName`, `fileSize <= 25 MiB`, `mimeType = "application/pdf"`), insert a `public.documents` row (`status = 'uploading'`) owned by `auth.uid()`, and return `{ documentId, filePath, signedUrl, token }`.
- `POST /api/documents/[id]/finalize` — Verify the object exists in private Storage, inspect bytes `0..4` for the `%PDF-` header, and transition `status` to `'ready'` (or clean up & mark `'failed'` on invalid content).
- `POST /api/documents/[id]/abort` — Clean up partial Storage objects and remove or mark `'failed'` an aborted/interrupted upload.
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
  - **Execution**: Generates a server-side 768-dimensional L2-normalized query vector using `gemini-embedding-2` with prompt prefix `task: search result | query: ${query}` (`GEMINI_API_KEY` remains server-only) and queries `public.match_document_chunks` via Supabase RPC.
  - **Success Response (`200 OK`)**:
    - `{ query, matchThreshold, matchCount, totalMatches, matches }`, where each item in `matches` contains `{ chunkId, documentId, documentTitle, fileName, chunkIndex, pageNumber, content, tokenCount, similarity }`.
  - **Error Responses (`{ error: string, code: SearchErrorCode }`)**:
    - `401` (`UNAUTHORIZED`): Missing/invalid user session or SQLSTATE `42501`.
    - `400` (`INVALID_REQUEST`): Empty, malformed, or non-object JSON payload; invalid `query`, `matchThreshold`, or `matchCount`; token limit exceeded; or SQLSTATE `22023`.
    - `429` (`RATE_LIMITED`): Gemini query embedding rate limit exceeded.
    - `502` / `503` (`EMBEDDING_UNAVAILABLE`): Missing/invalid server `GEMINI_API_KEY` or upstream Gemini API/vector failure.
    - `504` (`TIMEOUT`): Query embedding deadline timeout or PostgreSQL RPC `5s` statement timeout (`57014`).
    - `500` (`SEARCH_FAILED`): Unexpected database/RPC error (internal SQL details withheld).

---

## Planned Endpoints (Future Phases)

- `POST /api/ai/ask` — Grounded Q&A with source citations (`conversations`, `messages`, `message_sources`), optionally extending retrieval with hybrid keyword + vector search.
