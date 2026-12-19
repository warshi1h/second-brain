# Second Brain — Architecture

## High-Level Design

Second Brain follows a feature-based, full-stack Next.js App Router architecture designed for clarity and strict separation between routing, shared UI primitives, feature modules, server-side orchestration services, infrastructure utilities, and TypeScript types.

---

## Repository Layout

```text
├── docs/                   # Product, architecture, database schema, and API specifications
├── supabase/
│   ├── config.jsonc        # Supabase CLI configuration
│   └── migrations/         # Version-controlled PostgreSQL schema & RLS migrations
└── src/
    ├── proxy.ts            # Next.js 16 request proxy for session refresh & route gating
    ├── app/                # App Router pages, layouts, route handlers, and routing
    ├── components/
    │   └── ui/             # Reusable cross-feature UI primitives (icons, empty states, MarkdownRenderer)
    ├── features/           # Feature-scoped frontend components, config, hooks, & feature types
    │   ├── auth/
    │   ├── chat/
    │   ├── dashboard/
    │   ├── library/
    │   └── notes/
    ├── services/           # Server-side business logic & orchestration ("use server" actions, domain services)
    │   ├── ai/
    │   ├── auth/
    │   ├── documents/
    │   ├── notes/
    │   └── search/
    ├── lib/                # Infrastructure, Supabase/Gemini clients, validation, chunkers, & tests
    │   ├── auth/
    │   ├── chat/
    │   ├── documents/
    │   ├── gemini/
    │   ├── notes/
    │   ├── pdf/
    │   ├── search/
    │   └── supabase/
    └── types/              # Shared cross-feature TypeScript types
```

> New feature folders (e.g., `features/library/`, `features/chat/`, `services/documents/`, `lib/gemini/`) are created incrementally as those capabilities are implemented—never as empty placeholders.

---

## Layer Responsibilities & Dependency Rules

| Layer | Responsibility | Allowed Imports |
| --- | --- | --- |
| `src/app/` | Routes, Server/Client page shells, layouts, Route Handlers | `features/`, `components/ui/`, `services/`, `lib/`, `types/` |
| `src/features/<feature>/` | Feature-specific UI components, hooks, config, and feature-local types | `components/ui/`, `services/` (`"use server"` actions), client-safe `lib/`, `types/`, own feature modules |
| `src/components/ui/` | Reusable, domain-agnostic UI primitives | `types/` (and other `components/ui/`) |
| `src/services/` | Server-side business logic, validation, and orchestration | `lib/`, `types/` |
| `src/lib/` | Infrastructure wrappers (Supabase clients, future Gemini client) and pure utilities | `types/` (and sibling `lib/` helpers) |
| `src/types/` | Genuinely shared cross-feature TypeScript types | Other `types/` only (zero runtime dependencies) |

### Type Placement Rule
- Keep genuinely shared types (such as `AppIconName`, `AuthActionState`, or shared cross-feature domain contracts) in `src/types/`.
- Keep feature-specific types inside `src/features/<feature>/types.ts` when new features are built.

---

## Server / Client Boundary Strategy

- **Server Components by Default**: Pages and layouts in `src/app/` default to React Server Components to minimize client bundles and enforce server-side checks (e.g., `supabase.auth.getUser()` in `src/app/dashboard/layout.tsx`).
- **Client Components (`"use client"`)**: Isolated to interactive UI leaves inside `src/features/*/components/` (forms, sign-out button, responsive sidebar drawer).
- **Server-Only Protection (`import "server-only"`)**:
  - Protect strictly server-only infrastructure and domain service modules (especially future `src/lib/gemini/*`, document-parsing, and embedding services) with `import "server-only"` when introducing those modules (alongside the `server-only` package).
  - Do **not** add `import "server-only"` to `"use server"` Server Action files imported by Client Components (e.g., `src/services/auth/actions.ts`), or to shared client/server helpers such as `src/lib/supabase/env.ts` (imported by `src/lib/supabase/client.ts`).
- **Server-Only Secrets**: Sensitive server-only keys (such as the planned `GEMINI_API_KEY`) must only ever be read in server-side contexts—never exposed to client bundles.

---

## Integration Boundaries

- **Supabase (`src/lib/supabase/`, `src/proxy.ts`, `supabase/migrations/`)**:
  - Browser client (`client.ts`) and cookie-aware server client (`server.ts`) built with `@supabase/ssr` using `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
  - Next.js 16 `src/proxy.ts` invokes `updateSession()` (`supabase.auth.getClaims()`) to refresh auth session cookies and enforce route redirects cleanly.
  - Database access relies on user-scoped Row-Level Security (RLS) policies, explicit least-privilege table `GRANT`s, and composite foreign-key constraints rather than privileged service-role keys.
- **Gemini API (`src/lib/gemini/`, `src/services/ai/`, `src/services/documents/`, `src/services/notes/`, `src/services/search/`)**: Server-side only orchestration for 768-dimensional `gemini-embedding-2` generation (PDFs, Markdown Notes, and search queries) and grounded `gemini-3.8-flash` RAG responses (overridable via `GEMINI_CHAT_MODEL`).
