# Second Brain

**An AI-powered personal knowledge management application for securely storing PDFs, writing and organizing Markdown notes, indexing both with 768-dimensional vector embeddings, running semantic search, and asking citation-backed questions through Retrieval-Augmented Generation (RAG).**

> **Current Status (Task 012 Migration Deployed Remotely; Authenticated E2E Pending):** Authentication, private PDF upload/extraction/chunking/embeddings, the complete Notes workspace (`Write`/`Split`/`Preview` Markdown editor, tags, pinning, debounced autosave with optimistic concurrency, and `POST /api/notes/[id]/embed` indexing), source-aware semantic search across PDFs and Notes, and Notes-aware grounded RAG chat with citations are implemented and verified by local unit, SSR, mocked route-handler, TypeScript, ESLint, and production build checks. All six migrations—including [`20261212100000_notes_knowledge_management.sql`](./supabase/migrations/20261212100000_notes_knowledge_management.sql)—are **applied remotely** on `rhvlyfxwwoshkpouqqbm`, and live unauthenticated security checks (`/api/health/supabase` `200`, API `401`, `/dashboard/notes` `307`) and Gemini API checks pass; **authenticated live E2E testing** remains **pending** an authenticated user/test account (`mailer_autoconfirm` is `false`). See [`CHANGELOG.md`](./CHANGELOG.md) for milestone history.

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
| **Authentication & Protected Dashboard** | Implemented | Email/password signup, login, email confirmation (`/auth/confirm`), sign-out, SSR session refresh (`src/proxy.ts`), and `supabase.auth.getUser()` checks across dashboard routes and API handlers. |
| **PDF Storage & Library** | Implemented | Private Supabase Storage (`documents` bucket) with `.pdf` / `application/pdf` validation, `25 MiB` limit, `%PDF-` magic-byte checks, `60s` signed upload/download URLs, cascading deletion, and `source_type = 'pdf'` isolation. |
| **PDF Text Extraction & Chunking** | Implemented | Server-only `unpdf` page extraction (`200` pages max, `5 MiB` UTF-8 text cap) into `document_pages`, plus deterministic page-bounded recursive chunking (`1,550` target / `1,800` max chars, `220`-char overlap, `500` chunks max). |
| **PDF Embeddings** | Implemented | Resumable, staged 768-dimensional `gemini-embedding-2` generation via `POST /api/documents/[id]/embed`, writing batches to `document_chunk_staging` with atomic publication to `document_chunks` and HNSW vector indexing. |
| **Notes Workspace & Markdown Editor** | Implemented (Stage 2E) | `/dashboard/notes` workspace integrated into dashboard navigation and overview stats, supporting create/open/edit/delete with confirmation, pinning, tag management (`<= 20` tags), search/tag/pinned filters, pagination, `Write` / `Split` / `Preview` modes via shared `MarkdownRenderer`, debounced autosave (`800ms`) with `expectedContentVersion` conflict recovery (`409`), and post-save automatic indexing (`1,400ms`). |
| **Notes CRUD & Indexing APIs** | Implemented (Stages 2C-2D, 2F) | Authenticated `/api/notes`, `/api/notes/[id]`, and `/api/notes/[id]/embed` routes (`512 KiB` body limit, `Cache-Control: no-store`, strict validation), Markdown-preserving chunking, and fenced `claim_note_embedding` -> `gemini-embedding-2` -> `publish_note_chunks` indexing with retry and stale-attempt protection. |
| **Source-Aware Semantic Search** | Implemented (Task 010 + Stage 2F) | Authenticated `POST /api/search` and Library search panel supporting `All`, `PDFs only`, and `Notes only` filtering via `sourceTypes`, returning `sourceType` / `noteId`, cosine similarity scores, `#page=N` links for PDFs, and `/dashboard/notes?note=...` links for Notes. |
| **Notes-Aware RAG Chat with Citations** | Implemented (Task 011 + Stage 2F) | Grounded Q&A (`POST /api/ai/ask`) via `gemini-3.8-flash` (overridable via `GEMINI_CHAT_MODEL`) over retrieved PDF and Note passages, deterministic zero-match fallback, persisted `conversations` / `messages` / `message_sources`, XSS-safe Markdown + KaTeX + highlight.js rendering, distinct `PDF` (`Open PDF`) and `Note` (`Open note`) citations, and graceful unavailable-source handling. |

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

Second Brain separates Next.js App Router entry points, feature-scoped UI modules, neutral shared UI primitives, server-side domain services, infrastructure libraries, and PostgreSQL RLS boundaries.

```mermaid
flowchart TD
    Auth["Supabase Auth + SSR Proxy (src/proxy.ts)"] --> App["Protected Dashboard & API Routes"]

    subgraph PDFs["PDF Ingestion Pipeline"]
        Upload["Signed Storage XHR PUT"] --> Finalize["POST /api/documents/[id]/finalize (%PDF- check)"]
        Finalize --> Process["POST /api/documents/[id]/process (unpdf -> document_pages)"]
        Process --> PdfEmbed["POST /api/documents/[id]/embed (chunk -> countTokens -> gemini-embedding-2)"]
        PdfEmbed --> PdfPub["document_chunk_staging -> publish -> document_chunks (HNSW)"]
    end

    subgraph Notes["Markdown Notes Pipeline"]
        NotesUi["/dashboard/notes (Debounced Autosave + Live Preview)"] --> NotesCrud["/api/notes & /api/notes/[id] (content_version fencing)"]
        NotesUi --> NoteEmbed["POST /api/notes/[id]/embed (chunkNoteContent -> claim_note_embedding)"]
        NoteEmbed --> NotePub["gemini-embedding-2 -> publish_note_chunks -> document_chunks (HNSW)"]
    end

    subgraph Retrieval["Unified Search & Grounded RAG"]
        Query["POST /api/search or POST /api/ai/ask"] --> QEmbed["gemini-embedding-2 Query Vector (768d)"]
        QEmbed --> Match["match_document_chunks RPC (PDFs + Notes + RLS)"]
        Match -->|"Search"| SearchOut["Ranked Chunks -> #page=N or /dashboard/notes?note=..."]
        Match -->|"RAG (>0 matches)"| Gen["gemini-3.8-flash Grounded Answer"]
        Match -->|"RAG (0 matches)"| Fallback["Deterministic Insufficient-Evidence Fallback"]
        Gen --> Persist["Persist conversations, messages, message_sources"]
        Fallback --> Persist
    end
```

### Architectural Boundaries

- **App Router & API Routes (`src/app/`)**: Server Components render initial authenticated state for `/dashboard`, `/dashboard/library`, `/dashboard/notes`, `/dashboard/chat`, and `/dashboard/settings`, while Route Handlers under `src/app/api/` enforce `getAuthenticatedContext()` and `Cache-Control: no-store`.
- **Neutral Shared UI (`src/components/ui/`)**: Houses domain-agnostic icons, empty states, and the shared `MarkdownRenderer` (`react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, `rehype-highlight` with `skipHtml` and strict URL sanitization) reused by both AI Chat and the Notes live preview.
- **Feature Modules (`src/features/`)**: Organized by domain (`auth/`, `dashboard/`, `library/`, `notes/`, `chat/`) with client hooks handling `AbortController` cancellation, request sequencing, and optimistic concurrency.
- **Services & Pure Libs (`src/services/`, `src/lib/`)**: Domain services orchestrate Supabase and Gemini operations (`documents/`, `notes/`, `search/`, `ai/`, `auth/`), while `src/lib/` isolates validation, recursive chunking, RPC mapping, retry/error classification, and unit tests.
- **Supabase RLS & Security**: All routes and services run under cookie-scoped user credentials (`@supabase/ssr`), RLS policies, and `SECURITY INVOKER` SQL functions (`SET search_path = ''`), keeping `GEMINI_API_KEY` and `GEMINI_CHAT_MODEL` strictly behind `import "server-only"`.

Further specifications live in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md), [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md), [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md), and [`CHANGELOG.md`](./CHANGELOG.md).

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
│   │   │   │   ├── ask/                # POST /api/ai/ask (grounded RAG Q&A across PDFs & Notes)
│   │   │   │   └── conversations/      # GET list; GET/PATCH/DELETE /api/ai/conversations/[id]
│   │   │   ├── documents/              # prepare, finalize, abort, download, process, embed, delete
│   │   │   ├── health/supabase/        # GET /api/health/supabase
│   │   │   ├── notes/                  # GET/POST /api/notes; GET/PATCH/DELETE /api/notes/[id]; POST /embed
│   │   │   └── search/                 # POST /api/search (PDFs, Notes, or both)
│   │   ├── auth/confirm/               # Email confirmation handler
│   │   ├── dashboard/                  # Overview, library, notes, chat, and settings pages
│   │   └── login/ & signup/            # Authentication pages
│   ├── components/ui/                  # Shared icons, empty states, and shared MarkdownRenderer
│   ├── features/
│   │   ├── auth/                       # Login, signup, sign-out, resend confirmation
│   │   ├── chat/                       # Chat workspace, history sidebar, PDF/Note citation cards
│   │   ├── dashboard/                  # Navigation shell, summary stats, quick actions, recent PDFs
│   │   ├── library/                    # PDF dropzone, embed client, source-aware semantic search panel
│   │   └── notes/                      # Notes workspace, sidebar, Markdown editor, tags, autosave, indexing hooks
│   ├── lib/
│   │   ├── auth/                       # Redirect helpers
│   │   ├── chat/                       # Prompt builders, persistence mappers, Markdown/math sanitizer, tests
│   │   ├── documents/                  # Validation, recursive chunker, PDF URL, staging helpers, tests
│   │   ├── gemini/                     # Server-only env, retry/error classification, embeddings, generation
│   │   ├── notes/                      # Validation, Markdown chunker, HTTP bounds, UI state, RPC helpers, tests
│   │   ├── pdf/                        # Server-only unpdf text extraction
│   │   ├── search/                     # Search validation, source-type filters, RPC mapping, tests
│   │   └── supabase/                   # Browser, server, proxy clients and env helpers
│   ├── services/
│   │   ├── ai/                         # Conversations and RAG chat services
│   │   ├── auth/                       # Auth Server Actions
│   │   ├── documents/                  # PDF queries, storage lifecycle, extraction, embedding
│   │   ├── notes/                      # Notes CRUD service (queries.ts) & embedding service (embedding.ts)
│   │   └── search/                     # Semantic search service
│   ├── types/                          # Shared TypeScript interfaces
│   └── proxy.ts                        # Next.js 16 SSR session refresh and route guard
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

Populate `.env.local` with your own credentials (never commit `.env.local` or expose secrets):

| Variable | Required | Exposure | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Client & Server | Your Supabase project URL (`http://` or `https://`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Client & Server | Your Supabase publishable / anon key. |
| `GEMINI_API_KEY` | Yes (for AI/embeddings) | Server-only (`import "server-only"`) | Google Gemini API key used for `gemini-embedding-2` and chat generation. |
| `GEMINI_CHAT_MODEL` | Optional | Server-only (`import "server-only"`) | Optional chat generation model override; defaults to `gemini-3.8-flash` when unset. |

### 4. Start the Development Server

```powershell
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 5. Lint, TypeScript, Build, and Automated Tests

```powershell
pnpm lint
pnpm exec tsc --noEmit
pnpm build
```

Run all local `jiti` test suites:

```powershell
pnpm exec jiti src/lib/documents/__tests__/task009.test.ts
pnpm exec jiti src/lib/search/__tests__/task010.test.ts
pnpm exec jiti src/lib/chat/__tests__/task011.test.ts
pnpm exec jiti src/lib/notes/__tests__/task012-notes-backend.test.ts
pnpm exec jiti src/lib/notes/__tests__/task012-notes-crud.test.ts
pnpm exec jiti src/lib/notes/__tests__/task012-notes-api.test.ts
pnpm exec jiti src/lib/notes/__tests__/task012-notes-ui.test.ts
pnpm exec jiti src/lib/notes/__tests__/task012-notes-embedding.test.ts
```

> **Windows Note:** Inside restricted Windows sandboxes, `pnpm build` with Turbopack may fail creating an NTFS junction for `unpdf` (`os error 5`); running `pnpm build` in a normal local PowerShell terminal succeeds.

---

## Database Setup

Link the local workspace to your Supabase project:

```powershell
pnpm exec supabase login
pnpm exec supabase link --project-ref YOUR_PROJECT_REF
```

Migrations under [`supabase/migrations/`](./supabase/migrations):

1. [`20261202055825_initial_schema.sql`](./supabase/migrations/20261202055825_initial_schema.sql) - Core tables (`documents`, `document_chunks`, `conversations`, `messages`, `message_sources`), cosine HNSW index, RLS policies, and grants *(applied remotely)*.
2. [`20261202120500_storage_documents_bucket.sql`](./supabase/migrations/20261202120500_storage_documents_bucket.sql) - Private `documents` Storage bucket and user-scoped storage policies *(applied remotely)*.
3. [`20261204101500_document_pages.sql`](./supabase/migrations/20261204101500_document_pages.sql) - `document_pages`, `processing_attempt_id`, and `replace_document_pages` RPC *(applied remotely)*.
4. [`20261205100000_document_chunks_embedding_state.sql`](./supabase/migrations/20261205100000_document_chunks_embedding_state.sql) - `documents` embedding lifecycle columns, `document_chunk_staging`, claim/stage/fail/publish RPCs *(applied remotely)*.
5. [`20261208123500_semantic_search_rpc.sql`](./supabase/migrations/20261208123500_semantic_search_rpc.sql) - Semantic search RPC `public.match_document_chunks` *(applied remotely)*.
6. [`20261212100000_notes_knowledge_management.sql`](./supabase/migrations/20261212100000_notes_knowledge_management.sql) - `public.notes`, `documents.source_type` & `documents.note_id`, lifecycle checks, Note CRUD/embedding RPCs, and extended 4-arg `match_document_chunks` *(applied remotely; verified via `supabase migration list` and `inspect db`)*.

> **Remote Migration & Live Verification Note:**
> All six migrations are applied remotely (`pnpm exec supabase migration list --remote`), and live schema tables/indexes (`public.notes`, `documents_note_id_key`, `documents_user_source_type_created_idx`, `notes_user_pinned_updated_idx`, `notes_tags_gin_idx`) are present on `rhvlyfxwwoshkpouqqbm`. Keep local and remote state synced before pushing future migrations:
>
> ```powershell
> pnpm exec supabase migration list --remote
> pnpm exec supabase db push --dry-run --remote
> pnpm exec supabase db push --remote --yes
> ```

---

## Current Limitations

- **Pending Authenticated Live Integration Testing (Task 012):** All 6 migrations are deployed remotely (`rhvlyfxwwoshkpouqqbm`) and unauthenticated security/health checks + Gemini connectivity pass live, while **authenticated** live E2E verification of `/dashboard/notes`, `/api/notes/*`, Note indexing, and unified PDF/Note search & RAG requires a confirmed user session (`mailer_autoconfirm` is `false`; covered locally by 69/69 unit, SSR, and mocked route-handler tests).
- **Document & Note Processing Caps:** PDF extraction is bounded at `200` pages and `5 MiB` UTF-8 text; PDF and Note indexing are each capped at `500` chunks (`1,550` target / `1,800` max chars, `220`-char overlap). Notes embed in a single server request within a `45s` budget (`15` chunks/batch).
- **No OCR for Scanned PDFs:** Only PDFs with selectable embedded text can be extracted.
- **Synchronous RAG & Retrieval Calibration:** `POST /api/ai/ask` returns synchronous JSON responses, default similarity threshold (`0.45`) remains subject to calibration, and deleting or re-indexing a PDF or Note replaces/cascades chunk IDs referenced in historical `message_sources` rows.
- **Cancellation & Upstream Diagnostics:** Browser abort cancels UI waiting without rolling back already-submitted Postgres RPC writes; sanitized server logging tracks occasional upstream Gemini errors ([`dev-log/2026-12-10.md`](./dev-log/2026-12-10.md)).

---

## Project Roadmap

### Completed Milestones
- **Tasks 001-008:** Project foundation, authentication & SSR proxy, dashboard shell, PostgreSQL schema & RLS, private PDF upload/storage/download/delete, and `unpdf` extraction.
- **Task 009:** Deterministic recursive chunking, staged `gemini-embedding-2` (`768`-dim) generation, and atomic chunk publication.
- **Task 010:** Semantic vector search RPC, authenticated `POST /api/search`, and Library semantic search panel.
- **Task 011:** Grounded AI RAG chat (`POST /api/ai/ask`), persistent conversation threads, citation navigation, and XSS-safe Markdown + KaTeX + highlight.js rendering.

### Task 012 — Notes & Knowledge Management
- **Stage 2A:** PDF isolation and search contract - Completed.
- **Stage 2B:** Notes foundation and embedding support - Completed.
- **Stage 2C:** Notes CRUD service - Completed.
- **Stage 2D:** Notes CRUD API - Completed locally; remote schema deployed (authenticated live E2E testing pending).
- **Stage 2E:** Notes frontend (workspace, Markdown editor, tags, pinning, debounced autosave, optimistic concurrency) - Completed locally (automated unit & SSR tests passed; authenticated browser E2E testing pending).
- **Stage 2F:** Note indexing (`POST /api/notes/[id]/embed`), source-aware semantic search, and Note citations in RAG chat - Completed locally (automated unit, SSR & route tests passed; authenticated live E2E testing pending).
- **Deployment & E2E Verification:** `20261212100000_notes_knowledge_management.sql` applied remotely (`2026-12-21`); complete authenticated live E2E verification across Notes CRUD, Note indexing, and unified PDF/Note Search & RAG with a signed-in user session.

### Documented Future Improvements
- OCR support for scanned/image-only PDFs.
- Hybrid keyword (`tsvector`) + vector semantic search.
- Background worker queues for processing and indexing larger documents.

---

## Development Workflow

1. Review specifications under [`docs/`](./docs) before changing API contracts, services, or schema definitions.
2. Keep `GEMINI_API_KEY` and `GEMINI_CHAT_MODEL` strictly behind `import "server-only"` boundaries and preserve user-scoped Supabase RLS.
3. Run `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm build`, and all eight `jiti` unit test suites locally before staging commits or applying migrations.
