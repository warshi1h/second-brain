# Second Brain — Project Specification

## Overview

**Second Brain** is a personal AI-powered knowledge management web application designed to help users capture, organize, retrieve, and synthesize their notes, documents, and ideas in one unified workspace.

---

## Core Objectives

1. **Effortless Knowledge Capture**: Save quick notes, structured markdown documents, and reference materials.
2. **Semantic Organization**: Group and tag knowledge without rigid folder hierarchies.
3. **Intelligent Retrieval**: Combine keyword search with semantic/vector search to surface relevant context instantly.
4. **AI-Assisted Synthesis**: Query personal knowledge using natural language with grounded, source-cited responses via the Gemini API.

---

## Tech Stack

| Layer | Technology | Status |
| --- | --- | --- |
| Framework | Next.js (App Router, Turbopack) | Implemented |
| UI Library | React 19 + TypeScript (Strict Mode) | Implemented |
| Styling & Rendering | Tailwind CSS v4, `react-markdown`, KaTeX, `highlight.js` | Implemented |
| Database, Auth & Storage | Supabase (Auth + Recovery Isolation, PostgreSQL 17 + `pgvector` HNSW, Private Storage + RLS) | Implemented |
| PDF Extraction | `unpdf` (page-bounded server extraction) | Implemented |
| AI / Embeddings | Google Gemini API (`gemini-embedding-2` 768d + `gemini-3.8-flash` RAG) | Implemented |
| Testing | Node unit/integration suites (`jiti`) + Playwright E2E | Implemented |
| Package Manager | pnpm | Implemented |

---

## Implemented Milestones & Future Roadmap

### Completed Phases
1. **Foundation, UI & Auth (`Tasks 001–006`, `Task 017`, UI Redesign)**: Next.js App Router workspace, Warm Paper light default + Midnight Ink dark toggle, geometric `"S"` brand identity, Supabase SSR proxy (`src/proxy.ts`), email confirmation, and isolated password recovery (`/forgot-password`, `/reset-password`).
2. **Private PDF Ingestion & Embeddings (`Tasks 007–009`)**: Signed Storage uploads (`<= 25 MiB`), `%PDF-` verification, `unpdf` extraction (`<= 200` pages), recursive page-bounded chunking, and resumable attempt-fenced `gemini-embedding-2` indexing.
3. **Notes Knowledge Workspace (`Task 012`)**: Markdown Notes CRUD + debounced autosave with `expectedContentVersion` (`409`) concurrency control, tags, pinning, search/filtering, and boundary-preserving Note indexing.
4. **Unified Search & Citation-Backed RAG (`Tasks 010–011`, Gemini Reliability)**: `pgvector` cosine search across PDFs and Notes (`All` / `PDFs only` / `Notes only`), grounded RAG Q&A (`gemini-3.8-flash`), retry/deadline hardening (`50s` budget / `38s` attempt timeout / up to `3` attempts), persistent conversations, and clickable PDF page / Note citations.

### Future Enhancements (Not Yet Implemented)
- **OCR Pipeline**: Text extraction for scanned / image-only PDFs lacking selectable text.
- **Hybrid Search**: Combining PostgreSQL full-text (`tsvector`) keyword ranking with vector similarity.
- **Background Queues**: Async job queues for documents larger than synchronous serverless limits (`200` pages / `500` chunks).
- **Distributed Rate Limiting**: Cross-instance throttling (e.g., Redis/Upstash or edge quotas) on expensive AI and ingestion routes.
- **Workspace Settings Controls**: User-configurable defaults and preferences on `/dashboard/settings`.
