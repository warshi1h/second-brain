# Second Brain — Architecture

## High-Level Design

Second Brain follows a modular Next.js App Router architecture with strict separation between routing/UI, client hooks, domain services, shared utilities, and type definitions.

---

## Directory Responsibilities (`src/`)

> Directories are created incrementally as features are introduced.

```text
src/
├── app/          # Next.js App Router pages, layouts, route groups, and API Route Handlers
├── components/   # Reusable UI primitives (e.g., ui/) and feature-scoped components
├── hooks/        # Custom React hooks for client-side state and interactions
├── lib/          # Low-level utilities, configuration parsers, and external SDK clients
├── services/     # Domain business logic and orchestration (notes, search, AI pipelines)
└── types/        # Shared TypeScript interfaces, DTOs, and domain models
```

### Dependency Flow

- `app/` may import from `components/`, `hooks/`, `services/`, `lib/`, and `types/`.
- `components/` and `hooks/` should remain presentation/UI focused and delegate domain operations to `services/`.
- `services/` encapsulate business rules and coordinate calls to `lib/` (e.g., future Supabase/Gemini clients).
- `lib/` provides stateless helpers and thin SDK wrappers without owning UI state.
- `types/` contains pure TypeScript definitions with zero runtime dependencies.

---

## Rendering & Boundary Strategy

- **Server Components by Default**: Pages and layouts in `src/app/` default to React Server Components to minimize client bundle size.
- **Client Components (`"use client"`)**: Isolated to interactive UI leaves inside `src/components/` or `src/hooks/`.
- **Server-Only Secrets**: Sensitive keys (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`) must only ever be read in server-side contexts (Route Handlers, Server Actions, or Server Components)—never exposed to client bundles.

---

## Planned Integration Boundaries

- **Supabase (`src/lib/supabase/`, future)**: Separate browser client (anon key) and server client (cookie-aware / service role where explicitly required) with Row-Level Security (RLS) enforced per user.
- **Gemini API (`src/lib/gemini/` & `src/services/ai/`, future)**: Server-side only orchestration for text generation, summarization, and embedding generation.
