# Second Brain — Database Schema

> **Migration Files**:
> - [`supabase/migrations/20261202055825_initial_schema.sql`](../supabase/migrations/20261202055825_initial_schema.sql) (Initial schema — Task 004)
> - [`supabase/migrations/20261202120500_storage_documents_bucket.sql`](../supabase/migrations/20261202120500_storage_documents_bucket.sql) (Private Storage bucket & policies — Task 007)
> - [`supabase/migrations/20261204101500_document_pages.sql`](../supabase/migrations/20261204101500_document_pages.sql) (`document_pages`, `processing_attempt_id`, atomic `replace_document_pages` RPC — Task 008; local migration)
> - [`supabase/migrations/20261205100000_document_chunks_embedding_state.sql`](../supabase/migrations/20261205100000_document_chunks_embedding_state.sql) (Embedding lifecycle, `document_chunk_staging`, claim/stage/fail/publish RPCs, stale chunk cleanup — Task 009; local migration not yet pushed to remote DB)
> - [`supabase/migrations/20261208123500_semantic_search_rpc.sql`](../supabase/migrations/20261208123500_semantic_search_rpc.sql) (Semantic similarity search RPC `public.match_document_chunks` — Task 010; local migration not yet pushed to remote DB)

---

## Platform & Extensions

- **Engine**: Supabase PostgreSQL (configured for PostgreSQL 17 in `supabase/config.jsonc`)
- **Identity Source**: `auth.users` (Supabase Auth; no custom auth/user metadata used for authorization)
- **Primary Keys**: `uuid` generated via PostgreSQL built-in `gen_random_uuid()` (no `pgcrypto` dependency)
- **Timestamps**: `timestamptz NOT NULL DEFAULT now()`
- **Vector Extension**: `vector` (`pgvector`) installed in the `extensions` schema (`extensions.vector(768)`), with an explicit migration guard verifying `pg_catalog.pg_extension` places `vector` inside `extensions`.
- **Updated-At Maintenance**: Regular `SECURITY INVOKER` trigger function `public.set_updated_at()` with `SET search_path = ''` and `pg_catalog.now()`.

---

## Entity Relationship Overview

```text
auth.users (id)
  ├──< documents (id, user_id)
  │      ├──< document_pages (id, document_id, user_id)
  │      ├──< document_chunk_staging (id, document_id, user_id)
  │      └──< document_chunks (id, document_id, user_id)
  └──< conversations (id, user_id)
         └──< messages (id, conversation_id, user_id)
                └──< message_sources (id, message_id, document_id, chunk_id, user_id)
                       ├──> messages(id, user_id)
                       ├──> documents(id, user_id)
                       └──> document_chunks(id, document_id, user_id)
```

---

## Tables

### 1. `public.documents`
Stores metadata and processing lifecycle state for user-uploaded documents.

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `user_id` | `uuid` | `NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` |
| `title` | `text` | `NOT NULL CHECK (char_length(btrim(title)) > 0)` |
| `file_name` | `text` | `NOT NULL CHECK (char_length(btrim(file_name)) > 0)` |
| `file_path` | `text` | `NOT NULL CHECK (char_length(btrim(file_path)) > 0)` |
| `mime_type` | `text` | `NOT NULL DEFAULT 'application/pdf'` |
| `file_size` | `bigint` | `NOT NULL CHECK (file_size >= 0)` |
| `page_count` | `integer` | `CHECK (page_count IS NULL OR page_count >= 0)` |
| `status` | `text` | `NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'processing', 'ready', 'failed'))` |
| `error_message` | `text` | Nullable |
| `processing_attempt_id` | `uuid` | Nullable fencing token (`CHECK ((status = 'processing' AND processing_attempt_id IS NOT NULL) OR (status <> 'processing' AND processing_attempt_id IS NULL))`) |
| `chunk_count` | `integer` | `CHECK (chunk_count IS NULL OR chunk_count >= 0)` |
| `embedding_status` | `text` | `NOT NULL DEFAULT 'pending' CHECK (embedding_status IN ('pending', 'processing', 'ready', 'failed'))` |
| `embedding_error` | `text` | Nullable |
| `embedding_attempt_id` | `uuid` | Nullable fencing token (`documents_embedding_attempt_state_chk`) |
| `embedding_spec_hash` | `text` | Nullable deterministic chunk/model/spec SHA-256 hash |
| `embedding_total_chunks` | `integer` | `CHECK (embedding_total_chunks IS NULL OR embedding_total_chunks >= 0)` |
| `embedded_at` | `timestamptz` | Nullable timestamp of latest completed embedding publication |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` (maintained by `set_documents_updated_at` trigger) |

- **Unique, Check Constraints & Indexes**:
  - `documents_user_file_path_key`: `UNIQUE (user_id, file_path)`
  - `documents_id_user_id_key`: `UNIQUE (id, user_id)` (enables composite FK ownership checks)
  - `documents_processing_attempt_state_chk`: ensures `processing_attempt_id` is non-null iff `status = 'processing'`
  - `documents_embedding_attempt_state_chk`: ensures `embedding_attempt_id` is non-null iff `embedding_status = 'processing'`
  - `documents_no_concurrent_extract_embed_chk`: prevents `status = 'processing'` and `embedding_status = 'processing'` simultaneously
  - `documents_user_embedding_status_idx`: `(user_id, embedding_status)`

### 1b. `public.document_pages`
Stores extracted per-page plain text and character counts for processed PDFs (`Task 008`).

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `document_id` | `uuid` | `NOT NULL` |
| `user_id` | `uuid` | `NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` |
| `page_number` | `integer` | `NOT NULL CHECK (page_number >= 1)` |
| `content` | `text` | `NOT NULL DEFAULT ''` |
| `char_count` | `integer` | `NOT NULL DEFAULT 0 CHECK (char_count >= 0)` |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` |

- **Foreign Keys, Unique Constraints & Indexes**:
  - `document_pages_document_user_fkey`: `FOREIGN KEY (document_id, user_id) REFERENCES public.documents(id, user_id) ON DELETE CASCADE`
  - `document_pages_document_page_key`: `UNIQUE (document_id, page_number)`
  - `document_pages_user_doc_page_idx`: `(user_id, document_id, page_number ASC)`
- **Atomic RPC**: `public.replace_document_pages(p_document_id uuid, p_attempt_id uuid, p_page_count integer, p_pages jsonb)` (`SECURITY INVOKER`, `SET search_path = ''`) verifies `processing_attempt_id` under `FOR UPDATE`, validates page payload structure/contiguity/UTF-8 limits (`<= 200` pages, `<= 1 MiB/page`, `<= 5 MiB` total), deletes prior pages, inserts new pages, sets `status = 'ready'`, updates `page_count`, and clears `processing_attempt_id` in one transaction.

### 2. `public.document_chunks`
Stores published chunked text segments, page-level citation coordinates, estimated token counts, and `gemini-embedding-2` 768-dimensional embeddings.

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `document_id` | `uuid` | `NOT NULL` |
| `user_id` | `uuid` | `NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` |
| `chunk_index` | `integer` | `NOT NULL CHECK (chunk_index >= 0)` |
| `page_number` | `integer` | `CHECK (page_number IS NULL OR page_number >= 1)` |
| `content` | `text` | `NOT NULL CHECK (char_length(content) > 0)` |
| `token_count` | `integer` | `CHECK (token_count IS NULL OR token_count >= 0)` *(deterministic local `~4 chars/token` estimate; input limits verified via Gemini `countTokens` API)* |
| `embedding` | `extensions.vector(768)` | Nullable in schema; populated atomically on publication (`gemini-embedding-2`, `outputDimensionality: 768`) |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` |

- **Foreign Keys & Unique Constraints**:
  - `document_chunks_document_user_fkey`: `FOREIGN KEY (document_id, user_id) REFERENCES public.documents(id, user_id) ON DELETE CASCADE`
  - `document_chunks_document_chunk_index_key`: `UNIQUE (document_id, chunk_index)`
  - `document_chunks_id_document_user_key`: `UNIQUE (id, document_id, user_id)`

### 2c. Semantic Search RPC (`public.match_document_chunks` — Task 010)
Performs pgvector cosine similarity search exclusively over published rows in `public.document_chunks` (`never` querying `public.document_chunk_staging`).

- **Signature**:
  `public.match_document_chunks(p_query_embedding extensions.vector(768), p_match_threshold double precision DEFAULT 0.45, p_match_count integer DEFAULT 8)`
- **Return Columns (`TABLE`)**:
  `chunk_id uuid`, `document_id uuid`, `document_title text`, `file_name text`, `chunk_index integer`, `page_number integer` *(nullable preserved)*, `content text`, `token_count integer` *(nullable preserved)*, `similarity double precision`.
- **Security & Runtime Hardening**:
  - Declared `STABLE SECURITY INVOKER`, `SET search_path = ''`, and `SET statement_timeout = '5s'`, with all objects, pgvector functions, and `<=>` operator explicitly schema-qualified (`public.*`, `auth.uid()`, `extensions.*`, `OPERATOR(extensions.<=>)`).
  - `REVOKE ALL` from `PUBLIC`, `anon`, and `authenticated`; `GRANT EXECUTE` exclusively to `authenticated`.
  - Enforces RLS on both `public.document_chunks` and `public.documents` alongside explicit `dc.user_id = v_user_id AND d.user_id = v_user_id` ownership predicates and composite join `ON d.id = dc.document_id AND d.user_id = dc.user_id`.
- **Sequential Validation & Query Filters**:
  1. Rejects unauthenticated callers (`auth.uid() IS NULL`) with SQLSTATE `42501`.
  2. Rejects `NULL` embeddings and non-768-dimensional vectors (`extensions.vector_dims(p_query_embedding) <> 768`) with SQLSTATE `22023`.
  3. Rejects zero or near-zero norm vectors via `v_norm := extensions.vector_norm(p_query_embedding); IF v_norm IS NULL OR v_norm <= 1e-6` with SQLSTATE `22023`.
  4. Rejects `NULL`, `'NaN'::double precision`, non-finite, or out-of-bounds `p_match_threshold` outside `[0.0, 1.0]` with SQLSTATE `22023`.
  5. Rejects `NULL` or out-of-bounds `p_match_count` outside `[1, 25]` with SQLSTATE `22023`.
  - Filters `d.status = 'ready'`, `d.embedding_status = 'ready'`, `dc.embedding IS NOT NULL`, and similarity `(1.0 - (dc.embedding OPERATOR(extensions.<=>) p_query_embedding)) >= p_match_threshold`, ordered by `dc.embedding OPERATOR(extensions.<=>) p_query_embedding ASC LIMIT p_match_count` to preserve `document_chunks_embedding_hnsw_idx` index usage.

### 2b. `public.document_chunk_staging`
Resumable, attempt-fenced staging table for incremental embedding batches (`Task 009`). Carries **no** vector/HNSW index; future search queries strictly use `public.document_chunks`.

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `document_id` | `uuid` | `NOT NULL` |
| `user_id` | `uuid` | `NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` |
| `attempt_id` | `uuid` | `NOT NULL` (adopted onto the active claim attempt on resume) |
| `chunk_spec_hash` | `text` | `NOT NULL` |
| `chunk_index` | `integer` | `NOT NULL CHECK (chunk_index >= 0)` |
| `page_number` | `integer` | `NOT NULL CHECK (page_number >= 1)` |
| `content` | `text` | `NOT NULL CHECK (char_length(content) > 0)` |
| `token_count` | `integer` | `NOT NULL CHECK (token_count >= 0)` |
| `embedding` | `extensions.vector(768)` | `NOT NULL` |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` |

- **Constraints & Atomic Embedding RPCs (`SECURITY INVOKER`, `SET search_path = ''`)**:
  - `document_chunk_staging_document_user_fkey`: `FOREIGN KEY (document_id, user_id) REFERENCES public.documents(id, user_id) ON DELETE CASCADE`
  - `document_chunk_staging_doc_spec_idx_key`: `UNIQUE (document_id, chunk_spec_hash, chunk_index)`
  - `public.claim_or_resume_document_embedding(...)`: acquires/reclaims `embedding_status = 'processing'`, rotates `embedding_attempt_id`, invalidates mismatched staging rows, and adopts valid matching staged rows onto the new fencing token.
  - `public.stage_document_chunks_batch(...)`: verifies active fencing token and positive `documents.page_count` under `FOR UPDATE`, performs sequential `CASE`-guarded validation for up to `25` chunks (`page_number` in `1..documents.page_count` and non-zero `768`-dim vectors), inserts idempotently into staging, and refreshes `documents.updated_at`.
  - `public.fail_document_embedding(...)`: validates required IDs, clears `embedding_attempt_id`, and records `embedding_status = 'failed'` while preserving matching staged rows for resume.
  - `public.publish_staged_document_chunks(...)`: verifies complete `0..N-1` staging coverage under active fencing token, replaces `public.document_chunks`, clears staging rows, and updates `documents` (`chunk_count`, `embedding_status = 'ready'`, `embedded_at`).
  - `public.replace_document_pages(...)` also deletes stale rows from `document_chunk_staging` and `document_chunks` and resets embedding state when PDF text is re-extracted.
  - **Known RAG Citation Limitation**: Because `public.message_sources` references `public.document_chunks(id, document_id, user_id)` with `ON DELETE CASCADE`, re-extracting or re-embedding a previously cited document will cascade-delete earlier `message_sources` rows unless preserved/re-mapped when RAG chat is implemented.

### 3. `public.conversations`
Stores AI chat conversation threads owned by a user.

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `user_id` | `uuid` | `NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` |
| `title` | `text` | `NOT NULL DEFAULT 'New Conversation' CHECK (char_length(btrim(title)) > 0)` |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` (maintained by `set_conversations_updated_at` trigger) |

- **Unique Constraints**:
  - `conversations_id_user_id_key`: `UNIQUE (id, user_id)`

### 4. `public.messages`
Stores individual user and assistant turns inside a conversation.

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `conversation_id` | `uuid` | `NOT NULL` |
| `user_id` | `uuid` | `NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` |
| `role` | `text` | `NOT NULL CHECK (role IN ('user', 'assistant'))` |
| `content` | `text` | `NOT NULL CHECK (char_length(content) > 0)` |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` |

- **Foreign Keys & Unique Constraints**:
  - `messages_conversation_user_fkey`: `FOREIGN KEY (conversation_id, user_id) REFERENCES public.conversations(id, user_id) ON DELETE CASCADE`
  - `messages_id_user_id_key`: `UNIQUE (id, user_id)`

### 5. `public.message_sources`
Links assistant responses to the exact document chunks (`page_number`, `chunk_index`) cited in an answer.

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `message_id` | `uuid` | `NOT NULL` |
| `document_id` | `uuid` | `NOT NULL` |
| `chunk_id` | `uuid` | `NOT NULL` |
| `user_id` | `uuid` | `NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` |
| `page_number` | `integer` | `CHECK (page_number IS NULL OR page_number >= 1)` |
| `chunk_index` | `integer` | `NOT NULL CHECK (chunk_index >= 0)` |
| `similarity_score` | `double precision` | `CHECK (similarity_score IS NULL OR (similarity_score >= -1 AND similarity_score <= 1))` |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` |

- **Foreign Keys & Unique Constraints**:
  - `message_sources_message_user_fkey`: `FOREIGN KEY (message_id, user_id) REFERENCES public.messages(id, user_id) ON DELETE CASCADE`
  - `message_sources_document_user_fkey`: `FOREIGN KEY (document_id, user_id) REFERENCES public.documents(id, user_id) ON DELETE CASCADE`
  - `message_sources_chunk_document_user_fkey`: `FOREIGN KEY (chunk_id, document_id, user_id) REFERENCES public.document_chunks(id, document_id, user_id) ON DELETE CASCADE`
  - `message_sources_message_chunk_key`: `UNIQUE (message_id, chunk_id)`

---

## Indexing Strategy

| Index | Table | Columns / Method | Purpose |
| --- | --- | --- | --- |
| `documents_user_created_idx` | `documents` | `(user_id, created_at DESC)` | Library & recent documents timeline |
| `documents_user_status_idx` | `documents` | `(user_id, status)` | Filtering documents by processing state |
| `document_chunks_user_doc_chunk_idx` | `document_chunks` | `(user_id, document_id, chunk_index)` | Ordered chunk reads per user/document |
| `document_chunks_embedding_hnsw_idx` | `document_chunks` | `USING hnsw (embedding extensions.vector_cosine_ops)` | Approximate nearest-neighbor cosine similarity search |
| `conversations_user_updated_idx` | `conversations` | `(user_id, updated_at DESC)` | Recent conversations sidebar ordering |
| `messages_conversation_created_idx` | `messages` | `(conversation_id, created_at ASC)` | Chronological message thread loading |
| `messages_user_created_idx` | `messages` | `(user_id, created_at DESC)` | User-scoped message queries |
| `message_sources_message_id_idx` | `message_sources` | `(message_id)` | Loading citations per message |
| `message_sources_user_document_idx` | `message_sources` | `(user_id, document_id)` | Document-level citation lookups & cascades |

### HNSW Index Rationale (MVP Scale)
For an MVP personal knowledge base (hundreds to tens of thousands of chunks per user), **HNSW** (`vector_cosine_ops`) is chosen over IVFFlat because:
1. It can be created directly on an empty table during the initial migration without requiring pre-existing rows to train cluster centroids.
2. It preserves recall and low-latency query performance as documents are added incrementally without requiring periodic `REINDEX` maintenance.

---

## Row-Level Security (RLS), Table Privileges & Cross-User Isolation

- **Two-Layer Access Control**: PostgreSQL checks object-level table privileges (`GRANT`/`REVOKE`) before evaluating Row-Level Security (`RLS`).
- **Explicit Table Privileges**:
  - `REVOKE ALL` removes Supabase's default `public`-schema table grants from `PUBLIC`, `anon`, and `authenticated` on all five tables, eliminating unintended `anon` access and extra privileges (`TRUNCATE`, `REFERENCES`, `TRIGGER`).
  - `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated` is granted on mutable/adopted tables (`documents`, `document_chunks`, `document_chunk_staging`, `conversations`).
  - `GRANT SELECT, INSERT, DELETE ... TO authenticated` is granted on append-only/replace-only tables (`document_pages`, `messages`, `message_sources`), matching their RLS policy matrix.
- **RLS Enabled on All Seven Tables** (`ENABLE ROW LEVEL SECURITY`).
- **No `anon` Policies**: Every policy is restricted `TO authenticated`.
- **Identity Predicate**: `(SELECT auth.uid()) = user_id` (initPlan pattern for statement-level evaluation).
- **Composite Foreign-Key Defense in Depth**: Even if an authenticated user passes their own `user_id` alongside another user's `document_id`, `conversation_id`, `message_id`, or `chunk_id`, PostgreSQL rejects the insert/update at the composite foreign-key level.

| Table | `SELECT` | `INSERT` | `UPDATE` | `DELETE` |
| --- | --- | --- | --- | --- |
| `documents` | `USING` | `WITH CHECK` | `USING` + `WITH CHECK` | `USING` |
| `document_pages` | `USING` | `WITH CHECK` | — *(replace-only via RPC)* | `USING` |
| `document_chunk_staging` | `USING` | `WITH CHECK` | `USING` + `WITH CHECK` | `USING` |
| `document_chunks` | `USING` | `WITH CHECK` | `USING` + `WITH CHECK` | `USING` |
| `conversations` | `USING` | `WITH CHECK` | `USING` + `WITH CHECK` | `USING` |
| `messages` | `USING` | `WITH CHECK` | — *(append-only)* | `USING` |
| `message_sources` | `USING` | `WITH CHECK` | — *(immutable)* | `USING` |

---

## Supabase Storage (`documents` Bucket)

> **Migration File**: [`supabase/migrations/20261202120500_storage_documents_bucket.sql`](../supabase/migrations/20261202120500_storage_documents_bucket.sql)

- **Bucket ID / Name**: `documents`
- **Visibility**: Private (`public = false`)
- **Size Limit**: 25 MiB (`26214400` bytes)
- **Allowed MIME Types**: `['application/pdf']`
- **Canonical Object Path**: `<user_id>/<document_id>/<safe_filename>.pdf`
- **Storage Object Policies (`storage.objects`, `TO authenticated` only)**:
  - `documents_storage_select_own` (`SELECT`): `bucket_id = 'documents' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text`
  - `documents_storage_insert_own` (`INSERT`): `bucket_id = 'documents' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text AND array_length(storage.foldername(name), 1) = 2 AND lower(storage.extension(name)) = 'pdf'`
  - `documents_storage_delete_own` (`DELETE`): `bucket_id = 'documents' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text`
  - No `UPDATE` policy (prevents overwriting existing PDFs) and no `anon` policies.
