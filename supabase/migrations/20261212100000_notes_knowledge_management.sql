-- ============================================================================
-- Task012 Stage 2: Notes & Knowledge Management Schema and RPCs
-- Tables:
--   - public.documents (extended with source_type, note_id, lifecycle check)
--   - public.notes (1:1 with public.documents where source_type = 'note')
-- Functions:
--   - public.compute_note_content_hash
--   - public.create_note
--   - public.update_note
--   - public.delete_note
--   - public.claim_note_embedding
--   - public.fail_note_embedding
--   - public.publish_note_chunks
--   - public.match_document_chunks (extended for source_type & note_id filtering)
-- ============================================================================

-- 1. Extend public.documents with source_type, note_id, and note lifecycle invariants
ALTER TABLE public.documents
  ADD COLUMN source_type text NOT NULL DEFAULT 'pdf'
    CHECK (source_type IN ('pdf', 'note')),
  ADD COLUMN note_id uuid;

ALTER TABLE public.documents
  ADD CONSTRAINT documents_note_id_key UNIQUE (note_id);

ALTER TABLE public.documents
  ADD CONSTRAINT documents_note_lifecycle_chk CHECK (
    (source_type = 'pdf' AND note_id IS NULL)
    OR (
      source_type = 'note'
      AND note_id IS NOT NULL
      AND status = 'ready'
      AND processing_attempt_id IS NULL
      AND page_count IS NULL
      AND mime_type = 'text/markdown'
    )
  );

CREATE INDEX documents_user_source_type_created_idx
  ON public.documents (user_id, source_type, created_at DESC);

-- 2. Deterministic content hash helper (SHA-256 of canonical JSON [title, content])
CREATE OR REPLACE FUNCTION public.compute_note_content_hash(
  p_title text,
  p_content text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_array(
          COALESCE(p_title, ''),
          COALESCE(p_content, '')
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.compute_note_content_hash(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_note_content_hash(text, text)
  TO authenticated;

-- 3. Create public.notes table and bidirectional non-recursive FKs
CREATE TABLE public.notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  title text NOT NULL DEFAULT 'Untitled Note'
    CHECK (pg_catalog.char_length(pg_catalog.btrim(title)) BETWEEN 1 AND 200),
  content text NOT NULL DEFAULT ''
    CHECK (pg_catalog.octet_length(content) <= 200000),
  tags text[] NOT NULL DEFAULT ARRAY[]::text[]
    CHECK (
      (tags = ARRAY[]::text[] OR pg_catalog.array_ndims(tags) = 1)
      AND COALESCE(pg_catalog.array_length(tags, 1), 0) <= 20
    ),
  is_pinned boolean NOT NULL DEFAULT false,
  content_version integer NOT NULL DEFAULT 1
    CHECK (content_version >= 1),
  content_hash text NOT NULL
    CHECK (pg_catalog.char_length(pg_catalog.btrim(content_hash)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Deferred NO ACTION allows create_note to insert notes before documents, allows
  -- cascading auth.users deletion in either order, blocks direct deletion of a
  -- note's backing document row, and triggers no recursion on note deletion.
  CONSTRAINT notes_document_user_fkey
    FOREIGN KEY (document_id, user_id)
    REFERENCES public.documents(id, user_id)
    ON DELETE NO ACTION
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT notes_document_id_key UNIQUE (document_id),
  CONSTRAINT notes_id_user_id_key UNIQUE (id, user_id)
);

-- Declarative ownership cascade: deleting a note (directly or via delete_note)
-- cascades cleanly to its backing document row, chunks, and staging rows.
ALTER TABLE public.documents
  ADD CONSTRAINT documents_note_user_fkey
  FOREIGN KEY (note_id, user_id)
  REFERENCES public.notes(id, user_id)
  ON DELETE CASCADE;

CREATE TRIGGER set_notes_updated_at
  BEFORE UPDATE ON public.notes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX notes_user_pinned_updated_idx
  ON public.notes (user_id, is_pinned DESC, updated_at DESC);

CREATE INDEX notes_tags_gin_idx
  ON public.notes USING gin (tags);

-- 4. Row-Level Security & Least-Privilege Grants on public.notes
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY notes_select_own
  ON public.notes
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY notes_insert_own
  ON public.notes
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY notes_update_own
  ON public.notes
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY notes_delete_own
  ON public.notes
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON TABLE public.notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notes TO authenticated;

-- 5. Create Note RPC (atomically inserts note + backing document)
CREATE OR REPLACE FUNCTION public.create_note(
  p_title text DEFAULT 'Untitled Note',
  p_content text DEFAULT '',
  p_tags text[] DEFAULT ARRAY[]::text[],
  p_is_pinned boolean DEFAULT false
)
RETURNS TABLE (
  id uuid,
  user_id uuid,
  document_id uuid,
  title text,
  content text,
  tags text[],
  is_pinned boolean,
  content_version integer,
  content_hash text,
  embedding_status text,
  embedding_error text,
  chunk_count integer,
  embedded_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  c_max_title_len constant integer := 200;
  c_max_content_bytes constant integer := 200000;
  c_max_tags constant integer := 20;
  c_max_tag_len constant integer := 32;
  v_title text;
  v_content text;
  v_tags text[];
  v_oversized_tag_count integer;
  v_is_pinned boolean;
  v_note_id uuid := pg_catalog.gen_random_uuid();
  v_document_id uuid := pg_catalog.gen_random_uuid();
  v_content_hash text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  v_title := CASE
    WHEN p_title IS NULL THEN 'Untitled Note'
    ELSE pg_catalog.btrim(p_title)
  END;

  IF pg_catalog.char_length(v_title) = 0 OR pg_catalog.char_length(v_title) > c_max_title_len THEN
    RAISE EXCEPTION 'Note title must be between 1 and % characters.', c_max_title_len
      USING ERRCODE = '22023';
  END IF;

  v_content := COALESCE(p_content, '');
  IF pg_catalog.octet_length(v_content) > c_max_content_bytes THEN
    RAISE EXCEPTION 'Note content cannot exceed % bytes.', c_max_content_bytes
      USING ERRCODE = '22023';
  END IF;

  IF p_tags IS NOT NULL
     AND pg_catalog.array_ndims(p_tags) IS NOT NULL
     AND pg_catalog.array_ndims(p_tags) <> 1 THEN
    RAISE EXCEPTION 'Note tags must be a one-dimensional array.' USING ERRCODE = '22023';
  END IF;

  SELECT
    COALESCE(
      ARRAY(
        SELECT dedup.tag
        FROM (
          SELECT DISTINCT ON (normalized.tag)
            normalized.tag,
            normalized.ord
          FROM (
            SELECT
              pg_catalog.lower(pg_catalog.btrim(raw_tag)) AS tag,
              ord
            FROM pg_catalog.unnest(COALESCE(p_tags, ARRAY[]::text[])) WITH ORDINALITY AS u(raw_tag, ord)
            WHERE raw_tag IS NOT NULL
              AND pg_catalog.char_length(pg_catalog.btrim(raw_tag)) > 0
          ) AS normalized
          ORDER BY normalized.tag, normalized.ord
        ) AS dedup
        ORDER BY dedup.ord
      ),
      ARRAY[]::text[]
    )
  INTO v_tags;

  SELECT COUNT(*)
  INTO v_oversized_tag_count
  FROM pg_catalog.unnest(v_tags) AS t
  WHERE pg_catalog.char_length(t) > c_max_tag_len;

  IF v_oversized_tag_count > 0 THEN
    RAISE EXCEPTION 'Each note tag cannot exceed % characters.', c_max_tag_len
      USING ERRCODE = '22023';
  END IF;

  IF COALESCE(pg_catalog.array_length(v_tags, 1), 0) > c_max_tags THEN
    RAISE EXCEPTION 'A note cannot have more than % tags.', c_max_tags
      USING ERRCODE = '22023';
  END IF;

  v_is_pinned := COALESCE(p_is_pinned, false);
  v_content_hash := public.compute_note_content_hash(v_title, v_content);

  -- Insert public.notes before public.documents so non-deferrable
  -- documents_note_user_fkey validates immediately; notes_document_user_fkey
  -- is DEFERRABLE INITIALLY DEFERRED and validates on transaction commit.
  INSERT INTO public.notes (
    id,
    user_id,
    document_id,
    title,
    content,
    tags,
    is_pinned,
    content_version,
    content_hash
  ) VALUES (
    v_note_id,
    v_user_id,
    v_document_id,
    v_title,
    v_content,
    v_tags,
    v_is_pinned,
    1,
    v_content_hash
  );

  INSERT INTO public.documents (
    id,
    user_id,
    source_type,
    note_id,
    title,
    file_name,
    file_path,
    mime_type,
    file_size,
    page_count,
    status,
    embedding_status
  ) VALUES (
    v_document_id,
    v_user_id,
    'note',
    v_note_id,
    v_title,
    'note.md',
    'notes/' || v_note_id::text || '.md',
    'text/markdown',
    pg_catalog.octet_length(v_content),
    NULL,
    'ready',
    'pending'
  );

  RETURN QUERY
  SELECT
    n.id,
    n.user_id,
    n.document_id,
    n.title,
    n.content,
    n.tags,
    n.is_pinned,
    n.content_version,
    n.content_hash,
    d.embedding_status,
    d.embedding_error,
    d.chunk_count,
    d.embedded_at,
    n.created_at,
    n.updated_at
  FROM public.notes AS n
  INNER JOIN public.documents AS d
    ON d.id = n.document_id
   AND d.user_id = n.user_id
  WHERE n.id = v_note_id
    AND n.user_id = v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_note(text, text, text[], boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_note(text, text, text[], boolean)
  TO authenticated;

-- 6. Update Note RPC (preserves indexing state on metadata-only edits)
CREATE OR REPLACE FUNCTION public.update_note(
  p_note_id uuid,
  p_title text DEFAULT NULL,
  p_content text DEFAULT NULL,
  p_tags text[] DEFAULT NULL,
  p_is_pinned boolean DEFAULT NULL,
  p_expected_content_version integer DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  user_id uuid,
  document_id uuid,
  title text,
  content text,
  tags text[],
  is_pinned boolean,
  content_version integer,
  content_hash text,
  embedding_status text,
  embedding_error text,
  chunk_count integer,
  embedded_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  c_max_title_len constant integer := 200;
  c_max_content_bytes constant integer := 200000;
  c_max_tags constant integer := 20;
  c_max_tag_len constant integer := 32;
  v_row record;
  v_next_title text;
  v_next_content text;
  v_next_tags text[];
  v_oversized_tag_count integer;
  v_next_is_pinned boolean;
  v_next_hash text;
  v_next_version integer;
  v_content_changed boolean;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_note_id IS NULL THEN
    RAISE EXCEPTION 'Note ID is required.' USING ERRCODE = '22023';
  END IF;

  SELECT
    n.id AS note_id,
    n.user_id,
    n.document_id,
    n.title,
    n.content,
    n.tags,
    n.is_pinned,
    n.content_version,
    n.content_hash
  INTO v_row
  FROM public.notes AS n
  INNER JOIN public.documents AS d
    ON d.id = n.document_id
   AND d.user_id = n.user_id
  WHERE n.id = p_note_id
    AND n.user_id = v_user_id
    AND d.source_type = 'note'
    AND d.note_id = n.id
  FOR UPDATE OF n, d;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Note not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_expected_content_version IS NOT NULL
     AND v_row.content_version IS DISTINCT FROM p_expected_content_version THEN
    RAISE EXCEPTION 'Note has been modified concurrently.' USING ERRCODE = '40001';
  END IF;

  IF p_title IS NOT NULL THEN
    v_next_title := pg_catalog.btrim(p_title);
    IF pg_catalog.char_length(v_next_title) = 0 OR pg_catalog.char_length(v_next_title) > c_max_title_len THEN
      RAISE EXCEPTION 'Note title must be between 1 and % characters.', c_max_title_len
        USING ERRCODE = '22023';
    END IF;
  ELSE
    v_next_title := v_row.title;
  END IF;

  IF p_content IS NOT NULL THEN
    v_next_content := p_content;
    IF pg_catalog.octet_length(v_next_content) > c_max_content_bytes THEN
      RAISE EXCEPTION 'Note content cannot exceed % bytes.', c_max_content_bytes
        USING ERRCODE = '22023';
    END IF;
  ELSE
    v_next_content := v_row.content;
  END IF;

  IF p_tags IS NOT NULL THEN
    IF pg_catalog.array_ndims(p_tags) IS NOT NULL
       AND pg_catalog.array_ndims(p_tags) <> 1 THEN
      RAISE EXCEPTION 'Note tags must be a one-dimensional array.' USING ERRCODE = '22023';
    END IF;

    SELECT
      COALESCE(
        ARRAY(
          SELECT dedup.tag
          FROM (
            SELECT DISTINCT ON (normalized.tag)
              normalized.tag,
              normalized.ord
            FROM (
              SELECT
                pg_catalog.lower(pg_catalog.btrim(raw_tag)) AS tag,
                ord
              FROM pg_catalog.unnest(p_tags) WITH ORDINALITY AS u(raw_tag, ord)
              WHERE raw_tag IS NOT NULL
                AND pg_catalog.char_length(pg_catalog.btrim(raw_tag)) > 0
            ) AS normalized
            ORDER BY normalized.tag, normalized.ord
          ) AS dedup
          ORDER BY dedup.ord
        ),
        ARRAY[]::text[]
      )
    INTO v_next_tags;

    SELECT COUNT(*)
    INTO v_oversized_tag_count
    FROM pg_catalog.unnest(v_next_tags) AS t
    WHERE pg_catalog.char_length(t) > c_max_tag_len;

    IF v_oversized_tag_count > 0 THEN
      RAISE EXCEPTION 'Each note tag cannot exceed % characters.', c_max_tag_len
        USING ERRCODE = '22023';
    END IF;

    IF COALESCE(pg_catalog.array_length(v_next_tags, 1), 0) > c_max_tags THEN
      RAISE EXCEPTION 'A note cannot have more than % tags.', c_max_tags
        USING ERRCODE = '22023';
    END IF;
  ELSE
    v_next_tags := v_row.tags;
  END IF;

  v_next_is_pinned := COALESCE(p_is_pinned, v_row.is_pinned);
  v_next_hash := public.compute_note_content_hash(v_next_title, v_next_content);
  v_content_changed := (
    v_next_title IS DISTINCT FROM v_row.title
    OR v_next_content IS DISTINCT FROM v_row.content
  );

  IF v_content_changed THEN
    v_next_version := v_row.content_version + 1;

    DELETE FROM public.document_chunk_staging AS s
    WHERE s.document_id = v_row.document_id
      AND s.user_id = v_user_id;

    -- Invalidates stale chunks whenever title or content changes, including
    -- clearing chunks if the user edits a previously indexed note back to empty.
    DELETE FROM public.document_chunks AS dc
    WHERE dc.document_id = v_row.document_id
      AND dc.user_id = v_user_id;

    UPDATE public.documents AS d
    SET
      title = v_next_title,
      file_size = pg_catalog.octet_length(v_next_content),
      chunk_count = NULL,
      embedding_status = 'pending',
      embedding_error = NULL,
      embedding_attempt_id = NULL,
      embedding_spec_hash = NULL,
      embedding_total_chunks = NULL,
      embedded_at = NULL
    WHERE d.id = v_row.document_id
      AND d.user_id = v_user_id
      AND d.source_type = 'note'
      AND d.note_id = p_note_id;
  ELSE
    v_next_version := v_row.content_version;
  END IF;

  UPDATE public.notes AS n
  SET
    title = v_next_title,
    content = v_next_content,
    tags = v_next_tags,
    is_pinned = v_next_is_pinned,
    content_version = v_next_version,
    content_hash = v_next_hash
  WHERE n.id = p_note_id
    AND n.user_id = v_user_id;

  RETURN QUERY
  SELECT
    n.id,
    n.user_id,
    n.document_id,
    n.title,
    n.content,
    n.tags,
    n.is_pinned,
    n.content_version,
    n.content_hash,
    d.embedding_status,
    d.embedding_error,
    d.chunk_count,
    d.embedded_at,
    n.created_at,
    n.updated_at
  FROM public.notes AS n
  INNER JOIN public.documents AS d
    ON d.id = n.document_id
   AND d.user_id = n.user_id
  WHERE n.id = p_note_id
    AND n.user_id = v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_note(uuid, text, text, text[], boolean, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_note(uuid, text, text, text[], boolean, integer)
  TO authenticated;

-- 7. Delete Note RPC (locks note + backing document, deletes note; FK cascades document, chunks, staging)
CREATE OR REPLACE FUNCTION public.delete_note(
  p_note_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_locked_note_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_note_id IS NULL THEN
    RAISE EXCEPTION 'Note ID is required.' USING ERRCODE = '22023';
  END IF;

  SELECT n.id
  INTO v_locked_note_id
  FROM public.notes AS n
  INNER JOIN public.documents AS d
    ON d.id = n.document_id
   AND d.user_id = n.user_id
  WHERE n.id = p_note_id
    AND n.user_id = v_user_id
    AND d.source_type = 'note'
    AND d.note_id = n.id
  FOR UPDATE OF n, d;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Note not found.' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.notes AS n
  WHERE n.id = v_locked_note_id
    AND n.user_id = v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_note(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_note(uuid)
  TO authenticated;

-- 8. Claim Note Embedding RPC (fenced by attempt_id + content_version + content_hash)
CREATE OR REPLACE FUNCTION public.claim_note_embedding(
  p_note_id uuid,
  p_chunk_spec_hash text,
  p_expected_chunk_count integer,
  p_expected_content_version integer,
  p_expected_content_hash text,
  p_force boolean DEFAULT false
)
RETURNS TABLE (
  attempt_id uuid,
  already_ready boolean,
  document_id uuid,
  content_version integer,
  content_hash text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  c_max_chunks constant integer := 500;
  c_stale_after constant interval := interval '3 minutes';
  v_row record;
  v_new_attempt_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_note_id IS NULL
     OR p_chunk_spec_hash IS NULL
     OR pg_catalog.char_length(pg_catalog.btrim(p_chunk_spec_hash)) = 0
     OR p_expected_content_version IS NULL
     OR p_expected_content_version < 1
     OR p_expected_content_hash IS NULL
     OR pg_catalog.char_length(pg_catalog.btrim(p_expected_content_hash)) = 0 THEN
    RAISE EXCEPTION 'Valid note claim parameters are required.' USING ERRCODE = '22023';
  END IF;

  IF p_expected_chunk_count IS NULL
     OR p_expected_chunk_count < 1
     OR p_expected_chunk_count > c_max_chunks THEN
    RAISE EXCEPTION 'Expected chunk count must be between 1 and %.', c_max_chunks
      USING ERRCODE = '22023';
  END IF;

  SELECT
    n.id AS note_id,
    n.document_id,
    n.content,
    n.content_version,
    n.content_hash,
    d.status,
    d.processing_attempt_id,
    d.embedding_status,
    d.embedding_spec_hash,
    d.updated_at
  INTO v_row
  FROM public.notes AS n
  INNER JOIN public.documents AS d
    ON d.id = n.document_id
   AND d.user_id = n.user_id
  WHERE n.id = p_note_id
    AND n.user_id = v_user_id
    AND d.source_type = 'note'
    AND d.note_id = n.id
  FOR UPDATE OF n, d;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Note not found.' USING ERRCODE = 'P0002';
  END IF;

  IF pg_catalog.char_length(pg_catalog.btrim(v_row.content)) = 0 THEN
    RAISE EXCEPTION 'Cannot embed an empty note.' USING ERRCODE = '22023';
  END IF;

  IF v_row.content_version IS DISTINCT FROM p_expected_content_version
     OR v_row.content_hash IS DISTINCT FROM p_expected_content_hash THEN
    RAISE EXCEPTION 'Note content changed before embedding could be claimed.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_row.status <> 'ready' OR v_row.processing_attempt_id IS NOT NULL THEN
    RAISE EXCEPTION 'Backing document is not ready for embedding.' USING ERRCODE = '55P03';
  END IF;

  IF v_row.embedding_status = 'ready'
     AND v_row.embedding_spec_hash = p_chunk_spec_hash
     AND NOT COALESCE(p_force, false) THEN
    RETURN QUERY
    SELECT
      NULL::uuid,
      true,
      v_row.document_id,
      v_row.content_version,
      v_row.content_hash;
    RETURN;
  END IF;

  IF v_row.embedding_status = 'processing'
     AND v_row.updated_at > pg_catalog.now() - c_stale_after THEN
    RAISE EXCEPTION 'Note embedding is already in progress.' USING ERRCODE = '55P03';
  END IF;

  v_new_attempt_id := pg_catalog.gen_random_uuid();

  DELETE FROM public.document_chunk_staging AS s
  WHERE s.document_id = v_row.document_id
    AND s.user_id = v_user_id;

  -- Explicitly updates updated_at (and fires set_documents_updated_at) so stale
  -- processing locks expire cleanly 3 minutes after the claim timestamp.
  UPDATE public.documents AS d
  SET
    embedding_status = 'processing',
    embedding_error = NULL,
    embedding_attempt_id = v_new_attempt_id,
    embedding_spec_hash = p_chunk_spec_hash,
    embedding_total_chunks = p_expected_chunk_count,
    embedded_at = NULL,
    updated_at = pg_catalog.now()
  WHERE d.id = v_row.document_id
    AND d.user_id = v_user_id
    AND d.source_type = 'note'
    AND d.note_id = p_note_id;

  RETURN QUERY
  SELECT
    v_new_attempt_id,
    false,
    v_row.document_id,
    v_row.content_version,
    v_row.content_hash;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_note_embedding(uuid, text, integer, integer, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_note_embedding(uuid, text, integer, integer, text, boolean)
  TO authenticated;

-- 9. Fail Note Embedding RPC (attempt-fenced)
CREATE OR REPLACE FUNCTION public.fail_note_embedding(
  p_note_id uuid,
  p_attempt_id uuid,
  p_error_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_document_id uuid;
  v_safe_error text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_note_id IS NULL OR p_attempt_id IS NULL THEN
    RAISE EXCEPTION 'Note ID and embedding attempt ID are required.' USING ERRCODE = '22023';
  END IF;

  SELECT n.document_id
  INTO v_document_id
  FROM public.notes AS n
  INNER JOIN public.documents AS d
    ON d.id = n.document_id
   AND d.user_id = n.user_id
  WHERE n.id = p_note_id
    AND n.user_id = v_user_id
    AND d.source_type = 'note'
    AND d.note_id = n.id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_safe_error := pg_catalog.left(
    COALESCE(NULLIF(pg_catalog.btrim(p_error_message), ''), 'Note embedding generation failed.'),
    500
  );

  UPDATE public.documents AS d
  SET
    embedding_status = 'failed',
    embedding_error = v_safe_error,
    embedding_attempt_id = NULL
  WHERE d.id = v_document_id
    AND d.user_id = v_user_id
    AND d.source_type = 'note'
    AND d.note_id = p_note_id
    AND d.embedding_status = 'processing'
    AND d.embedding_attempt_id = p_attempt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fail_note_embedding(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_note_embedding(uuid, uuid, text)
  TO authenticated;

-- 10. Publish Note Chunks RPC (atomic validation + chunk replacement)
CREATE OR REPLACE FUNCTION public.publish_note_chunks(
  p_note_id uuid,
  p_attempt_id uuid,
  p_chunk_spec_hash text,
  p_expected_content_version integer,
  p_expected_content_hash text,
  p_chunks jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  c_max_chunks constant integer := 500;
  c_max_tokens constant integer := 100000;
  v_row record;
  v_chunk_count integer;
  v_malformed_count integer;
  v_distinct_indices integer;
  v_min_index integer;
  v_max_index integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_note_id IS NULL
     OR p_attempt_id IS NULL
     OR p_chunk_spec_hash IS NULL
     OR pg_catalog.char_length(pg_catalog.btrim(p_chunk_spec_hash)) = 0
     OR p_expected_content_version IS NULL
     OR p_expected_content_version < 1
     OR p_expected_content_hash IS NULL
     OR pg_catalog.char_length(pg_catalog.btrim(p_expected_content_hash)) = 0
     OR p_chunks IS NULL
     OR pg_catalog.jsonb_typeof(p_chunks) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Valid note publication parameters are required.' USING ERRCODE = '22023';
  END IF;

  v_chunk_count := pg_catalog.jsonb_array_length(p_chunks);
  IF v_chunk_count < 1 OR v_chunk_count > c_max_chunks THEN
    RAISE EXCEPTION 'Chunk count must be between 1 and %.', c_max_chunks
      USING ERRCODE = '22023';
  END IF;

  SELECT
    n.document_id,
    n.content,
    n.content_version,
    n.content_hash,
    d.status,
    d.processing_attempt_id,
    d.embedding_status,
    d.embedding_attempt_id,
    d.embedding_spec_hash,
    d.embedding_total_chunks
  INTO v_row
  FROM public.notes AS n
  INNER JOIN public.documents AS d
    ON d.id = n.document_id
   AND d.user_id = n.user_id
  WHERE n.id = p_note_id
    AND n.user_id = v_user_id
    AND d.source_type = 'note'
    AND d.note_id = n.id
  FOR UPDATE OF n, d;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Note not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.status <> 'ready'
     OR v_row.processing_attempt_id IS NOT NULL
     OR v_row.embedding_status <> 'processing'
     OR v_row.embedding_attempt_id IS DISTINCT FROM p_attempt_id
     OR v_row.embedding_spec_hash IS DISTINCT FROM p_chunk_spec_hash
     OR v_row.embedding_total_chunks IS DISTINCT FROM v_chunk_count
     OR v_row.content_version IS DISTINCT FROM p_expected_content_version
     OR v_row.content_hash IS DISTINCT FROM p_expected_content_hash THEN
    RAISE EXCEPTION 'Stale or invalid note embedding attempt.' USING ERRCODE = 'P0002';
  END IF;

  IF pg_catalog.char_length(pg_catalog.btrim(v_row.content)) = 0 THEN
    RAISE EXCEPTION 'Cannot publish chunks for an empty note.' USING ERRCODE = '22023';
  END IF;

  -- Sequential CASE-based validation avoids OR short-circuit assumptions before
  -- type assertions, finite numeric bounds, 768-dim checks, and unit-norm checks.
  -- Squared norm bounds [0.99, 1.01] (norm ~0.995..1.005) comfortably contain
  -- app-level UNIT_NORM_TOLERANCE (1e-3 -> norm^2 in [0.998, 1.002]) while
  -- rejecting zero vectors and unnormalized embeddings.
  SELECT COUNT(*)
  INTO v_malformed_count
  FROM pg_catalog.jsonb_array_elements(p_chunks) AS elem
  WHERE CASE
    WHEN pg_catalog.jsonb_typeof(elem) IS DISTINCT FROM 'object' THEN true
    WHEN pg_catalog.jsonb_typeof(elem -> 'chunk_index') IS DISTINCT FROM 'number' THEN true
    WHEN (elem ->> 'chunk_index') !~ '^[0-9]{1,4}$' THEN true
    WHEN (elem ->> 'chunk_index')::integer < 0
      OR (elem ->> 'chunk_index')::integer >= v_chunk_count THEN true
    WHEN pg_catalog.jsonb_typeof(elem -> 'content') IS DISTINCT FROM 'string' THEN true
    WHEN pg_catalog.char_length(elem ->> 'content') = 0 THEN true
    WHEN pg_catalog.jsonb_typeof(elem -> 'token_count') IS DISTINCT FROM 'number' THEN true
    WHEN (elem ->> 'token_count') !~ '^[0-9]{1,6}$' THEN true
    WHEN (elem ->> 'token_count')::integer < 0
      OR (elem ->> 'token_count')::integer > c_max_tokens THEN true
    WHEN pg_catalog.jsonb_typeof(elem -> 'embedding') IS DISTINCT FROM 'array' THEN true
    WHEN pg_catalog.jsonb_array_length(elem -> 'embedding') <> 768 THEN true
    WHEN EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_array_elements(elem -> 'embedding') AS coord
      WHERE CASE
        WHEN pg_catalog.jsonb_typeof(coord) IS DISTINCT FROM 'number' THEN true
        WHEN (coord #>> '{}')::numeric < -1000000
          OR (coord #>> '{}')::numeric > 1000000 THEN true
        ELSE false
      END
    ) THEN true
    WHEN (
      SELECT COALESCE(
        SUM(((coord #>> '{}')::double precision) * ((coord #>> '{}')::double precision)),
        0
      )
      FROM pg_catalog.jsonb_array_elements(elem -> 'embedding') AS coord
    ) NOT BETWEEN 0.99 AND 1.01 THEN true
    ELSE false
  END;

  IF v_malformed_count > 0 THEN
    RAISE EXCEPTION 'Malformed, out-of-range, or unnormalized chunk/embedding payload.'
      USING ERRCODE = '22023';
  END IF;

  SELECT
    COUNT(DISTINCT (elem ->> 'chunk_index')::integer),
    MIN((elem ->> 'chunk_index')::integer),
    MAX((elem ->> 'chunk_index')::integer)
  INTO
    v_distinct_indices,
    v_min_index,
    v_max_index
  FROM pg_catalog.jsonb_array_elements(p_chunks) AS elem;

  IF v_distinct_indices <> v_chunk_count
     OR v_min_index IS DISTINCT FROM 0
     OR v_max_index IS DISTINCT FROM (v_chunk_count - 1) THEN
    RAISE EXCEPTION 'Chunk indexes must be unique and contiguous from 0 to %.', v_chunk_count - 1
      USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.document_chunk_staging AS s
  WHERE s.document_id = v_row.document_id
    AND s.user_id = v_user_id;

  DELETE FROM public.document_chunks AS dc
  WHERE dc.document_id = v_row.document_id
    AND dc.user_id = v_user_id;

  INSERT INTO public.document_chunks (
    document_id,
    user_id,
    chunk_index,
    page_number,
    content,
    token_count,
    embedding
  )
  SELECT
    v_row.document_id,
    v_user_id,
    (elem ->> 'chunk_index')::integer,
    NULL,
    elem ->> 'content',
    (elem ->> 'token_count')::integer,
    ((elem -> 'embedding')::text)::extensions.vector(768)
  FROM pg_catalog.jsonb_array_elements(p_chunks) AS elem
  ORDER BY (elem ->> 'chunk_index')::integer ASC;

  UPDATE public.documents AS d
  SET
    chunk_count = v_chunk_count,
    embedding_status = 'ready',
    embedding_error = NULL,
    embedding_attempt_id = NULL,
    embedded_at = pg_catalog.now()
  WHERE d.id = v_row.document_id
    AND d.user_id = v_user_id
    AND d.source_type = 'note'
    AND d.note_id = p_note_id
    AND d.status = 'ready'
    AND d.embedding_status = 'processing'
    AND d.embedding_attempt_id = p_attempt_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Note embedding state changed unexpectedly.' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_chunk_count;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_note_chunks(uuid, uuid, text, integer, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_note_chunks(uuid, uuid, text, integer, text, jsonb)
  TO authenticated;

-- 11. Extend public.match_document_chunks to return source_type & note_id and support p_source_types
--     Rollback note: to revert, drop this 4-arg function signature and recreate the
--     3-arg function from 20261208123500_semantic_search_rpc.sql with its original grants.
DROP FUNCTION IF EXISTS public.match_document_chunks(
  extensions.vector(768),
  double precision,
  integer
);

CREATE OR REPLACE FUNCTION public.match_document_chunks(
  p_query_embedding extensions.vector(768),
  p_match_threshold double precision DEFAULT 0.45,
  p_match_count integer DEFAULT 8,
  p_source_types text[] DEFAULT NULL
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  file_name text,
  source_type text,
  note_id uuid,
  chunk_index integer,
  page_number integer,
  content text,
  token_count integer,
  similarity double precision
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
SET statement_timeout = '5s'
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_norm double precision;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION
      'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_query_embedding IS NULL THEN
    RAISE EXCEPTION
      'Query embedding is required.'
      USING ERRCODE = '22023';
  END IF;

  IF extensions.vector_dims(p_query_embedding) <> 768 THEN
    RAISE EXCEPTION
      'Query embedding must have exactly 768 dimensions.'
      USING ERRCODE = '22023';
  END IF;

  v_norm := extensions.vector_norm(p_query_embedding);

  IF v_norm IS NULL OR v_norm <= 1e-6 THEN
    RAISE EXCEPTION
      'Query embedding must have a non-zero norm.'
      USING ERRCODE = '22023';
  END IF;

  IF p_match_threshold IS NULL
     OR p_match_threshold = 'NaN'::double precision
     OR p_match_threshold < 0.0
     OR p_match_threshold > 1.0 THEN
    RAISE EXCEPTION
      'Match threshold must be a finite number between 0.0 and 1.0.'
      USING ERRCODE = '22023';
  END IF;

  IF p_match_count IS NULL
     OR p_match_count < 1
     OR p_match_count > 25 THEN
    RAISE EXCEPTION
      'Match count must be an integer between 1 and 25.'
      USING ERRCODE = '22023';
  END IF;

  IF p_source_types IS NOT NULL THEN
    IF pg_catalog.array_ndims(p_source_types) IS NOT NULL
       AND pg_catalog.array_ndims(p_source_types) <> 1 THEN
      RAISE EXCEPTION
        'Source types must be a one-dimensional array.'
        USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(p_source_types) AS st
      WHERE st IS DISTINCT FROM 'pdf'
        AND st IS DISTINCT FROM 'note'
    ) THEN
      RAISE EXCEPTION
        'Source types may only contain "pdf" or "note".'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    dc.id AS chunk_id,
    dc.document_id,
    d.title AS document_title,
    d.file_name,
    d.source_type,
    d.note_id,
    dc.chunk_index,
    dc.page_number,
    dc.content,
    dc.token_count,
    (1.0 - (dc.embedding OPERATOR(extensions.<=>) p_query_embedding))::double precision AS similarity
  FROM public.document_chunks AS dc
  INNER JOIN public.documents AS d
    ON d.id = dc.document_id
   AND d.user_id = dc.user_id
  WHERE dc.user_id = v_user_id
    AND d.user_id = v_user_id
    AND d.status = 'ready'
    AND d.embedding_status = 'ready'
    AND dc.embedding IS NOT NULL
    AND (
      COALESCE(pg_catalog.array_length(p_source_types, 1), 0) = 0
      OR d.source_type = ANY(p_source_types)
    )
    AND (1.0 - (dc.embedding OPERATOR(extensions.<=>) p_query_embedding)) >= p_match_threshold
  ORDER BY dc.embedding OPERATOR(extensions.<=>) p_query_embedding ASC
  LIMIT p_match_count;
END;
$$;

REVOKE ALL ON FUNCTION public.match_document_chunks(
  extensions.vector(768),
  double precision,
  integer,
  text[]
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.match_document_chunks(
  extensions.vector(768),
  double precision,
  integer,
  text[]
) TO authenticated;

COMMENT ON FUNCTION public.match_document_chunks(
  extensions.vector(768),
  double precision,
  integer,
  text[]
) IS 'Semantic cosine similarity search over published PDF and Note chunks owned by the authenticated user.';
