# Changelog

Chronological summary of completed project milestones in **Second Brain**, based on the repository commit history, database migrations, and development logs.

---

## Current Verification & Deployment State

- **Database Schema & Remote Migrations:** All six SQL migrations under [`supabase/migrations/`](./supabase/migrations) (through `20261212100000_notes_knowledge_management.sql`) are **applied remotely** on Supabase project `rhvlyfxwwoshkpouqqbm`.
- **Production Deployment:** Deployed on **Vercel** ([`vercel.json`](./vercel.json)), with manual Supabase Auth URL Configuration (Site URL, redirect allowlists, and reset-password template) tracked in [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md).

---

## Completed Milestones (Chronological)

### 2026-12-01 — Project Foundation, Dashboard Shell & Supabase Clients (`Tasks 001–003`)
- Initialized the Next.js App Router, React, strict TypeScript, Tailwind CSS v4, and ESLint workspace (`b1d45f5`).
- Built the responsive dashboard navigation shell (`39bba7a`).
- Integrated `@supabase/ssr` and `@supabase/supabase-js` client boundaries and SSR proxy setup (`81973c4`).

### 2026-12-02 to 2026-12-03 — Core Schema, Authentication & Private PDF Library (`Tasks 004–007`)
- Added [`20261202055825_initial_schema.sql`](./supabase/migrations/20261202055825_initial_schema.sql) defining `documents`, `document_chunks`, `conversations`, `messages`, `message_sources`, cosine HNSW vector indexing, and RLS policies, plus [`20261202120500_storage_documents_bucket.sql`](./supabase/migrations/20261202120500_storage_documents_bucket.sql) for the private `documents` Storage bucket (`89d62e1`).
- Implemented email/password signup, login, email confirmation (`/auth/confirm`), and SSR route protection (`d44b1f5`).
- Implemented private PDF upload via signed URLs, `%PDF-` validation, signed downloads, and cascading deletion (`c6fe75e`), followed by initial project documentation (`c991d49`).

### 2026-12-04 — PDF Text Extraction Pipeline (`Task 008`)
- Added [`20261204101500_document_pages.sql`](./supabase/migrations/20261204101500_document_pages.sql) with `document_pages`, `processing_attempt_id`, and `replace_document_pages` RPC.
- Implemented server-side `unpdf` page-by-page extraction (`POST /api/documents/[id]/process`) and Library processing status integration (`f7adee3`, `4c4189b`).

### 2026-12-05 to 2026-12-07 — Document Chunking & Resumable Embeddings (`Task 009`)
- Implemented deterministic page-bounded recursive text chunking (`1,550` target / `1,800` max characters, `220`-char overlap, `500` chunks max) and 768-dimensional `gemini-embedding-2` generation (`285ca0d`).
- Added [`20261205100000_document_chunks_embedding_state.sql`](./supabase/migrations/20261205100000_document_chunks_embedding_state.sql) for staged chunk publication and attempt fencing (`5eec46b`, hardened in `46a007f`), deployed to production Supabase (`2bccf9b`), and integrated indexing triggers into the Library (`0b2493d`, `6ae4313`).

### 2026-12-08 — Semantic Search Engine (`Task 010`)
- Added and deployed [`20261208123500_semantic_search_rpc.sql`](./supabase/migrations/20261208123500_semantic_search_rpc.sql) implementing `public.match_document_chunks` (`c073e87`).
- Built Gemini query embeddings (`6527407`), authenticated `POST /api/search` (`3aed940`), Library semantic search UI with `#page=N` PDF links (`06f89e1`), and Task 010 tests and docs (`8c15657`).

### 2026-12-09 to 2026-12-11 — AI Chat with RAG, Markdown Rendering & Gemini Diagnostics (`Task 011`)
- Built the grounded RAG service using `gemini-3.8-flash` (overridable via `GEMINI_CHAT_MODEL`) and deterministic zero-match fallbacks (`01f9aea`).
- Added authenticated `/api/ai/ask` and `/api/ai/conversations` endpoints (`6a3bd48`) and the `/dashboard/chat` workspace with conversation management and PDF citations (`bafa2ae`).
- Recorded live end-to-end RAG testing in [`dev-log/2026-12-10.md`](./dev-log/2026-12-10.md) and [`docs/TASK011_TESTING_LOG.md`](./docs/TASK011_TESTING_LOG.md) (`f1fb6eb`, `574ed76`).
- Added XSS-safe Markdown, KaTeX math, and `highlight.js` code rendering (`fe9e8f6`) plus structured nested error classification and timeout diagnostics for Gemini requests (`0e1f420`).

### 2026-12-12 to 2026-12-19 — Notes & Knowledge Management (`Task 012`, Stages 2A–2F)
- **Stage 2A (Schema & PDF Isolation):** Authored [`20261212100000_notes_knowledge_management.sql`](./supabase/migrations/20261212100000_notes_knowledge_management.sql) (`notes` table, `documents.source_type` / `documents.note_id`, Note CRUD/embedding RPCs, and 4-argument `match_document_chunks`), isolated PDF queries/mutations to `source_type = 'pdf'`, and extended search contracts with `sourceTypes` (`80d046f`, `68547c2`).
- **Stage 2B (Notes Foundation):** Added separator-preserving Markdown chunking (`chunkNoteContent`), Notes validation (`200 KiB` Markdown limit, `<= 20` normalized tags, NUL rejection), 768-dim batch embedding helpers, and RPC mappers (`61db205`, `b44190a`).
- **Stages 2C–2D (Notes Service & API):** Implemented RLS-scoped Notes CRUD services (`3f9cc0b`) and authenticated `/api/notes` and `/api/notes/[id]` routes with optimistic `expectedContentVersion` concurrency (`409`) and `512 KiB` body limits (`f2f40ab`, `a0180ff`).
- **Stage 2E (Notes Frontend & Shared Markdown):** Extracted neutral shared [`MarkdownRenderer`](./src/components/ui/markdown-renderer.tsx) (`80fbf0b`) and built `/dashboard/notes` with `Write` / `Split` / `Preview` Markdown modes, tag/pin management, search/filters, pagination, debounced autosave (`800ms`) with conflict recovery, delete confirmation, and dashboard navigation/stats integration (`5ac44a8`).
- **Stage 2F (Note Indexing & AI Integration):** Implemented fenced Note embedding (`POST /api/notes/[id]/embed` and `1,400ms` post-save indexing hook), `All` / `PDFs only` / `Notes only` filtering in Semantic Search (`310999d`), and Notes-aware RAG grounding prompts, `message_sources` mapping, and `PDF` / `Note` citations with deleted-note fallbacks in AI Chat (`d9e49da`).

### Task 013 — Automated Test Runner, Playwright E2E & Notes/Security Fixes
- Added unified `jiti` unit test runner ([`scripts/run-unit-tests.mjs`](./scripts/run-unit-tests.mjs)), Playwright E2E configuration ([`playwright.config.ts`](./playwright.config.ts)), and live browser specs covering auth guards, live PDF/Notes/RAG workflows, and two-user RLS isolation ([`e2e/`](./e2e)).
- Fixed PostgREST relationship disambiguation in Notes queries (`documents!notes_document_user_fkey!inner`), resolved `NoteEditor` hydration mismatch, prevented stale indexing responses from overwriting newer note versions, and hardened document API auth-before-read and `Cache-Control: no-store` headers.

### Tasks 014–018 — Production Readiness, Password Recovery & Two-User RLS Verification
- Implemented bounded streaming JSON request-body checks (`src/lib/http/request-body.ts`), global Vercel security headers ([`vercel.json`](./vercel.json)), and sanitized database/storage error mapping.
- Implemented complete Supabase password recovery (`/forgot-password`, `/reset-password`, `/auth/confirm`, hash fallback & URL token scrubbing, and `sb_recovery_only` / `recovery` AMR session isolation).
- Verified live multi-page PDF upload, Storage persistence, Notes workflows, mixed-source RAG, and two-user DB/Storage isolation (`e2e/two-user-rls.spec.ts`), documented in [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md).

### UI Redesign (Iterations 1 & 2) & Brand Identity
- Redesigned Second Brain with a Warm Paper (`#F6F2E9`) light default theme, user-selectable Midnight Ink (`#0F1726`) dark mode (`ThemeToggle` persisted in `sb_theme`), `Newsreader` / `Plus Jakarta Sans` / `JetBrains Mono` typography, and the two-tone geometric `"S"` [`BrandLogo`](./src/components/ui/brand-mark.tsx) + [`icon.svg`](./src/app/icon.svg).

### Gemini AI Generation Reliability & Timeout Hardening
- Increased chat generation tolerance to up to `3` total attempts with exponential backoff and jitter (`Retry-After` / `RetryInfo` support), `LOW` thinking level, `38s` per-attempt timeout, `47s` generation deadline, `50s` shared request budget under Vercel's `60s` `maxDuration`, depth-bounded `.cause` error classification, and strictly allowlisted non-secret diagnostic logs.

### Production Finalisation Hardening
- Extended `getAuthenticatedContext()` to enforce JWT `recovery` AMR claim isolation alongside `sb_recovery_only` cookies, and restricted `getSafeOrigin()` in [`src/services/auth/actions.ts`](./src/services/auth/actions.ts) via [`resolveTrustedAuthOrigin()`](./src/lib/auth/origin.ts) against explicitly trusted origins.
- Eliminated the Notes autosave/delete race by cancelling pending debounce timers and aborting in-flight saves before deleting the active note.
- Updated `POST /api/documents/[id]/abort` to reject non-empty malformed JSON (`400` + `no-store`) while preserving empty-body defaults, standardized `401` session-expiry handling and `AbortSignal` cleanup across Library PDF/search/embedding workflows, added shared `Tab`/`Shift+Tab` modal focus trapping (`ConfirmDeleteDialog`), and replaced fixed UTC displays with hydration-safe [`LocalTimestamp`](./src/components/ui/local-timestamp.tsx).
