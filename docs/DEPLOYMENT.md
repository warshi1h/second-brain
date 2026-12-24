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
- **Security Headers** (`vercel.json`): `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.

---

## 3. Environment Variables

Configure these in **Vercel Project Settings → Environment Variables** (Production & Preview as needed):

| Variable | Visibility | Required | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client & Server | Yes | Supabase project URL (`https://<ref>.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Client & Server | Yes | Supabase publishable/anon key (never use a service-role key). |
| `GEMINI_API_KEY` | Server-only (`import "server-only"`) | Yes | Never prefix with `NEXT_PUBLIC_`. |
| `GEMINI_CHAT_MODEL` | Server-only (`import "server-only"`) | Optional | Defaults to `gemini-3.8-flash` when omitted. |
| `PDF_MAX_PAGES` | Server-only (`import "server-only"`) | Optional | Integer cap `<= 200` (defaults to `200`). |
| `PDF_MAX_EXTRACTED_TEXT_BYTES` | Server-only (`import "server-only"`) | Optional | UTF-8 byte cap `<= 5242880` (defaults to `5242880`). |

---

## 4. Supabase Authentication Redirect URLs & Recovery Email Template

In **Supabase Dashboard → Authentication → URL Configuration**, set:

- **Site URL**:
  - Local development: `http://localhost:3000`
  - Production: `https://<your-production-domain>`
- **Additional Redirect URLs**:
  - `http://localhost:3000/auth/confirm`
  - `http://localhost:3000/reset-password`
  - `https://<your-production-domain>/auth/confirm`
  - `https://<your-production-domain>/reset-password`
  - `https://<your-production-domain>/login`
  - *(Optional for Vercel Previews)* `https://*-<your-vercel-scope>.vercel.app/auth/confirm` and `https://*-<your-vercel-scope>.vercel.app/reset-password`

`signUpAction` and `resendConfirmationAction` resolve `emailRedirectTo` to `<origin>/auth/confirm?next=/dashboard`, and `requestPasswordRecoveryAction` in [`src/services/auth/actions.ts`](../src/services/auth/actions.ts) resolves `redirectTo` from the validated `origin` / `x-forwarded-host` + `x-forwarded-proto` headers to `<origin>/reset-password`.

### Password Recovery Email Template
- **Recommended (`token_hash` / server-verified flow, works across browsers & devices)**:
  In **Supabase Dashboard → Authentication → Emails → Reset Password**, set the reset link to:
  ```html
  <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password">Reset Password</a>
  ```
- **Default implicit fragment fallback (`{{ .ConfirmationURL }}`)**:
  If Supabase redirects to `<origin>/#access_token=...&type=recovery` (Site URL) or `<origin>/reset-password#access_token=...&type=recovery`, the app forwards `/` recovery hashes to `/reset-password`, establishes the single-use recovery session client-side via `setSession()`, blocks `/dashboard` access until password update completes, and signs out cleanly after `auth.updateUser()`.

---

## 5. Pre-Deployment Checklist

- [ ] `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm test`, and `pnpm build` succeed cleanly against current `main`.
- [ ] All 6 migrations in `supabase/migrations/` are confirmed applied via `pnpm exec supabase migration list --remote`.
- [ ] Required Vercel Environment Variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `GEMINI_API_KEY`) are configured in Production (and Preview if enabled), with zero `SUPABASE_SERVICE_ROLE_KEY` or `NEXT_PUBLIC_GEMINI_*` usage.
- [ ] Supabase Auth **Site URL** and **Additional Redirect URLs** (`/auth/confirm`, `/login`) match the exact Vercel production domain.
- [ ] Storage bucket `documents` remains private (`public = false`, 25 MiB limit, `application/pdf` only) with user-folder RLS intact.

---

## 6. Post-Deployment Verification Checklist

1. Confirm `GET https://<domain>/api/health/supabase` returns HTTP `200` with `status: "ok"`.
2. Confirm unauthenticated `GET /dashboard` redirects to `/login?next=%2Fdashboard` and unauthenticated `/api/notes`, `/api/documents`, `/api/search`, `/api/ai/ask` return `401` with `Cache-Control: no-store`.
3. Sign up or sign in via `/login`, confirm email redirect via `/auth/confirm`, and verify authenticated workflows across PDF upload/extract/embed, `/dashboard/notes` CRUD + autosave + indexing, Library semantic search (`All` / `PDFs only` / `Notes only`), and AI Chat citations.
4. **Cross-User Isolation Verification Procedure** (with two confirmed accounts **User A** and **User B**):
   - Configure `E2E_TEST_EMAIL`, `E2E_TEST_PASSWORD` (User A) and `E2E_TEST_USER2_EMAIL`, `E2E_TEST_USER2_PASSWORD` (User B) in `.env.local` or shell env and run `pnpm test:e2e`.
   - Automated coverage in `e2e/two-user-rls.spec.ts` creates disposable User A PDF (`docA`), note (`noteA`), and conversation (`convA`), then signs in as User B in an isolated browser context and verifies `404` responses, zero search matches, and zero direct Supabase DB/Storage access before User A cleans up.
