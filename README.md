# Second Brain

**An AI-powered personal knowledge management application for securely storing PDFs, organizing personal knowledge, running semantic vector search, and asking questions grounded in your private library through Retrieval-Augmented Generation (RAG).**

> **Current Status (Task 012 Stage 2D):** Authentication, private PDF upload/extraction/embedding, `pgvector` semantic search, grounded AI RAG chat with persistent conversations and safe Markdown rendering, and the **Notes backend & CRUD API (Stages 2A–2D)** are implemented and unit-tested locally. The Task 012 database migration ([`20261212100000_notes_knowledge_management.sql`](./supabase/migrations/20261212100000_notes_knowledge_management.sql)) has **not yet been applied** to the remote Supabase project, and **Stage 2E (Notes frontend)** and **Stage 2F (Note indexing, unified search, and RAG citations)** are still upcoming.

---

## Table of Contents

- [Implemented Features](#implemented-features)
- [Technology Stack](#technology-stack)
- [Architecture](#architecture)
- [Repository Structure](#repository-structure)
- [Installation and Local Development](#installation-and-local-development)
- [Database Setup](#database-setup)
- [Current Limitations](#current-limitations)
- [Project Roadmap](#project-roadmap)
- [Development Workflow](#development-workflow)

---

## Implemented Features

| Area | Status | Details |
|---|---|---|
| **Authentication & Protected Dashboard** | Implemented | Email/password signup, login, email confirmation (`/auth/confirm`), sign-out, SSR session refresh (`src/proxy.ts`), and `supabase.auth.getUser()` validation across dashboard pages and API handlers. |
| **PDF Storage & Library** | Implemented | Private Supabase Storage (`documents` bucket) with `.pdf` / `application/pdf` checks, `25 MiB` file-size limit, `%PDF-` magic-byte verification, `60s` signed upload/download URLs, cascading deletion, and `source_type = 'pdf'` workflow isolation. |
| **PDF Text Extraction & Chunking** | Implemented | Server-only `unpdf` page-by-page extraction (`200` pages max, `5 MiB` UTF-8 text limit) into `document_pages`, followed by deterministic page-bounded recursive text chunking (`1,550` target / `1,800` max chars, `220`-char overlap, `500` chunks max). |
| **Gemini Embedding 2 Indexing** | Implemented | Server-side `gemini-embedding-2` integration producing 768-dimensional unit-normalized vectors, token validation (`countTokens`), sequential `15`-chunk batch staging in `document_chunk_staging`, 3-minute stale-lock recovery, and atomic publication to `document_chunks`. |
| **Semantic Search** | Implemented | Authenticated `POST /api/search` and Library search panel using `gemini-embedding-2` query embeddings (`task: search result \| query: ...`) and cosine similarity over `pgvector` HNSW (`match_document_chunks`), returning similarity scores, chunk/page metadata, and `#page=N` PDF links. |
| **AI Chat with RAG & Markdown Rendering** | Implemented | Grounded Q&A (`POST /api/ai/ask`) using `gemini-3.8-flash` (overridable server-side via `GEMINI_CHAT_MODEL`), deterministic insufficient-evidence fallback on zero matches, persisted `conversations` / `messages` / `message_sources`, thread management APIs (`GET`, `PATCH`, `DELETE`), PDF citation navigation, and XSS-safe Markdown + KaTeX math + syntax-highlighted code rendering. |
| **Markdown Notes Foundation & CRUD Service** | Implemented (Backend) | TypeScript contracts, input validation (`1–200` char title, `200 KB` UTF-8 Markdown, up to `20` tags), Markdown-preserving chunking, batched Gemini embedding helpers, RPC mappers, and authenticated service queries (`src/services/notes/queries.ts`) with optimistic concurrency and metadata-preserving saves. |
| **Notes CRUD API** | Implemented (Local Tests Passed; Live DB Testing Pending) | Authenticated REST handlers at `/api/notes` (`GET`, `POST`) and `/api/notes/[id]` (`GET`, `PATCH`, `DELETE`) with strict query/body validation, `512 KiB` raw payload protection (`413`), `expectedContentVersion` conflict detection (`409`), `Cache-Control: no-store`, and sanitized error handling. Depends on applying the pending Task 012 migration before remote live verification. |
| **Notes Frontend & AI Integration** | Upcoming (Stages 2E–2F) | The `/dashboard/notes` workspace, Markdown editor/preview UI, debounced autosave client, `POST /api/notes/[id]/embed` endpoint/orchestration, and unified PDF + Note citations in search and RAG chat are not yet implemented. |

---

## Technology Stack

Versions below reflect [`package.json`](./package.json):

| Layer | Technology | Version |
|---|---|---|
| **Framework & Routing** | Next.js (App Router, Turbopack) | `^16.4.6` |
| **UI Library** | React & React DOM | `^19.3.1` |
| **Language** | TypeScript (strict mode, `noUncheckedIndexedAccess`) | `^6.0.3` |
| **Styling** | Tailwind CSS & PostCSS plugin | `^4.3.5` |
| **Auth & Database** | `@supabase/ssr`, `@supabase/supabase-js`, Supabase Auth, PostgreSQL, `pgvector` (`vector(768)` + HNSW), Supabase Storage | `^0.12.7` / `^2.120.0` |
| **PDF Extraction** | `unpdf` (Node.js runtime) | `^2.2.3` |
| **AI & Embeddings** | `@google/genai` (`gemini-embedding-2`, `gemini-3.8-flash`) | `^3.7.0` |
| **Markdown, Math & Code** | `react-markdown` (`^10.1.0`), `remark-gfm` (`^4.0.1`), `remark-math` (`^6.0.0`), `rehype-katex` (`^7.0.1`), `katex` (`^0.19.1`), `rehype-highlight` (`^7.0.2`), `highlight.js` (`^11.12.0`) | Listed per package |
| **Linting & CLI Tooling** | ESLint (`^10.16.0`), `eslint-config-next` (`^16.4.6`), Supabase CLI (`^3.4.0`), `pnpm` | Listed per package |

---

## Architecture

Second Brain separates Next.js App Router entry points, feature-scoped UI modules, server-side domain services, infrastructure libraries, and PostgreSQL/Supabase boundaries.

```mermaid
flowchart TD
    Auth["Supabase Auth + SSR Proxy (src/proxy.ts)"] --> App["Protected Dashboard & API Routes"]

    subgraph PDFs["PDF Ingestion Pipeline"]
        Upload["Signed Storage XHR PUT"] --> Finalize["POST /api/documents/[id]/finalize (%PDF- check)"]
        Finalize --> Process["POST /api/documents/[id]/process (unpdf -> document_pages)"]
        Process --> Embed["POST /api/documents/[id]/embed (chunk -> countTokens -> gemini-embedding-2)"]
        Embed --> Publish["document_chunk_staging -> atomic publish -> document_chunks (HNSW)"]
    end

    subgraph Notes["Notes Backend (Stages 2B-2D)"]
        NotesApi["/api/notes & /api/notes/[id]"] --> NotesSvc["src/services/notes/queries.ts"]
        NotesSvc --> NotesRpc["create_note / update_note / delete_note RPCs (pending remote migration)"]
    end

    subgraph Retrieval["Semantic Search & Grounded RAG"]
        Query["POST /api/search or POST /api/ai/ask"] --> QEmbed["gemini-embedding-2 Query Vector (768d)"]
        QEmbed --> Match["match_document_chunks RPC (cosine similarity + RLS)"]
        Match -->|"Search"| SearchOut["Ranked Chunks + PDF #page=N Links"]
        Match -->|"RAG (>0 matches)"| Gen["gemini-3.8-flash Grounded Answer"]
        Match -->|"RAG (0 matches)"| Fallback["Deterministic Insufficient-Evidence Fallback"]
        Gen --> Persist["Persist conversations, messages, message_sources"]
        Fallback --> Persist
    end
```

### Key Architectural Layers

- **App Router & API Routes (`src/app/`)**: Server Components handle initial authenticated page loads (`/dashboard`, `/dashboard/library`, `/dashboard/chat`, `/dashboard/settings`), while Route Handlers under `src/app/api/` enforce session authentication and `Cache-Control: no-store` responses for documents, semantic search, RAG chat, and notes CRUD.
- **Feature-Based Frontend (`src/features/`)**: Interactive client state and components live inside `auth/`, `dashboard/`, `library/`, and `chat/`, keeping shared domain-agnostic primitives in `src/components/ui/`.
- **Service & Query Layers (`src/services/`)**: Server-side orchestration lives in `services/auth/`, `services/documents/`, `services/search/`, `services/ai/`, and `services/notes/`, delegating pure validation, mapping, and error classification to `src/lib/`.
- **Supabase Integration & RLS (`src/lib/supabase/`, `src/proxy.ts`, `supabase/migrations/`)**: Uses `@supabase/ssr` cookie-scoped clients (`createClient`) paired with Next.js request proxying (`src/proxy.ts`) and PostgreSQL Row-Level Security (`auth.uid() = user_id`), composite foreign keys, and `SECURITY INVOKER` functions with `SET search_path = ''` rather than privileged service-role keys.
- **Pipelines**:
  - **PDF Extraction & Embedding**: Uploads directly to private storage via signed URL, verifies `%PDF-` bytes, extracts page text with `unpdf`, stores pages via `replace_document_pages`, chunks within page boundaries, validates token counts, stages 768-dim vectors in `document_chunk_staging`, and publishes atomically to `document_chunks`.
  - **Semantic Search**: Embeds user queries with `task: search result | query: ...`, validates vector norm/dimensions in SQL, and queries the existing `document_chunks` HNSW cosine index via `match_document_chunks`.
  - **RAG Chat**: Verifies thread ownership, retrieves ranked chunks via `searchUserDocuments()`, skips Gemini on zero matches, prompts `gemini-3.8-flash` with bounded conversation history and `[Source N]` excerpts when matches exist, persists messages and citations, and cleans up partial writes on failure.
  - **Notes Architecture**: Models each note in `public.notes` paired 1:1 with a `documents` row (`source_type = 'note'`, `note_id`, `mime_type = 'text/markdown'`), using `content_version` and `content_hash` so metadata-only edits (`tags`, `is_pinned`) preserve indexing state while content edits invalidate stale chunks. Validation, HTTP payload bounds (`512 KiB`), Markdown-aware chunking, batch embedding utilities, CRUD services, and REST endpoints are built; UI and indexing orchestration are next.

Further specifications are maintained in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md), [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md), and [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md).

---

## Repository Structure

```text
.
├── dev-log/                            # Development and live testing logs
├── docs/                               # Architecture, DB schema, API contract, and project specs
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── ai/
│   │   │   │   ├── ask/                # POST /api/ai/ask (grounded RAG Q&A)
│   │   │   │   └── conversations/      # GET list; GET/PATCH/DELETE /api/ai/conversations/[id]
│   │   │   ├── documents/              # prepare, finalize, abort, download, process, embed, delete
│   │   │   ├── health/supabase/        # GET /api/health/supabase
│   │   │   ├── notes/                  # GET/POST /api/notes; GET/PATCH/DELETE /api/notes/[id]
│   │   │   └── search/                 # POST /api/search
│   │   ├── auth/confirm/               # Email confirmation route handler
│   │   ├── dashboard/                  # Overview, library, chat, and settings pages
│   │   └── login/ & signup/            # Authentication pages
│   ├── components/ui/                  # Shared UI icons and empty states
│   ├── features/
│   │   ├── auth/                       # Auth forms and sign-out controls
│   │   ├── chat/                       # Chat workspace, sidebar, message list, Markdown renderer
│   │   ├── dashboard/                  # Navigation shell, summary cards, recent documents
│   │   └── library/                    # PDF dropzone, embed client, semantic search panel, document list
│   ├── lib/
│   │   ├── auth/                       # Safe redirect validation
│   │   ├── chat/                       # Prompt builders, persistence mappers, Markdown/math sanitizer, tests
│   │   ├── documents/                  # Chunking, validation, PDF URL, staging helpers, tests
│   │   ├── gemini/                     # Server-only env, retry/error classification, embeddings, generation
│   │   ├── notes/                      # Validation, Markdown chunker, HTTP bounds, embedding/RPC helpers, tests
│   │   ├── pdf/                        # Server-only unpdf text extraction
│   │   ├── search/                     # Search validation, RPC mapping, tests
│   │   └── supabase/                   # Browser, server, proxy clients and env helpers
│   ├── services/
│   │   ├── ai/                         # Conversations and RAG chat services
│   │   ├── auth/                       # Auth Server Actions
│   │   ├── documents/                  # PDF queries, storage lifecycle, extraction, embedding
│   │   ├── notes/                      # Notes CRUD service (queries.ts)
│   │   └── search/                     # Semantic search service
│   ├── types/                          # Shared TypeScript types
│   └── proxy.ts                        # Next.js 16 session refresh and route guard
└── supabase/
    └── migrations/                     # PostgreSQL schema, storage, RLS, and RPC migrations
```

---

## Installation and Local Development

Commands below use **Windows PowerShell**.

### 1. Prerequisites

- **Node.js** (v20+ or v24+ recommended)
- **pnpm**
- A **Supabase** project (Auth, PostgreSQL with `pgvector`, Storage)
- A **Google Gemini API key**

### 2. Clone and Install Dependencies

```powershell
git clone https://github.com/warshi1h/second-brain.git
Set-Location second-brain
pnpm install
```

### 3. Configure `.env.local`

Copy [`.env.example`](./.env.example) to `.env.local`:

```powershell
Copy-Item .env.example .env.local
```

Populate `.env.local` with your own credentials (never commit `.env.local` or expose real keys):

| Variable | Required | Exposure | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Client & Server | Your Supabase project URL (`http://` or `https://`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Client & Server | Your Supabase publishable / anon key. |
| `GEMINI_API_KEY` | Yes (for AI/embeddings) | Server-only (`import "server-only"`) | Google Gemini API key used for `gemini-embedding-2` and chat generation. |
| `GEMINI_CHAT_MODEL` | Optional | Server-only (`import "server-only"`) | Optional chat model override; defaults to `gemini-3.8-flash` when unset. |

### 4. Start the Development Server

```powershell
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 5. Lint, TypeScript, Build, and Unit Tests

Scripts in [`package.json`](./package.json):

```powershell
pnpm lint
pnpm exec tsc --noEmit
pnpm build
```

Run the existing `jiti` unit test suites locally:

```powershell
pnpm exec jiti src/lib/documents/__tests__/task009.test.ts
pnpm exec jiti src/lib/search/__tests__/task010.test.ts
pnpm exec jiti src/lib/chat/__tests__/task011.test.ts
pnpm exec jiti src/lib/notes/__tests__/task012-notes-backend.test.ts
pnpm exec jiti src/lib/notes/__tests__/task012-notes-crud.test.ts
pnpm exec jiti src/lib/notes/__tests__/task012-notes-api.test.ts
```

> **Windows Note:** Inside restricted Windows sandboxes, `pnpm build` with Turbopack may fail creating an NTFS junction for `unpdf` (`os error 5`); running `pnpm build` in a normal local terminal succeeds.

---

## Database Setup

Link the local workspace to your Supabase project:

```powershell
pnpm exec supabase login
pnpm exec supabase link --project-ref YOUR_PROJECT_REF
```

Migrations under [`supabase/migrations/`](./supabase/migrations):

1. [`20261202055825_initial_schema.sql`](./supabase/migrations/20261202055825_initial_schema.sql) — Core tables (`documents`, `document_chunks`, `conversations`, `messages`, `message_sources`), cosine HNSW index, RLS policies, and grants *(applied remotely)*.
2. [`20261202120500_storage_documents_bucket.sql`](./supabase/migrations/20261202120500_storage_documents_bucket.sql) — Private `documents` Storage bucket and user-scoped storage policies *(applied remotely)*.
3. [`20261204101500_document_pages.sql`](./supabase/migrations/20261204101500_document_pages.sql) — `document_pages`, `processing_attempt_id`, and `replace_document_pages` RPC *(applied remotely)*.
4. [`20261205100000_document_chunks_embedding_state.sql`](./supabase/migrations/20261205100000_document_chunks_embedding_state.sql) — `documents` embedding lifecycle columns, `document_chunk_staging`, claim/stage/fail/publish RPCs *(applied remotely)*.
5. [`20261208123500_semantic_search_rpc.sql`](./supabase/migrations/20261208123500_semantic_search_rpc.sql) — Semantic search RPC `public.match_document_chunks` *(applied remotely)*.
6. [`20261212100000_notes_knowledge_management.sql`](./supabase/migrations/20261212100000_notes_knowledge_management.sql) — `public.notes`, `documents.source_type` & `documents.note_id`, lifecycle checks, Note CRUD/embedding RPCs, and extended 4-arg `match_document_chunks` *(**NOT yet applied remotely**)*.

> **Important Pending Migration Notice:**
> `supabase/migrations/20261212100000_notes_knowledge_management.sql` has **NOT yet been applied** to the remote Supabase project. Because the Notes CRUD API (`/api/notes`, `/api/notes/[id]`), updated PDF `source_type` queries, and 4-argument semantic search RPC depend on this migration, **remote live testing of the Notes API is still pending**. Inspect pending changes before applying:
>
> ```powershell
> pnpm exec supabase db push --dry-run --remote
> pnpm exec supabase db push --remote
> ```

---

## Current Limitations

- **Pending Remote Task 012 Migration:** Remote database deployment of `20261212100000_notes_knowledge_management.sql` is still pending, so live end-to-end verification of `/api/notes` and `/api/notes/[id]` against hosted Supabase has not yet been performed.
- **Notes Frontend & AI Integration Pending:** `/dashboard/notes` UI, Markdown editor/preview, debounced autosave, `POST /api/notes/[id]/embed`, and Note citations in semantic search and RAG chat are still upcoming.
- **Document Processing Caps:** PDF extraction is bounded at `200` pages and `5 MiB` of extracted UTF-8 text; PDF and Note chunking are each bounded at `500` chunks (`1,550` target / `1,800` max chars, `220`-char overlap), with PDFs embedded in sequential browser-driven slices (`15` chunks/batch, up to `4` batches/request).
- **No OCR for Scanned PDFs:** Only PDFs with embedded selectable text can be extracted.
- **Non-Streaming Synchronous RAG & Retrieval Threshold:** `POST /api/ai/ask` returns synchronous JSON responses, default similarity threshold (`0.45`) remains subject to calibration, and re-extracting or re-indexing a document replaces chunk IDs (cascade-deleting `message_sources` rows linked to replaced chunks).
- **Cancellation & Upstream Reliability Caveats:** Browser-side abort stops UI waiting without canceling already-submitted Postgres writes; sanitized server diagnostic logging tracks occasional upstream Gemini `5xx`/timeout responses ([`dev-log/2026-12-10.md`](./dev-log/2026-12-10.md)).

---

## Project Roadmap

### Completed Prior Milestones
- **Tasks 001–008:** Project foundation, authentication & SSR proxy, dashboard shell, database schema & RLS, private PDF upload/storage/download/delete, and `unpdf` page-by-page extraction.
- **Task 009:** Deterministic recursive chunking, staged `gemini-embedding-2` (`768`-dim) generation, and atomic chunk publication.
- **Task 010:** Semantic vector search RPC, authenticated `POST /api/search`, and Library semantic search panel.
- **Task 011:** Grounded AI RAG chat (`POST /api/ai/ask`), persistent conversation threads, citation navigation, and XSS-safe Markdown + KaTeX + highlight.js rendering.

### Task 012 — Notes & Knowledge Management
- **Stage 2A:** PDF isolation and search contract — Completed.
- **Stage 2B:** Notes foundation and embedding support — Completed.
- **Stage 2C:** Notes CRUD service — Completed.
- **Stage 2D:** Notes CRUD API — Implementation and automated tests completed; remote migration-dependent live testing pending.
- **Stage 2E:** Notes frontend — Upcoming.
- **Stage 2F:** Note indexing and AI integration — Upcoming.

### Documented Future Improvements
- OCR support for scanned/image-only PDFs.
- Hybrid keyword (`tsvector`) + vector semantic search.
- Background worker queues for processing and indexing larger documents.

---

## Development Workflow

1. Review contracts under [`docs/`](./docs) before changing API payloads, services, or schema definitions.
2. Keep `GEMINI_API_KEY` and `GEMINI_CHAT_MODEL` strictly behind `import "server-only"` boundaries and preserve user-scoped Supabase RLS.
3. Run `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm build`, and all `jiti` unit test suites locally before committing changes or pushing migrations.

<!-- Project maintenance: 17 December 2026 -->

## Project Status

Active development: Task 012 � Notes & Knowledge Management.
