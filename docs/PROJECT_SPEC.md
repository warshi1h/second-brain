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
| Framework | Next.js (App Router) | Active (Phase 1) |
| UI Library | React + TypeScript (Strict Mode) | Active (Phase 1) |
| Styling | Tailwind CSS | Active (Phase 1) |
| Component Primitives | shadcn/ui | Planned |
| Database & Auth | Supabase (PostgreSQL + pgvector + Auth) | Planned |
| AI / Embeddings | Google Gemini API | Planned |
| Package Manager | pnpm | Active (Phase 1) |

---

## Incremental Roadmap

### Phase 1: Project Foundation (Current)
- Initialize Next.js App Router + TypeScript strict mode + Tailwind CSS + ESLint.
- Establish scalable `src/` directory architecture and documentation under `docs/`.
- Configure `.gitignore` and `.env.example` for future credentials.
- Deliver a minimal, responsive landing page and verify clean production builds.

### Phase 2: UI Foundation & Design System
- Integrate `shadcn/ui` primitives and core layout shells.
- Implement workspace navigation and note-taking UI prototypes.

### Phase 3: Authentication & Core Persistence
- Integrate Supabase Auth and database client boundaries.
- Implement CRUD workflows for notes, tags, and collections.

### Phase 4: Document Ingestion & AI Workflows
- Support document uploads, chunking, and vector embeddings.
- Integrate Gemini API for semantic Q&A, summarization, and knowledge synthesis.

---

## Non-Goals (Phase 1)
- No authentication flows or user sessions.
- No database connections, migrations, or seed scripts.
- No AI API calls, embeddings, or document upload pipelines.
