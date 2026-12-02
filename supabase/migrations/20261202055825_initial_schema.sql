-- ============================================================================
-- Second Brain — Initial Database Foundation
-- Tables: documents, document_chunks, conversations, messages, message_sources
-- ============================================================================

-- 1. Extensions Schema & pgvector Verification
CREATE SCHEMA IF NOT EXISTS extensions;

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

DO $$
DECLARE
  v_ext_schema text;
BEGIN
  SELECT n.nspname
  INTO v_ext_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'vector';

  IF v_ext_schema IS DISTINCT FROM 'extensions' THEN
    RAISE EXCEPTION
      'Extension "vector" must be installed in schema "extensions" (found in "%"). Relocate or reinstall it in "extensions" before running this migration.',
      COALESCE(v_ext_schema, 'none');
  END IF;
END;
$$;

-- 2. Timestamp Maintenance Trigger Function (SECURITY INVOKER, locked search_path)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = pg_catalog.now();
  RETURN NEW;
END;
$$;

-- 3. Tables & Composite Constraints

-- 3.1 documents
CREATE TABLE public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) > 0),
  file_name text NOT NULL CHECK (char_length(btrim(file_name)) > 0),
  file_path text NOT NULL CHECK (char_length(btrim(file_path)) > 0),
  mime_type text NOT NULL DEFAULT 'application/pdf',
  file_size bigint NOT NULL CHECK (file_size >= 0),
  page_count integer CHECK (page_count IS NULL OR page_count >= 0),
  status text NOT NULL DEFAULT 'uploading'
    CHECK (status IN ('uploading', 'processing', 'ready', 'failed')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documents_user_file_path_key UNIQUE (user_id, file_path),
  CONSTRAINT documents_id_user_id_key UNIQUE (id, user_id)
);

CREATE TRIGGER set_documents_updated_at
  BEFORE UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3.2 document_chunks
CREATE TABLE public.document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  page_number integer CHECK (page_number IS NULL OR page_number >= 1),
  content text NOT NULL CHECK (char_length(content) > 0),
  token_count integer CHECK (token_count IS NULL OR token_count >= 0),
  embedding extensions.vector(768),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_chunks_document_user_fkey
    FOREIGN KEY (document_id, user_id)
    REFERENCES public.documents(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT document_chunks_document_chunk_index_key
    UNIQUE (document_id, chunk_index),
  CONSTRAINT document_chunks_id_document_user_key
    UNIQUE (id, document_id, user_id)
);

-- 3.3 conversations
CREATE TABLE public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New Conversation'
    CHECK (char_length(btrim(title)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversations_id_user_id_key UNIQUE (id, user_id)
);

CREATE TRIGGER set_conversations_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3.4 messages
CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (char_length(content) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT messages_conversation_user_fkey
    FOREIGN KEY (conversation_id, user_id)
    REFERENCES public.conversations(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT messages_id_user_id_key UNIQUE (id, user_id)
);

-- 3.5 message_sources
CREATE TABLE public.message_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL,
  document_id uuid NOT NULL,
  chunk_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  page_number integer CHECK (page_number IS NULL OR page_number >= 1),
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  similarity_score double precision
    CHECK (similarity_score IS NULL OR (similarity_score >= -1 AND similarity_score <= 1)),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT message_sources_message_user_fkey
    FOREIGN KEY (message_id, user_id)
    REFERENCES public.messages(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT message_sources_document_user_fkey
    FOREIGN KEY (document_id, user_id)
    REFERENCES public.documents(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT message_sources_chunk_document_user_fkey
    FOREIGN KEY (chunk_id, document_id, user_id)
    REFERENCES public.document_chunks(id, document_id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT message_sources_message_chunk_key UNIQUE (message_id, chunk_id)
);

-- 4. Indexes
CREATE INDEX documents_user_created_idx
  ON public.documents (user_id, created_at DESC);

CREATE INDEX documents_user_status_idx
  ON public.documents (user_id, status);

CREATE INDEX document_chunks_user_doc_chunk_idx
  ON public.document_chunks (user_id, document_id, chunk_index);

CREATE INDEX document_chunks_embedding_hnsw_idx
  ON public.document_chunks
  USING hnsw (embedding extensions.vector_cosine_ops);

CREATE INDEX conversations_user_updated_idx
  ON public.conversations (user_id, updated_at DESC);

CREATE INDEX messages_conversation_created_idx
  ON public.messages (conversation_id, created_at ASC);

CREATE INDEX messages_user_created_idx
  ON public.messages (user_id, created_at DESC);

CREATE INDEX message_sources_message_id_idx
  ON public.message_sources (message_id);

CREATE INDEX message_sources_user_document_idx
  ON public.message_sources (user_id, document_id);

-- 5. Row-Level Security (RLS)
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_sources ENABLE ROW LEVEL SECURITY;

-- 5.1 documents policies
CREATE POLICY documents_select_own
  ON public.documents
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY documents_insert_own
  ON public.documents
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY documents_update_own
  ON public.documents
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY documents_delete_own
  ON public.documents
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 5.2 document_chunks policies
CREATE POLICY document_chunks_select_own
  ON public.document_chunks
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY document_chunks_insert_own
  ON public.document_chunks
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY document_chunks_update_own
  ON public.document_chunks
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY document_chunks_delete_own
  ON public.document_chunks
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 5.3 conversations policies
CREATE POLICY conversations_select_own
  ON public.conversations
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY conversations_insert_own
  ON public.conversations
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY conversations_update_own
  ON public.conversations
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY conversations_delete_own
  ON public.conversations
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 5.4 messages policies (append-only log; DELETE allowed for user cleanup)
CREATE POLICY messages_select_own
  ON public.messages
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY messages_insert_own
  ON public.messages
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY messages_delete_own
  ON public.messages
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 5.5 message_sources policies (immutable citations; DELETE allowed for cleanup)
CREATE POLICY message_sources_select_own
  ON public.message_sources
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY message_sources_insert_own
  ON public.message_sources
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY message_sources_delete_own
  ON public.message_sources
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 6. Explicit Table Privileges (least privilege complementing RLS)
REVOKE ALL ON TABLE
  public.documents,
  public.document_chunks,
  public.conversations,
  public.messages,
  public.message_sources
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.documents,
  public.document_chunks,
  public.conversations
TO authenticated;

GRANT SELECT, INSERT, DELETE ON TABLE
  public.messages,
  public.message_sources
TO authenticated;
