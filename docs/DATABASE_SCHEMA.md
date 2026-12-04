# Second Brain — Database Schema

> **Migration Files**:
> - [`supabase/migrations/20261202055825_initial_schema.sql`](../supabase/migrations/20261202055825_initial_schema.sql) (Initial schema — Task 004)
> - [`supabase/migrations/20261202120500_storage_documents_bucket.sql`](../supabase/migrations/20261202120500_storage_documents_bucket.sql) (Private Storage bucket & policies — Task 007)
> - [`supabase/migrations/20261204101500_document_pages.sql`](../supabase/migrations/20261204101500_document_pages.sql) (`document_pages`, `processing_attempt_id`, atomic `replace_document_pages` RPC — Task 008; local migration not yet pushed to remote DB)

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
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` (maintained by `set_documents_updated_at` trigger) |

- **Unique & Check Constraints**:
  - `documents_user_file_path_key`: `UNIQUE (user_id, file_path)`
  - `documents_id_user_id_key`: `UNIQUE (id, user_id)` (enables composite FK ownership checks)
  - `documents_processing_attempt_state_chk`: ensures `processing_attempt_id` is non-null if and only if `status = 'processing'`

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
Stores chunked text segments, citation coordinates, and 768-dimensional embeddings.

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `document_id` | `uuid` | `NOT NULL` |
| `user_id` | `uuid` | `NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` |
| `chunk_index` | `integer` | `NOT NULL CHECK (chunk_index >= 0)` |
| `page_number` | `integer` | `CHECK (page_number IS NULL OR page_number >= 1)` |
| `content` | `text` | `NOT NULL CHECK (char_length(content) > 0)` |
| `token_count` | `integer` | `CHECK (token_count IS NULL OR token_count >= 0)` |
| `embedding` | `extensions.vector(768)` | Nullable until embedding completes |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` |

- **Foreign Keys & Unique Constraints**:
  - `document_chunks_document_user_fkey`: `FOREIGN KEY (document_id, user_id) REFERENCES public.documents(id, user_id) ON DELETE CASCADE`
  - `document_chunks_document_chunk_index_key`: `UNIQUE (document_id, chunk_index)`
  - `document_chunks_id_document_user_key`: `UNIQUE (id, document_id, user_id)`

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
  - `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated` is granted on mutable tables (`documents`, `document_chunks`, `conversations`).
  - `GRANT SELECT, INSERT, DELETE ... TO authenticated` is granted on append-only/replace-only tables (`document_pages`, `messages`, `message_sources`), matching their RLS policy matrix.
- **RLS Enabled on All Six Tables** (`ENABLE ROW LEVEL SECURITY`).
- **No `anon` Policies**: Every policy is restricted `TO authenticated`.
- **Identity Predicate**: `(SELECT auth.uid()) = user_id` (initPlan pattern for statement-level evaluation).
- **Composite Foreign-Key Defense in Depth**: Even if an authenticated user passes their own `user_id` alongside another user's `document_id`, `conversation_id`, `message_id`, or `chunk_id`, PostgreSQL rejects the insert/update at the composite foreign-key level.

| Table | `SELECT` | `INSERT` | `UPDATE` | `DELETE` |
| --- | --- | --- | --- | --- |
| `documents` | `USING` | `WITH CHECK` | `USING` + `WITH CHECK` | `USING` |
| `document_pages` | `USING` | `WITH CHECK` | — *(replace-only via RPC)* | `USING` |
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
