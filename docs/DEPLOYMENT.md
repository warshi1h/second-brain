# Second Brain — Production Deployment Guide (Vercel + Supabase)

---

## 1. Prerequisites

- **GitHub Repository**: Connected to Vercel (`main` branch).
- **Supabase Project**: Active Supabase project (`rhvlyfxwwoshkpouqqbm`) with all 6 migrations under [`supabase/migrations/`](../supabase/migrations) applied:
  1. `20261202055825_initial_schema.sql`
  2. `20261202120500_storage_documents_bucket.sql`
  3. `20261204101500_document_pages.sql`
  4. `20261205100000_document_chunks_embedding_state.sql`
  5. `20261208123500_semantic_search_rpc.sql`
  6. `20261212100000_notes_knowledge_management.sql`
- **Google Gemini API Key**: Server-side access to `gemini-embedding-2` and configured chat model.

---

## 2. Vercel Build & Runtime Configuration

Configured in [`vercel.json`](../vercel.json) and [`next.config.ts`](../next.config.ts):

- **Framework Preset**: Next.js
- **Package Manager**: `pnpm`
- **Install Command**: `pnpm install --frozen-lockfile`
- **Build Command**: `pnpm build`
- **External Server Packages**: `serverExternalPackages: ["unpdf"]`
- **Serverless Function Timeouts**:
  - `maxDuration = 60` exported on `/api/documents/[id]/process`, `/api/documents/[id]/embed`, `/api/notes/[id]/embed`, and `/api/ai/ask`.
  - `maxDuration = 30` exported on `/api/search`.
- **Security Headers** (`vercel.json`): `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`.

---

## 3. Environment Variables

Configure these in **Vercel Project Settings → Environment Variables** (Production & Preview as needed):

| Variable | Visibility | Required | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client & Server | Yes | Supabase project URL (`https://<ref>.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Client & Server | Yes | Supabase publishable/anon key (never use a service-role key). |
| `GEMINI_API_KEY` | Server-only (`import "server-only"`) | Yes | Never prefix with `NEXT_PUBLIC_`. |
| `GEMINI_CHAT_MODEL` | Server-only (`import "server-only"`) | Optional | Defaults to `gemini-3.8-flash` when omitted. |

---

## 4. Supabase Authentication Redirect URLs

In **Supabase Dashboard → Authentication → URL Configuration**, set:

- **Site URL**: `https://<your-production-domain>`
- **Additional Redirect URLs**:
  - `https://<your-production-domain>/auth/confirm`
  - `https://<your-production-domain>/login`
  - *(Optional for Vercel Previews)* `https://*-<your-vercel-scope>.vercel.app/auth/confirm`

`signUpAction` and `resendConfirmationAction` in [`src/services/auth/actions.ts`](../src/services/auth/actions.ts) resolve `emailRedirectTo` from the validated `origin` / `x-forwarded-host` + `x-forwarded-proto` headers to `<origin>/auth/confirm?next=/dashboard`.

---

## 5. Post-Deployment Verification Checklist

1. Confirm `GET https://<domain>/api/health/supabase` returns HTTP `200` with `status: "ok"`.
2. Confirm unauthenticated `GET /dashboard` redirects to `/login?next=%2Fdashboard` and unauthenticated `/api/notes`, `/api/documents`, `/api/search`, `/api/ai/ask` return `401` with `Cache-Control: no-store`.
3. Sign up or sign in via `/login`, confirm email redirect via `/auth/confirm`, and verify authenticated workflows across PDF upload/extract/embed, `/dashboard/notes` CRUD + autosave + indexing, Library semantic search (`All` / `PDFs only` / `Notes only`), and AI Chat citations.
