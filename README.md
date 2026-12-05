# Second Brain

**A full-stack personal knowledge management application for securely storing PDFs, extracting structured page text, and generating vector embeddings for future retrieval-augmented generation (RAG).**

> **Project Status:** Authentication, private PDF upload/management, page-by-page PDF text extraction (`unpdf`), and chunking + 768-dimensional vector embedding ingestion (`gemini-embedding-2`) are implemented in the application codebase. Semantic search, RAG chat, and OCR are planned next.  
> **Migration Note:** The Task009 database migration ([`20261205100000_document_chunks_embedding_state.sql`](./supabase/migrations/20261205100000_document_chunks_embedding_state.sql)) is authored locally and pending review/push to the remote Supabase project.

---

## Problem Statement & Project Goals

Technical papers, lecture notes, and reference manuals are often scattered across files and difficult to query accurately without losing document provenance. Second Brain addresses this by building an end-to-end, user-isolated ingestion pipeline where every uploaded PDF is validated, parsed cleanly by page, chunked with deterministic overlap, and embedded into `pgvector` with strict page-level coordinates preserved for trustworthy citations.

**Core Engineering Goals:**

- **Strict User Isolation:** Enforce ownership in PostgreSQL and Supabase Storage via Row-Level Security (RLS) and user-scoped server clients—never exposing service-role credentials.
- **Reliable Asynchronous State Machines:** Use UUID fencing tokens (`processing_attempt_id`, `embedding_attempt_id`), stale-lock recovery, and staged atomic publication so concurrent requests or transient API errors never corrupt indexed data.
- **Citation-Ready Knowledge Storage:** Retain exact page numbers and contiguous chunk ordering throughout extraction, chunking, and vector persistence.

---

## Current Implemented Features

### Authentication & Protected Routes
- Email/password registration, sign-in, email confirmation handling (`/auth/confirm`), and sign-out via Supabase Auth SSR cookies.
- Session refresh proxy (`src/proxy.ts`) preserving Next.js Server Action responses while protecting `/dashboard` routes and redirecting authenticated users away from `/login` and `/signup`.
- Server-side `supabase.auth.getUser()` validation on all protected dashboard views and API routes.

### Private PDF Upload & Document Management
- Client-side and server-side validation enforcing `.pdf` / `application/pdf`, `25 MiB` maximum file size, and `%PDF-` magic-byte header inspection.
- Direct-to-bucket uploads using short-lived Supabase Storage signed upload URLs (`XMLHttpRequest` progress tracking and cancellation support).
- Temporary signed URLs (`60s` TTL) for viewing and downloading private PDFs, plus cascading deletion across Storage and PostgreSQL.

### Page-by-Page PDF Text Extraction (`unpdf`)
- Server-only extraction pipeline (`src/lib/pdf/extract.ts`) reading private PDF bytes under user RLS.
- Configurable safety limits (`200` pages max, `5 MiB` total UTF-8 text cap, `16 MP` PDF.js `maxImageSize` pixel limit, download/parse timeout guards, NUL-byte stripping, and low-text diagnostic warnings via `inspectPages`).
- Atomic page persistence in `public.document_pages` via `public.replace_document_pages` with concurrency fencing (`processing_attempt_id`) and stale-lock reclaim (`3` minutes).

### Text Chunking & Gemini Embedding 2 Integration
- Deterministic, page-bounded recursive text splitter (`src/lib/documents/chunk.ts`) preserving `page_number` boundaries, contiguous `chunk_index` ordering (`0..N-1`), word-aligned within-page overlap (`220`-character overlap, `1,550` target / `1,800` max characters), and SHA-256 `chunk_spec_hash` fingerprinting.
- Explicit rejection of documents that yield zero usable chunks (`422`) without publishing empty document records.
- Server-only Google Gen AI SDK (`@google/genai`) integration using **`gemini-embedding-2`** with `outputDimensionality: 768` (matching `extensions.vector(768)`), official prompt formatting (`title: ... | text: ...`), official `countTokens` batch pre-flight validation against the `8,192`-token limit, and unit L2-norm verification.

### Resumable Staging & Atomic Publication
- Bounded serverless execution (`15` chunks/batch, up to `4` batches per `POST /api/documents/[id]/embed` request slice) with client-serialized continuation requests (`{ attemptId }`).
- Attempt-fenced batch staging in `public.document_chunk_staging` with rotated `embedding_attempt_id` adoption on retry/resume and exponential-backoff retries for transient `429`/`5xx`/timeout failures.
- All-or-nothing atomic replacement of `public.document_chunks` via `public.publish_staged_document_chunks` after verifying `0..N-1` completeness, plus automatic invalidation when source PDF pages are re-extracted.

### Processing & Indexing Status Tracking
- Separate PDF readiness (`status`, `pageCount`) and embedding lifecycle (`embeddingStatus`, `chunkCount`, `embeddingError`) tracking across the Library workspace and Dashboard summary.
- Keeps View/Download available once text extraction completes and supports manual **Extract text**, **Generate embeddings**, and **Retry embeddings** actions with live slice progress.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack), React 19 |
| Language | TypeScript (strict mode, `noUncheckedIndexedAccess`) |
| Styling | Tailwind CSS v4 |
| Database & Auth | Supabase Auth, PostgreSQL, Row-Level Security (RLS), `pgvector` (`vector(768)` + HNSW index) |
| Object Storage | Private Supabase Storage (`documents` bucket) |
| PDF Processing | `unpdf` (Node.js server runtime) |
| AI Embeddings | Google Gemini API via `@google/genai` (`gemini-embedding-2`, `768` dims) |
| Package Manager | pnpm |

---

## Architecture & Document Processing Workflow

```mermaid
flowchart TD
    Upload["PDF Upload (Browser XHR PUT)"] --> Finalize["POST /api/documents/[id]/finalize (%PDF- check)"]
    Finalize --> Process["POST /api/documents/[id]/process (unpdf extraction)"]
    Process --> Pages["public.document_pages (replace_document_pages RPC)"]
    Pages --> Chunk["Deterministic Page-Bounded Chunker"]
    Chunk --> Count["Gemini countTokens Validation"]
    Count --> Embed["Gemini Embedding 2 (768-dim vectors)"]
    Embed --> Stage["public.document_chunk_staging (fenced batch RPC)"]
    Stage -->|"More chunks remaining"| Embed
    Stage -->|"0..N-1 complete"| Publish["public.document_chunks (atomic publish RPC + HNSW)"]
    Publish -.->|"Planned (Future Phase)"| Search["Semantic Search & RAG Chat Citations"]
```

For detailed schema specifications and HTTP contracts, see [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md) and [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md).

---

## Project Directory Structure

```text
.
├── docs/
│   ├── API_CONTRACT.md
│   ├── ARCHITECTURE.md
│   └── DATABASE_SCHEMA.md
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── documents/              # Prepare, finalize, abort, download, process, embed, delete routes
│   │   │   └── health/supabase/        # Supabase health check endpoint
│   │   ├── auth/confirm/               # Email confirmation route handler
│   │   ├── dashboard/                  # Overview, library, chat (placeholder), settings routes
│   │   └── login/ & signup/            # Authentication pages
│   ├── components/ui/                  # Reusable UI primitives and icons
│   ├── features/
│   │   ├── auth/                       # Login, signup, sign-out, confirmation forms
│   │   ├── dashboard/                  # Shell, navigation, summary stats, recent documents
│   │   └── library/                    # Dropzone, serialized embed client, document list & dialogs
│   ├── lib/
│   │   ├── documents/                  # Validation, constants, chunker, staging helpers, unit tests
│   │   ├── gemini/                     # Server-only env, prompt constants, validation, embedding client
│   │   ├── pdf/                        # Server-only unpdf text extraction
│   │   └── supabase/                   # Browser, server, proxy clients and env helpers
│   ├── services/
│   │   ├── auth/                       # Server Actions for auth flows
│   │   └── documents/                  # Queries, upload lifecycle, PDF extraction, embedding orchestration
│   ├── types/                          # Shared TypeScript domain interfaces
│   └── proxy.ts                        # Session refresh and route protection proxy
└── supabase/
    └── migrations/                     # PostgreSQL schema, storage policies, and RPC migrations
```

---

## Local Setup & Development

### Prerequisites

- Node.js (v20+ or v24+ recommended)
- `pnpm`
- A Supabase project
- A Google Gemini API key

### 1. Clone and Install Dependencies

```bash
git clone https://github.com/warshi1h/second-brain.git
cd second-brain
pnpm install
```

### 2. Configure Environment Variables

Copy [`.env.example`](./.env.example) to `.env.local` and fill in your own values:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
GEMINI_API_KEY=your_gemini_api_key
```

> **Security Note:** Never commit `.env.local`. `GEMINI_API_KEY` is read exclusively in `import "server-only"` modules and is never sent to the browser or returned in API responses.

### 3. Supabase Setup & Migrations

Link your Supabase project with the CLI:

```bash
pnpm exec supabase login
pnpm exec supabase link --project-ref YOUR_PROJECT_REF
```

Version-controlled migrations under `supabase/migrations/`:

1. [`20261202055825_initial_schema.sql`](./supabase/migrations/20261202055825_initial_schema.sql) — Core tables (`documents`, `document_chunks`, `conversations`, `messages`, `message_sources`), HNSW index, RLS policies, and least-privilege grants.
2. [`20261202120500_storage_documents_bucket.sql`](./supabase/migrations/20261202120500_storage_documents_bucket.sql) — Private `documents` Storage bucket and user-scoped storage policies.
3. [`20261204101500_document_pages.sql`](./supabase/migrations/20261204101500_document_pages.sql) — `document_pages`, `processing_attempt_id`, and `replace_document_pages` RPC.
4. [`20261205100000_document_chunks_embedding_state.sql`](./supabase/migrations/20261205100000_document_chunks_embedding_state.sql) — Embedding lifecycle columns on `documents`, `document_chunk_staging`, claim/stage/fail/publish RPCs, and stale chunk cleanup *(authored locally for Task009; pending review and remote push)*.

Push pending migrations once reviewed:

```bash
pnpm exec supabase db push --remote
```

### 4. Start the Development Server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Testing & Verification Commands

Run TypeScript type-checking, ESLint, and production build checks:

```bash
pnpm exec tsc --noEmit
pnpm lint
pnpm build
```

Run the unit test suite (`src/lib/documents/__tests__/task009.test.ts`, covering zero-chunk rejection, chunking bounds/overlap, vector validation, retry classification, and staging helpers):

```bash
pnpm exec tsc --ignoreConfig --ignoreDeprecations 6.0 --types node --rootDir src --module commonjs --moduleResolution node --target ES2022 --strict --noUncheckedIndexedAccess --esModuleInterop --skipLibCheck --outDir .tmp-unit-tests src/lib/documents/__tests__/task009.test.ts
node --test .tmp-unit-tests/lib/documents/__tests__/task009.test.js
```

---

## Current Limitations

- **Pending Database Migration Deployment:** Task009 database schema changes (`20261205100000_document_chunks_embedding_state.sql`) exist locally and must be pushed via `supabase db push` before running live embedding jobs against hosted Supabase.
- **Document Processing Caps:** PDF extraction is capped at `200` pages and `5 MiB` extracted UTF-8 text; embedding indexing is capped at `500` chunks per document.
- **Browser-Driven Multi-Slice Indexing:** Documents yielding `<= 60` chunks finish in a single `/embed` call, while larger documents (`61–500` chunks) require keeping the browser tab open across sequential slice requests (interrupted jobs retain staged chunks and can be resumed after a 3-minute stale-lock window).
- **No OCR Support Yet:** Only PDFs with selectable embedded text streams can be extracted and indexed; image-only scanned PDFs trigger a clear error or low-text warning.
- **Estimated Token Column:** `document_chunks.token_count` stores a deterministic local approximation (`~4 chars/token`) for prompt budgeting, whereas Gemini `8,192`-token input safety is validated with the official `countTokens` API per batch.
- **Search & AI Chat Not Connected Yet:** Vector similarity search and RAG answer generation routes are planned for upcoming tasks; `/dashboard/chat` is currently a UI placeholder.

---

## Future Roadmap

| Feature | Status |
|---|---|
| Authentication, session proxy & protected dashboard | Implemented |
| Private PDF upload, signed URLs & cascading deletion | Implemented |
| Page-level PDF text extraction (`unpdf`) | Implemented |
| Page-bounded chunking & `gemini-embedding-2` (`768`-dim) staging pipeline | Implemented *(migration pending push)* |
| Hybrid vector + keyword semantic search (`pgvector` HNSW) | Planned |
| Grounded RAG chat & persisted conversation threads | Planned |
| Page-level source citations (`message_sources`) | Planned |
| OCR pipeline for scanned/image-only PDFs | Planned |
| Background worker queue for >500-chunk documents | Planned |
