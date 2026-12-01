# Second Brain — Database Schema (Planned)

> **Status**: Draft specification for Phase 3+. No database client, migrations, or Supabase project are connected in Phase 1.

---

## Planned Platform

- **Engine**: PostgreSQL via Supabase
- **Extensions**: `pgcrypto` (UUID generation), `vector` (`pgvector` for semantic similarity search)
- **Access Control**: Row-Level Security (RLS) enabled on all user-owned tables (`auth.uid() = user_id`)

---

## Conceptual Entities

### 1. `profiles`
Stores lightweight user profile metadata linked to Supabase `auth.users`.
- `id` (`uuid`, PK, references `auth.users.id`)
- `display_name` (`text`)
- `created_at` (`timestamptz`)
- `updated_at` (`timestamptz`)

### 2. `notes`
Primary knowledge records created or imported by the user.
- `id` (`uuid`, PK)
- `user_id` (`uuid`, FK -> `profiles.id`, indexed)
- `title` (`text`, not null)
- `content` (`text`, markdown body)
- `source_type` (`text`, e.g., `'note' | 'document' | 'clip'`)
- `created_at` (`timestamptz`)
- `updated_at` (`timestamptz`)

### 3. `tags` & `note_tags`
Many-to-many taxonomy for organizing notes.
- `tags`: `id` (`uuid`, PK), `user_id` (`uuid`), `name` (`text`), unique `(user_id, name)`
- `note_tags`: composite PK `(note_id, tag_id)`

### 4. `document_chunks`
Chunked text segments and vector embeddings used for semantic retrieval (Phase 4).
- `id` (`uuid`, PK)
- `user_id` (`uuid`, indexed)
- `note_id` (`uuid`, FK -> `notes.id`, on delete cascade)
- `chunk_index` (`integer`)
- `content` (`text`)
- `embedding` (`vector`) — exact dimension to match the chosen Gemini embedding model
- `created_at` (`timestamptz`)

---

## Future Indexing & Search Notes
- B-tree indexes on `(user_id, updated_at desc)` for timeline views.
- Full-text search (`tsvector` / GIN index) for lexical lookup.
- Approximate nearest-neighbor index (HNSW) on `document_chunks.embedding` for hybrid retrieval.
