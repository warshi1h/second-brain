# Second Brain — Architecture

## High-Level Design

Second Brain follows a modular Next.js App Router architecture with strict separation between routing/UI, client hooks, domain services, shared utilities, and type definitions.

---

## Repository Layout

```text
├── docs/               # Product, architecture, database schema, and API specifications
├── supabase/
│   ├── config.jsonc    # Supabase CLI configuration
│   └── migrations/     # Version-controlled PostgreSQL schema & RLS migrations
└── src/
    ├── proxy.ts        # Next.js 16 request proxy for Supabase session cookie refresh
    ├── app/            # Next.js App Router pages, layouts, and API Route Handlers
    ├── components/     # Reusable UI primitives and feature-scoped components
    ├── hooks/          # Custom React hooks for client-side state and interactions
    ├── lib/            # Low-level utilities, configuration parsers, and SDK clients
    ├── services/       # Domain business logic and orchestration (notes, search, AI)
    └── types/          # Shared TypeScript interfaces, DTOs, and domain models
```

> Directories under `src/` are created incrementally as features are introduced.

### Dependency Flow

- `app/` may import from `components/`, `hooks/`, `services/`, `lib/`, and `types/`.
- `components/` and `hooks/` should remain presentation/UI focused and delegate domain operations to `services/`.
- `services/` encapsulate business rules and coordinate calls to `lib/` (e.g., Supabase or future Gemini clients).
- `lib/` provides stateless helpers and thin SDK wrappers without owning UI state.
- `types/` contains pure TypeScript definitions with zero runtime dependencies.

---

## Rendering & Boundary Strategy

- **Server Components by Default**: Pages and layouts in `src/app/` default to React Server Components to minimize client bundle size.
- **Client Components (`"use client"`)**: Isolated to interactive UI leaves inside `src/components/` or `src/hooks/`.
- **Server-Only Secrets**: Sensitive server-only keys (such as the planned `GEMINI_API_KEY`) must only ever be read in server-side contexts (Route Handlers, Server Actions, or Server Components)—never exposed to client bundles.

---

## Integration Boundaries

- **Supabase (`src/lib/supabase/`, `src/proxy.ts`, `supabase/migrations/`)**:
  - Browser client (`client.ts`) and cookie-aware server client (`server.ts`) built with `@supabase/ssr` using `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
  - Next.js 16 `src/proxy.ts` invokes `updateSession()` (`supabase.auth.getClaims()`) to refresh auth session cookies across requests.
  - Database access relies on user-scoped Row-Level Security (RLS) policies and composite foreign-key constraints rather than privileged service-role keys.
- **Gemini API (`src/lib/gemini/` & `src/services/ai/`, planned)**: Server-side only orchestration for text generation, summarization, and 768-dimensional embedding generation.
