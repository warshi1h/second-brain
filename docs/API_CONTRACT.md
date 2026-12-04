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
- `POST /api/documents/[id]/process` — Atomically claim a `ready` or `failed` document (or reclaim a stale `processing` lock older than 3 minutes) with a `processing_attempt_id` fencing token, download the private PDF under user RLS, extract per-page text with `unpdf` (bounded by page count, pixel area, UTF-8 text byte limits, and timeout guards), and atomically replace `public.document_pages` rows via `public.replace_document_pages` (`200 OK` with `{ document, extraction: { pageCount, totalCharCount, totalBytes, warning } }`, `409 Conflict` if already processing/superseded, `422` for unprocessable PDFs, `504` on timeout).

---

## Planned Endpoints (Future Phases)

- `POST /api/documents/[id]/chunk` — Chunk extracted `document_pages` text and generate 768-dimensional embeddings via Gemini.
- `POST /api/search` — Hybrid keyword + vector similarity search across `document_chunks`.
- `POST /api/ai/ask` — Grounded Q&A with source citations (`conversations`, `messages`, `message_sources`).
