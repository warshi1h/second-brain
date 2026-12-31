# Second Brain

**An AI-powered personal knowledge management application for securely storing PDFs, authoring Markdown notes, indexing knowledge with 768-dimensional vector embeddings, running unified semantic search, and asking citation-backed questions through Retrieval-Augmented Generation (RAG).**

> **Deployment Status:** Deployed to production on **Vercel** (`https://second-brain-alpha-rouge-98.vercel.app`) with all six schema, storage, search, and notes migrations applied to **Supabase**. Final manual **Supabase Auth URL configuration** (production Site URL, redirect allowlist, and optional password recovery email template for the live domain) is tracked in [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md).

---

## Table of Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Technology Stack](#technology-stack)
- [Architecture](#architecture)
- [Repository Structure](#repository-structure)
- [Getting Started](#getting-started)
- [Database and Security](#database-and-security)
- [Testing](#testing)
- [Deployment](#deployment)
- [Roadmap](#roadmap)
- [License](#license)

---

## Features

| Capability | Summary |
|---|---|
| **Authentication & Password Recovery** | Email/password signup, login, email confirmation (`/auth/confirm`), password recovery request (`/forgot-password`), token-scrubbed reset page (`/reset-password`), strict recovery-session isolation, and SSR route protection (`src/proxy.ts`). |
| **Private PDF Storage & Library** | Upload `.pdf` files (`application/pdf`, `<= 25 MiB`) directly to private Supabase Storage (`documents` bucket) via signed upload URLs, validated server-side with `%PDF-` magic-byte checks, `60s` signed view/download URLs, and cascading deletes. |
| **PDF Text Extraction** | Server-side per-page extraction via `unpdf` (capped at `200` pages and `5 MiB` UTF-8 text) stored atomically in `public.document_pages` via `replace_document_pages`. |
| **Chunking & Gemini Embeddings** | Deterministic page-bounded recursive chunking (`1,550` target / `1,800` max chars, `220`-char overlap, `500` chunks max) embedded into 768-dimensional normalized `gemini-embedding-2` vectors and published atomically into `document_chunks` with cosine HNSW indexing. |
| **Markdown Notes Workspace** | Dedicated `/dashboard/notes` workspace featuring `Write` / `Split` / `Preview` editing rendered with a shared XSS-safe `MarkdownRenderer` (`react-markdown`, `remark-gfm`, `remark-math`, KaTeX math, `highlight.js` code highlighting with copy button). |
| **Tags, Pinning & Filtering** | Pin notes to the top of the sidebar, manage up to `20` deduplicated lowercase tags per note (`<= 32` chars each), search literally across titles/content, filter by tag or pinned status, and paginate results. |
| **Autosave & Automatic Indexing** | Debounced autosave (`800ms`) with `expectedContentVersion` optimistic concurrency (`409` conflict resolution UI), metadata-only edit preservation, and `1,400ms` post-save embedding via `POST /api/notes/[id]/embed`. |
| **Unified Semantic Search** | Authenticated `POST /api/search` and Library search panel supporting `All`, `PDFs only`, and `Notes only` source filtering with cosine similarity scores, `#page=N` PDF links, and direct `/dashboard/notes?note=...` links. |
| **Gemini-Powered RAG Chat** | Grounded Q&A (`/dashboard/chat`, `POST /api/ai/ask`) powered by `gemini-3.8-flash` (overridable via `GEMINI_CHAT_MODEL`), persistent conversation history (`conversations`, `messages`), expandable Markdown answers, and deterministic zero-match fallback without calling Gemini. |
| **Source-Grounded Citations** | Each assistant answer records ranked `message_sources` linking directly to cited PDF pages (`Open PDF at page N`) and Markdown Notes (`Open note`), with graceful labels if a historical source is later deleted or re-indexed. |
| **Supabase RLS Data Isolation** | Per-user ownership enforced across every database table, composite foreign key, RPC function, and private Storage path so users cannot view, search, chat against, modify, or delete another user's data. |

---

## Screenshots

Screenshots for the production deployment can be captured from `/dashboard`, `/dashboard/library`, `/dashboard/notes`, and `/dashboard/chat` and placed under a docs media folder when added:

- **Dashboard Overview** — `[Placeholder: Workspace summary metrics, recent PDFs, and quick navigation]`
- **Library & Semantic Search** — `[Placeholder: Private PDF uploader, extraction/embedding status cards, and source-filtered search results]`
- **Notes Workspace** — `[Placeholder: Sidebar filters, Split Markdown/KaTeX editor, tags/pinning controls, and indexing badge]`
- **AI Assistant (RAG Chat)** — `[Placeholder: Conversation sidebar, Markdown/LaTeX answer, and PDF/Note source citation cards]`

---

## Technology Stack

Verified against [`package.json`](./package.json) and [`supabase/config.jsonc`](./supabase/config.jsonc):

| Layer | Technology | Version |
|---|---|---|
| **Framework** | Next.js (App Router, Turbopack) | `^16.4.6` |
| **UI Library** | React & React DOM | `^19.3.1` |
| **Language** | TypeScript (strict mode, `noUncheckedIndexedAccess`) | `^6.0.3` |
| **Styling** | Tailwind CSS (`@tailwindcss/postcss`) | `^4.3.5` |
| **Auth, DB & Storage** | Supabase Auth, PostgreSQL 17, `pgvector` (`extensions.vector(768)` + HNSW), Supabase Storage, `@supabase/ssr` (`^0.12.7`), `@supabase/supabase-js` (`^2.120.0`) | Listed per package |
| **AI & Embeddings** | Google Gemini API via `@google/genai` (`gemini-embedding-2`, `gemini-3.8-flash`) | `^3.7.0` |
| **PDF Parsing** | `unpdf` (configured in `serverExternalPackages`) | `^2.2.3` |
| **Markdown, Math & Code** | `react-markdown` (`^10.1.0`), `remark-gfm` (`^4.0.1`), `remark-math` (`^6.0.0`), `rehype-katex` (`^7.0.1`), `katex` (`^0.19.1`), `rehype-highlight` (`^7.0.2`), `highlight.js` (`^11.12.0`) | Listed per package |
| **Testing & Tooling** | `@playwright/test` (`^1.66.1`), Node.js test suites (`pnpm exec jiti`), ESLint (`^10.16.0`), `eslint-config-next` (`^16.4.6`), Supabase CLI (`^3.4.0`), `pnpm` | Listed per package |

---

## Architecture

Second Brain separates Next.js App Router pages and API handlers, domain-scoped React features, neutral UI primitives, server-side orchestration services, pure validation/chunking libraries, and PostgreSQL RLS policies.

```mermaid
flowchart TD
    Auth["Supabase Auth + SSR Proxy (src/proxy.ts)"] --> Guard{"Authenticated & Not Recovery-Only?"}
    Guard -->|"Yes"| Workspace["Protected Dashboard Pages & /api/* Routes"]
    Guard -->|"No (Unauthenticated)"| Login["/login"]
    Guard -->|"Recovery Session"| Reset["/reset-password"]

    subgraph Ingestion["PDF & Notes Indexing Pipelines"]
        PdfUpload["Private PDF Signed Upload -> Finalize (%PDF-) -> Process (unpdf)"] --> PdfChunks["Stage Batches -> gemini-embedding-2 (768d) -> Publish"]
        NotesCrud["/dashboard/notes (800ms Autosave + Version Check)"] --> NoteEmbed["POST /api/notes/[id]/embed -> gemini-embedding-2 (768d)"]
        PdfChunks --> VectorStore[("public.document_chunks (HNSW vector_cosine_ops)")]
        NoteEmbed --> VectorStore
    end

    subgraph Retrieval["Unified Search & Grounded RAG"]
        Workspace --> Query["POST /api/search or POST /api/ai/ask"]
        Query --> QueryEmbed["gemini-embedding-2 Query Vector"]
        QueryEmbed --> Rpc["public.match_document_chunks (RLS + source_type Filter)"]
        VectorStore --> Rpc
        Rpc -->|"Search"| Results["Ranked Matches (#page=N or /dashboard/notes?note=...)"]
        Rpc -->|"RAG (>0 matches)"| GeminiGen["gemini-3.8-flash Grounded Answer"]
        Rpc -->|"RAG (0 matches)"| Fallback["Deterministic Insufficient-Evidence Fallback"]
        GeminiGen --> History[("conversations, messages, message_sources")]
        Fallback --> History
    end
```

### Layer Breakdown

- **Frontend & App Router (`src/app/`, `src/features/`, `src/components/ui/`)**:
  - Server Components load initial state for `/dashboard`, `/dashboard/library`, `/dashboard/notes`, `/dashboard/chat`, and `/dashboard/settings`.
  - Feature modules under `src/features/` isolate client components and hooks (`AbortController` request cancellation, serialized autosave, and stale-response prevention).
  - Shared primitives under `src/components/ui/` provide reusable components including `MarkdownRenderer` with `skipHtml` and `sanitizeMarkdownLinkHref()`.
- **Authentication & Session Management (`src/proxy.ts`, `src/lib/supabase/`, `src/app/auth/confirm/`, `src/services/auth/`)**:
  - `src/proxy.ts` delegates to `updateSession()`, refreshing cookies via `supabase.auth.getClaims()` and gating `/dashboard*` and auth routes.
  - Password recovery supports both PKCE/OTP token-hash links via `/auth/confirm` and URL hash fragment fallback routed cleanly to `/reset-password`.
- **Server-Side APIs & Services (`src/app/api/`, `src/services/`)**:
  - Authenticated Node.js Route Handlers validate session identity first, enforce request size limits (`512 KiB` on Note writes, bounded JSON bodies elsewhere), and return `Cache-Control: no-store` on API responses.
  - Domain services under `src/services/` (`auth`, `documents`, `notes`, `search`, `ai`) coordinate Supabase RPCs, Storage signed URLs, and Gemini calls.
- **PDF & Notes Processing (`src/lib/pdf/`, `src/lib/documents/`, `src/lib/notes/`, `src/lib/gemini/`)**:
  - PDFs use a staged pipeline (`document_pages` -> `document_chunk_staging` -> `document_chunks`) with attempt fencing (`processing_attempt_id`, `embedding_attempt_id`) and stale-lock recovery after 3 minutes.
  - Markdown Notes preserve paragraph, single-line, and sentence boundaries in `chunkNoteContent()`, fence indexing by `(attempt_id, content_version, content_hash)`, and preserve existing chunks/embeddings on metadata-only edits (`tags`, `isPinned`).
- **Semantic Retrieval & RAG Generation (`src/services/search/`, `src/services/ai/`, `src/lib/chat/`, `src/lib/gemini/`)**:
  - `searchUserDocuments()` embeds the query with prefix `task: search result | query: <query>` and invokes `public.match_document_chunks`.
  - `askRagAssistant()` retrieves up to 10 passages (`matchCount`), returns a deterministic fallback when zero matches qualify, and persists user/assistant turns plus `message_sources` only after answer generation succeeds.
- **Gemini Reliability & Error Diagnostics (`src/lib/gemini/`)**:
  - **Shared Request Deadline**: RAG requests share a `50s` total AI execution budget across query embedding and answer generation (leaving `10s` headroom under Vercel's `60s` route `maxDuration` for database persistence and response serialization) while forwarding abort signals to both stages.
  - **Bounded Retries & Backoff**: `generateRagAnswer()` executes up to `3` total attempts when the shared deadline permits, using exponential backoff with jitter (`1,000ms`–`8,000ms` base plus `0–500ms` jitter) and honoring available HTTP `Retry-After` headers and Google JSON `RetryInfo` delays.
  - **Selective Retry & Error Distinction**: Only transient API (`429`, `408`, `500`, `502`, `503`, `504`) and network failures are retried; authentication failures (`401`/`403`) and malformed requests (`400`/`404`/`422`) fail immediately without retrying and are distinguished from temporary service outages (requests stay on the configured model with no automatic model fallback).
  - **Sanitized Diagnostic Logging**: Failure logs emit strictly allowlisted fields (`httpStatus`, `googleErrorStatus`, `errorCategory`, `attempt`, `model`, `durationMs`, `causeCode`) while excluding API keys, authorization headers, prompts, RAG context, and private document or note content.

Additional technical documentation: [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) · [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md) · [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md) · [`docs/PROJECT_SPEC.md`](./docs/PROJECT_SPEC.md) · [`CHANGELOG.md`](./CHANGELOG.md).

---

## Repository Structure

```text
.
├── dev-log/                        # Development and testing logs
├── docs/                           # Architecture, schema, API contract, deployment, and spec docs
├── e2e/                            # Playwright E2E specs (auth/security, workflows, two-user RLS)
├── scripts/
│   └── run-unit-tests.mjs          # Runner executing all 12 unit/integration test suites via jiti
├── src/
│   ├── app/                        # App Router pages, layouts, /auth/confirm, and /api/* handlers
│   ├── components/ui/              # Shared icons, empty states, and MarkdownRenderer
│   ├── features/                   # Domain UI modules (auth, chat, dashboard, library, notes)
│   ├── lib/                        # Supabase/Gemini clients, validation, chunkers, RPC mappers, tests
│   ├── services/                   # Server Actions and backend domain services
│   ├── types/                      # Shared TypeScript domain contracts
│   └── proxy.ts                    # Next.js 16 session refresh and route guard
├── supabase/
│   ├── config.jsonc                # Supabase CLI project configuration
│   └── migrations/                 # PostgreSQL schema, storage, RLS, and RPC SQL migrations
├── next.config.ts                  # Marks unpdf as an external server package
├── playwright.config.ts            # Playwright configuration (next start on port 3198)
└── vercel.json                     # Vercel build config and global security response headers
```

---

## Getting Started

All commands below use **Windows PowerShell**.

### 1. Prerequisites

- **Node.js** (v20+ recommended; verified locally on Node v24)
- **pnpm**
- **Supabase** project with PostgreSQL (`pgvector` extension enabled), Auth, and Storage
- **Google Gemini API** key with access to `gemini-embedding-2` and `gemini-3.8-flash`

### 2. Clone & Install Dependencies

```powershell
git clone https://github.com/warshi1h/second-brain.git
Set-Location second-brain
pnpm install
```

### 3. Environment Variables

Copy [`.env.example`](./.env.example) to `.env.local` and supply your own credentials (never commit `.env.local`):

```powershell
Copy-Item .env.example .env.local
```

| Variable | Required | Scope | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Client & Server | Supabase project URL (`https://<project-ref>.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Client & Server | Supabase publishable/anon key (never use a service-role key). |
| `GEMINI_API_KEY` | Yes | Server-only | Google Gemini API key for embeddings and RAG chat generation. |
| `GEMINI_CHAT_MODEL` | Optional | Server-only | Chat model override (defaults to `gemini-3.8-flash`). |
| `PDF_MAX_PAGES` | Optional | Server-only | Extraction page ceiling (`<= 200`, defaults to `200`). |
| `PDF_MAX_EXTRACTED_TEXT_BYTES` | Optional | Server-only | Extraction UTF-8 byte ceiling (`<= 5242880`, defaults to `5242880`). |

### 4. Supabase Configuration & Database Migrations

1. Link your local workspace and push all six migrations under [`supabase/migrations/`](./supabase/migrations):

```powershell
pnpm exec supabase login
pnpm exec supabase link --project-ref YOUR_PROJECT_REF
pnpm exec supabase db push --dry-run --remote
pnpm exec supabase db push --remote --yes
```

Applied migration order:
1. `20261202055825_initial_schema.sql` — Core tables, cosine HNSW index, RLS, and table grants.
2. `20261202120500_storage_documents_bucket.sql` — Private `documents` bucket and Storage RLS policies.
3. `20261204101500_document_pages.sql` — `document_pages` and `replace_document_pages` RPC.
4. `20261205100000_document_chunks_embedding_state.sql` — Staged PDF chunk embedding tables and RPCs.
5. `20261208123500_semantic_search_rpc.sql` — Vector search RPC `public.match_document_chunks`.
6. `20261212100000_notes_knowledge_management.sql` — `public.notes`, `documents.source_type`/`note_id`, Note RPCs, and source-filtered search.

2. In **Supabase Dashboard → Authentication → URL Configuration**, add `http://localhost:3000` as the local Site URL and allow `http://localhost:3000/auth/confirm` and `http://localhost:3000/reset-password` under **Additional Redirect URLs**.

### 5. Run the Development Server

```powershell
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Database and Security

- **User Ownership & RLS**: Row-Level Security is enabled on all eight application tables (`documents`, `notes`, `document_pages`, `document_chunk_staging`, `document_chunks`, `conversations`, `messages`, `message_sources`) using `(SELECT auth.uid()) = user_id` policies for `authenticated` users only (`anon` and `PUBLIC` grants revoked). Composite foreign keys (`(document_id, user_id)`, `(note_id, user_id)`, `(message_id, user_id)`) prevent cross-user association even at the relational level. All database RPCs use `SECURITY INVOKER` with `SET search_path = ''`.
- **Private Storage**: Uploaded PDFs reside in the private `documents` bucket (`public = false`, `25 MiB` max, `application/pdf` only) keyed at `<user_id>/<document_id>/<filename>.pdf`, with `SELECT` / `INSERT` / `DELETE` RLS policies restricted to the user's top-level folder and no `UPDATE` policy.
- **Authenticated API Access**: Route Handlers under [`src/app/api/`](./src/app/api) validate user sessions via `getAuthenticatedContext()` before reading request payloads or querying the database, return `401` + `Cache-Control: no-store` on unauthenticated calls, return `404` on inaccessible/cross-user IDs, and withhold raw SQL details and stack traces.
- **Recovery Session Isolation & Origin Validation**: Password-reset sessions verified via `/auth/confirm?type=recovery` or `/reset-password` set an `httpOnly` `sb_recovery_only` cookie and carry the `recovery` AMR claim. [`src/lib/supabase/proxy.ts`](./src/lib/supabase/proxy.ts) and [`src/app/dashboard/layout.tsx`](./src/app/dashboard/layout.tsx) redirect recovery sessions away from `/dashboard*`, while `getAuthenticatedContext()` checks both the `sb_recovery_only` cookie and JWT `recovery` AMR claims to reject recovery sessions from `/api/*` endpoints until password update completes. Auth email links (`redirectTo`, `emailRedirectTo`) are restricted via [`resolveTrustedAuthOrigin()`](./src/lib/auth/origin.ts) to explicitly configured or platform-verified origins (`NEXT_PUBLIC_APP_URL`, `AUTH_TRUSTED_ORIGINS`, Vercel deployment URLs, or local loopback outside Vercel production).
- **Server-Side Gemini Credentials**: [`src/lib/gemini/`](./src/lib/gemini) and server embedding/RAG services are guarded with `import "server-only"`, keeping `GEMINI_API_KEY` and `GEMINI_CHAT_MODEL` strictly on the server without `NEXT_PUBLIC_` exposure.

---

## Testing

### Test & Quality Commands

```powershell
pnpm test                   # Run all 12 unit & integration test suites via jiti
pnpm lint                   # Run ESLint across the repository
pnpm exec tsc --noEmit      # Run TypeScript strict type checking
pnpm build                  # Build Next.js production bundle
pnpm test:e2e               # Run Playwright browser suite against `next start -p 3198`
```

> **Optional E2E Credentials:** Tests in [`e2e/auth-and-security.spec.ts`](./e2e/auth-and-security.spec.ts) run against public routes, redirects, recovery UX, and live anonymous RLS without user credentials. [`e2e/authenticated-workflows.spec.ts`](./e2e/authenticated-workflows.spec.ts) and [`e2e/two-user-rls.spec.ts`](./e2e/two-user-rls.spec.ts) read `E2E_TEST_EMAIL` / `E2E_TEST_PASSWORD` and `E2E_TEST_USER2_EMAIL` / `E2E_TEST_USER2_PASSWORD` from `.env.local` or the shell environment and skip gracefully if unconfigured.

### Latest Completed Verification Run

The counts below reflect the results observed during the **Production Finalisation** verification pass across current application code and tests:

| Check | Command | Observed Result | Scope & Notes |
|---|---|---|---|
| **Unit & Integration** | `pnpm test` | **94 / 94 passed** (12 suites, 0 failed, 0 skipped) | Covers auth/recovery isolation & trusted origin validation, PDF validation/abort/chunking/embedding, search RPC/API mapping, RAG/Markdown sanitizer, Notes validation/CRUD/API/UI/embedding, dialog/timestamp helpers, and request body bounds. |
| **ESLint** | `pnpm lint` | **Passed** (0 errors) | Full repository lint check. |
| **TypeScript** | `pnpm exec tsc --noEmit` | **Passed** (0 errors) | Strict type checking across `src/` and `e2e/`. |
| **End-to-End (Live)** | `pnpm test:e2e` | **12 / 12 passed** (0 failed, 0 skipped) | Ran outside the Windows sandbox against live Supabase + Gemini: public/recovery/theme/anonymous-RLS guards (`9/9`), full authenticated PDF/Notes/Search/RAG/cleanup + responsive dashboard viewports (`2/2`), and two-user DB/Storage/API/search isolation (`1/1`). Live Supabase recovery email inbox delivery requires a real inbox outside Playwright. |
| **Production Build** | `pnpm build` | **Passed** (outside Windows sandbox) | Built all App Router pages, dynamic API routes, and Proxy (`next build` inside a restricted Windows sandbox hits a Turbopack `unpdf` NTFS junction `os error 5` restriction). |

---

## Deployment

Production hosting runs on **Vercel** (`vercel.json` configures `pnpm install --frozen-lockfile`, `pnpm build`, and baseline HTTP security headers: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`), with `unpdf` externalized in [`next.config.ts`](./next.config.ts) and extended `maxDuration` settings (`60s` on document process/embed, note embed, and AI ask routes; `30s` on search).

1. **Vercel Environment Variables**: Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `GEMINI_API_KEY` (plus optional `GEMINI_CHAT_MODEL`, `PDF_MAX_PAGES`, `PDF_MAX_EXTRACTED_TEXT_BYTES`) in Vercel Project Settings.
2. **Vercel Deployment vs. Manual Production Auth Setup**: While the Vercel production deployment is live, ensure **Supabase Dashboard → Authentication → URL Configuration** manually matches your exact production Vercel origin (`Site URL`, `https://<your-vercel-domain>/auth/confirm`, `https://<your-vercel-domain>/reset-password`, `https://<your-vercel-domain>/login`, and optionally the `token_hash` Reset Password email template described in [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md)).
3. **Post-Deployment Smoke Checks**: Confirm `GET /api/health/supabase` returns `200`, unauthenticated `/dashboard` redirects to `/login`, protected `/api/*` routes return `401` + `Cache-Control: no-store`, and email confirmation / password reset links route back to the production domain.

---

## Roadmap

Core knowledge workflows (authentication, password recovery, private PDF pipeline, Markdown notes workspace with autosave and indexing, unified semantic search, citation-backed RAG chat, and RLS isolation) are complete. Remaining future enhancements include:

- **OCR Support**: Extract text from scanned or image-only PDFs that lack selectable embedded text.
- **Hybrid Search**: Combine PostgreSQL full-text keyword ranking (`tsvector`) with `pgvector` semantic similarity.
- **Background Processing Queues**: Asynchronous worker queues for documents exceeding the current serverless `200`-page / `500`-chunk limits.
- **Distributed Rate Limiting**: Cross-instance per-user rate limiting (e.g., Redis/Upstash or edge quotas) across AI generation, search, and document/note indexing endpoints (not bundled in the current deployment, which relies on upstream Gemini HTTP `429` handling and single-tab client locks).
- **Workspace Settings Controls**: User-configurable chat model defaults, citation preferences, and connected integrations on `/dashboard/settings`.

---

## Development

Second Brain is actively developed with a focus on reliable AI-powered
knowledge retrieval, clean user experience, and secure personal data management.

## License

No `LICENSE` file is currently present in this repository. All rights remain with the repository owner unless a license is explicitly added.
