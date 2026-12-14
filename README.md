# Second Brain

**An AI-powered personal knowledge management application for securely storing PDFs, indexing page-level content with vector embeddings, running semantic search, and chatting with your private documents through citation-backed RAG.**

> **Current Project Status:** Authentication, private PDF upload/extraction/embedding, semantic vector search (`pgvector` + `gemini-embedding-2`), and AI RAG chat with persistent conversations, source citations, and Markdown rendering are implemented. The **Task012 Notes** foundation modules (`types`, validation, Markdown chunking, RPC helpers) and database migration have been authored, **but the Notes migration has NOT yet been applied to remote Supabase**, and Notes CRUD services, API routes, and UI are still planned.

---

## Key Features & Implementation Status

| Area | Status | What Exists Today |
|---|---|---|
| **Authentication & Session Protection** | Implemented | Email/password signup, login, email confirmation (`/auth/confirm`), sign-out, SSR session refresh proxy (`src/proxy.ts`), and `supabase.auth.getUser()` enforcement across dashboard routes and API handlers. |
| **PDF Library & Storage** | Implemented | Private Supabase Storage (`documents` bucket) with `.pdf` / `application/pdf` checks, `25 MiB` limit, `%PDF-` header verification, signed upload/download URLs (`60s` view/download TTL), cascading deletion, and `source_type = 'pdf'` isolation in document services. |
| **PDF Text Extraction & Indexing** | Implemented | Server-only `unpdf` extraction (`200` pages max, `5 MiB` UTF-8 text cap) into `document_pages`, deterministic page-bounded recursive chunking (`1,550` target / `1,800` max chars, `220`-char overlap, `500` chunks max), and resumable `gemini-embedding-2` (`768`-dim) batch staging into `document_chunks`. |
| **Semantic Search** | Implemented | Authenticated `POST /api/search` and Library search panel using `gemini-embedding-2` query embeddings (`task: search result \| query: ...`) and cosine similarity over `pgvector` HNSW via `match_document_chunks` RPC, with similarity scores, chunk/page metadata, and `#page=N` PDF links. |
| **AI Chat with RAG** | Implemented | Grounded Q&A (`POST /api/ai/ask`) via `gemini-3.8-flash` (overridable server-side), insufficient-evidence fallback on zero matches, persisted threads and `[Source N]` citations (`conversations`, `messages`, `message_sources`), thread list/load/rename/delete APIs, PDF page navigation, and XSS-safe Markdown + KaTeX + syntax-highlighted code rendering. |
| **Markdown Notes** | Foundation Only | Implemented: TypeScript contracts, validation, Markdown-preserving recursive chunker, batch embedding helper, RPC mappers, unit tests, and local migration [`20261212100000_notes_knowledge_management.sql`](./supabase/migrations/20261212100000_notes_knowledge_management.sql) *(not applied remotely)*. Not yet implemented: `src/services/notes/*`, `/api/notes/*`, Notes dashboard UI, and note citations in chat. |

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Framework & UI** | Next.js 16 (App Router, Turbopack), React 19, Tailwind CSS v4 |
| **Language** | TypeScript 6 (strict mode, `noUncheckedIndexedAccess`) |
| **Auth, Database & Storage** | Supabase Auth (`@supabase/ssr`), PostgreSQL, Row-Level Security (RLS), `pgvector` (`extensions.vector(768)` + HNSW index), Private Supabase Storage (`documents` bucket) |
| **PDF Processing** | `unpdf` (Node.js runtime text extraction) |
| **AI & Embeddings** | Google Gemini API via `@google/genai` (`gemini-embedding-2` with `768` dims; `gemini-3.8-flash` default chat generation) |
| **Markdown & Math Rendering** | `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, `katex`, `rehype-highlight`, `highlight.js` |
| **Package Manager** | `pnpm` |

---

## Architecture & Data Flow

```mermaid
flowchart TD
    Auth["Supabase Auth + SSR Proxy (src/proxy.ts)"] --> Dash["Protected Dashboard & API Routes"]

    subgraph Ingestion["PDF Ingestion Pipeline"]
        Upload["Browser XHR PUT (Signed Storage URL)"] --> Finalize["POST /api/documents/[id]/finalize (%PDF- check)"]
        Finalize --> Process["POST /api/documents/[id]/process (unpdf -> document_pages)"]
        Process --> Embed["POST /api/documents/[id]/embed (chunk -> countTokens -> gemini-embedding-2)"]
        Embed --> Stage["document_chunk_staging -> atomic publish -> document_chunks (HNSW)"]
    end

    subgraph Retrieval["Semantic Search & Grounded RAG"]
        Query["User Search or Chat Question"] --> QEmbed["gemini-embedding-2 Query Vector (768d)"]
        QEmbed --> RPC["match_document_chunks RPC (cosine similarity + RLS)"]
        RPC -->|"Library Search"| Results["Ranked Chunk Matches + PDF #page=N Links"]
        RPC -->|"Matches Found"| Gen["gemini-3.8-flash Grounded Generation"]
        RPC -->|"Zero Matches"| Fallback["Insufficient-Evidence Response"]
        Gen --> Persist["Persist conversations, messages, message_sources"]
        Fallback --> Persist
    end
```

For schema and endpoint specifications, see [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md), [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md), and [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md).

---

## Repository Structure

```text
.
├── dev-log/                            # Development & live testing logs
├── docs/                               # Architecture, DB schema, API contract, and specs
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── ai/
│   │   │   │   ├── ask/                # POST /api/ai/ask (grounded RAG Q&A)
│   │   │   │   └── conversations/      # GET list; GET/PATCH/DELETE /api/ai/conversations/[id]
│   │   │   ├── documents/              # prepare, finalize, abort, download, process, embed, delete
│   │   │   ├── health/supabase/        # GET /api/health/supabase
│   │   │   └── search/                 # POST /api/search (semantic vector search)
│   │   ├── auth/confirm/               # Email confirmation route handler
│   │   ├── dashboard/                  # Overview, chat, library, and settings pages
│   │   └── login/ & signup/            # Authentication pages
│   ├── components/ui/                  # Reusable UI primitives and icons
│   ├── features/
│   │   ├── auth/                       # Login, signup, sign-out, confirmation forms
│   │   ├── chat/                       # Chat workspace, sidebar, message list, citations, Markdown renderer
│   │   ├── dashboard/                  # Shell, navigation, summary cards, recent PDFs
│   │   └── library/                    # PDF dropzone, embed client, semantic search panel, document list
│   ├── lib/
│   │   ├── auth/                       # Redirect helpers
│   │   ├── chat/                       # Constants, validation, markdown/math sanitizer, persistence, HTTP helpers, tests
│   │   ├── documents/                  # Validation, constants, recursive chunker, staging helpers, tests
│   │   ├── gemini/                     # Server-only env, retry client, error classification, embeddings, generation
│   │   ├── notes/                      # Notes constants, validation, Markdown chunker, embedding/RPC/HTTP helpers, tests
│   │   ├── pdf/                        # Server-only unpdf page extraction
│   │   ├── search/                     # Constants, validation, RPC mapping, tests
│   │   └── supabase/                   # Browser, server, and proxy clients
│   ├── services/
│   │   ├── ai/                         # Conversation CRUD and RAG chat orchestration
│   │   ├── auth/                       # Auth Server Actions
│   │   ├── documents/                  # PDF queries, storage lifecycle, extraction, embedding orchestration
│   │   └── search/                     # Semantic search service
│   ├── types/                          # Shared TypeScript interfaces (auth, chat, dashboard, documents, notes, search, ui)
│   └── proxy.ts                        # SSR session refresh and route guard
└── supabase/
    └── migrations/                     # PostgreSQL tables, RLS policies, storage bucket, and RPC migrations
```

---

## Prerequisites

- **Node.js** (v20+ or v24+ recommended)
- **pnpm**
- A **Supabase** project (with Auth, PostgreSQL `pgvector`, and Storage)
- A **Google Gemini API key**

---

## Local Development Setup

### 1. Clone and Install Dependencies

```bash
git clone https://github.com/warshi1h/second-brain.git
cd second-brain
pnpm install
```

### 2. Configure Environment Variables

Copy [`.env.example`](./.env.example) to `.env.local` and supply your own credentials:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
GEMINI_API_KEY=
```

> **Notes on Environment Variables:**
> - [`.env.example`](./.env.example) is the repository template. Do **not** commit `.env.local` or expose secrets.
> - Even though `.env.example` contains a legacy placeholder comment on `GEMINI_API_KEY`, server-side `GEMINI_API_KEY` is required for PDF/note embeddings, semantic search, and AI RAG chat (`src/lib/gemini/env.ts` keeps it strictly `server-only`).
> - `src/lib/gemini/env.ts` also supports an optional server-side `GEMINI_CHAT_MODEL` override (defaulting to `gemini-3.8-flash` when unset).

### 3. Supabase Setup & Migrations

Link your project with the Supabase CLI:

```bash
pnpm exec supabase login
pnpm exec supabase link --project-ref YOUR_PROJECT_REF
```

Migrations under [`supabase/migrations/`](./supabase/migrations):

1. [`20261202055825_initial_schema.sql`](./supabase/migrations/20261202055825_initial_schema.sql) — Core tables (`documents`, `document_chunks`, `conversations`, `messages`, `message_sources`), HNSW cosine index, RLS policies, and grants *(applied remotely)*.
2. [`20261202120500_storage_documents_bucket.sql`](./supabase/migrations/20261202120500_storage_documents_bucket.sql) — Private `documents` Storage bucket and user-scoped storage policies *(applied remotely)*.
3. [`20261204101500_document_pages.sql`](./supabase/migrations/20261204101500_document_pages.sql) — `document_pages`, `processing_attempt_id`, and `replace_document_pages` RPC *(applied remotely)*.
4. [`20261205100000_document_chunks_embedding_state.sql`](./supabase/migrations/20261205100000_document_chunks_embedding_state.sql) — `documents` embedding lifecycle columns, `document_chunk_staging`, claim/stage/fail/publish RPCs *(applied remotely)*.
5. [`20261208123500_semantic_search_rpc.sql`](./supabase/migrations/20261208123500_semantic_search_rpc.sql) — Semantic search RPC `public.match_document_chunks` *(applied remotely)*.
6. [`20261212100000_notes_knowledge_management.sql`](./supabase/migrations/20261212100000_notes_knowledge_management.sql) — `public.notes`, `documents.source_type` & `documents.note_id`, lifecycle checks, Note CRUD/embedding RPCs, and extended 4-arg `match_document_chunks` *(**NOT yet applied remotely**)*.

> **Important Migration Warning:**
> `20261212100000_notes_knowledge_management.sql` has **not** been applied to the remote Supabase database yet, while the PDF services (`src/services/documents/*`) and search layer (`src/services/search/semantic-search.ts`) already reference `source_type`, `note_id`, and `p_source_types`. Preview pending changes with `--dry-run --remote` and push migrations before running the live app against hosted Supabase:
>
> ```bash
> pnpm exec supabase db push --dry-run --remote
> pnpm exec supabase db push --remote
> ```

### 4. Start the Development Server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Available Scripts & Verification Commands

Scripts defined in [`package.json`](./package.json):

```bash
pnpm dev      # Start Next.js development server
pnpm build    # Build production bundle
pnpm start    # Start production server
pnpm lint     # Run ESLint across the repository
```

Additional local verification and test commands:

```bash
pnpm exec tsc --noEmit
pnpm exec jiti src/lib/documents/__tests__/task009.test.ts
pnpm exec jiti src/lib/search/__tests__/task010.test.ts
pnpm exec jiti src/lib/chat/__tests__/task011.test.ts
pnpm exec jiti src/lib/notes/__tests__/task012-notes-backend.test.ts
```

---

## Current Limitations & Upcoming Roadmap

### Current Limitations
- **Unapplied Task012 Migration:** Running the updated PDF queries (`source_type = 'pdf'`) and search RPC (`p_source_types`) against hosted Supabase requires applying `20261212100000_notes_knowledge_management.sql`.
- **Notes Backend & UI Incomplete:** Only the Notes migration and `src/lib/notes/` + `src/types/notes.ts` foundation exist; `src/services/notes/*`, `/api/notes/*`, the Notes workspace UI, and Note citations in chat are still to be built.
- **Document Processing Caps:** PDF extraction is limited to `200` pages and `5 MiB` UTF-8 text; PDF and Note indexing are each capped at `500` chunks (`1,550` target / `1,800` max chars, `220`-char overlap), with PDFs using browser-driven sequential `/embed` slice calls (`15` chunks/batch, `<= 4` batches/request).
- **No OCR Support:** Only PDFs with selectable embedded text can be extracted; scanned/image-only PDFs surface low-text warnings or extraction errors.
- **Non-Streaming Synchronous RAG & Retrieval Tuning:** `POST /api/ai/ask` returns complete JSON responses synchronously, semantic search threshold (`0.45`) remains subject to calibration, and re-extracting or re-indexing a document replaces its chunk IDs (cascade-deleting older `message_sources` rows linked to replaced chunks).
- **Diagnostics & Cancellation Caveats:** Browser-side abort stops UI waiting but cannot cancel already-submitted Postgres RPC writes; root-cause monitoring of occasional upstream Gemini `5xx`/timeout behavior is logged via sanitized server diagnostics (`dev-log/2026-12-10.md`).

### Roadmap
- **Completed:** Auth & protected dashboard (`Task005`), private PDF upload/download/delete (`Task007`), `unpdf` page extraction (`Task008`), staged `gemini-embedding-2` indexing (`Task009`), semantic vector search (`Task010`), grounded AI RAG chat + citations + Markdown rendering (`Task011`).
- **In Progress (`Task012`):** Notes migration & foundation modules *(complete locally)* -> Notes CRUD/embedding services & `/api/notes/*` routes -> Notes UI & unified PDF/Note search & RAG citations.
- **Planned Later:** OCR for scanned PDFs, hybrid keyword + vector search (`tsvector`), and background worker queues for larger documents.

---

## Development Workflow

1. Inspect schema/API contracts in [`docs/`](./docs) before changing backend payloads or migrations.
2. Keep server secrets (`GEMINI_API_KEY`) strictly behind `import "server-only"` modules and preserve user-scoped Supabase RLS.
3. Run `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm build`, and all `jiti` unit test suites before committing changes or pushing migrations.

### December 14, 2026
- Updated project documentation to reflect the implemented authentication, PDF ingestion, semantic search, and RAG chat capabilities.
- Documented the current Notes foundation and pending implementation milestones.
