-- ============================================================================
-- Second Brain — Text Chunking & Vector Embeddings State, Staging & Atomic RPCs
-- ============================================================================

-- 1. Extend public.documents with embedding lifecycle state and fencing token
ALTER TABLE public.documents
  ADD COLUMN chunk_count integer CHECK (chunk_count IS NULL OR chunk_count >= 0),
  ADD COLUMN embedding_status text NOT NULL DEFAULT 'pending'
    CHECK (embedding_status IN ('pending', 'processing', 'ready', 'failed')),
  ADD COLUMN embedding_error text,
  ADD COLUMN embedding_attempt_id uuid,
  ADD COLUMN embedding_spec_hash text,
  ADD COLUMN embedding_total_chunks integer
    CHECK (embedding_total_chunks IS NULL OR embedding_total_chunks >= 0),
  ADD COLUMN embedded_at timestamptz;

ALTER TABLE public.documents
  ADD CONSTRAINT documents_embedding_attempt_state_chk
  CHECK (
    (embedding_status = 'processing' AND embedding_attempt_id IS NOT NULL)
    OR (embedding_status <> 'processing' AND embedding_attempt_id IS NULL)
  );

ALTER TABLE public.documents
  ADD CONSTRAINT documents_no_concurrent_extract_embed_chk
  CHECK (NOT (status = 'processing' AND embedding_status = 'processing'));

CREATE INDEX documents_user_embedding_status_idx
  ON public.documents (user_id, embedding_status);

-- 2. Staging table for resumable, fenced chunk+embedding batches
--    Note: carries NO vector/HNSW index; retrieval must query ONLY public.document_chunks.
CREATE TABLE public.document_chunk_staging (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attempt_id uuid NOT NULL,
  chunk_spec_hash text NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(chunk_spec_hash)) > 0),
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  page_number integer NOT NULL CHECK (page_number >= 1),
  content text NOT NULL CHECK (pg_catalog.char_length(content) > 0),
  token_count integer NOT NULL CHECK (token_count >= 0),
  embedding extensions.vector(768) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_chunk_staging_document_user_fkey
    FOREIGN KEY (document_id, user_id)
    REFERENCES public.documents(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT document_chunk_staging_doc_spec_idx_key
    UNIQUE (document_id, chunk_spec_hash, chunk_index)
);

CREATE INDEX document_chunk_staging_user_doc_attempt_idx
  ON public.document_chunk_staging (user_id, document_id, attempt_id, chunk_index ASC);

-- 3. Row-Level Security & Least-Privilege Grants on staging table
ALTER TABLE public.document_chunk_staging ENABLE ROW LEVEL SECURITY;

CREATE POLICY document_chunk_staging_select_own
  ON public.document_chunk_staging
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY document_chunk_staging_insert_own
  ON public.document_chunk_staging
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY document_chunk_staging_update_own
  ON public.document_chunk_staging
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY document_chunk_staging_delete_own
  ON public.document_chunk_staging
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON TABLE public.document_chunk_staging FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.document_chunk_staging TO authenticated;

-- 4. Update replace_document_pages to invalidate stale staged and published chunks
CREATE OR REPLACE FUNCTION public.replace_document_pages(
  p_document_id uuid,
  p_attempt_id uuid,
  p_page_count integer,
  p_pages jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  c_max_pages constant integer := 200;
  c_max_total_bytes constant integer := 5242880;
  c_max_page_bytes constant integer := 1048576;
  v_array_len integer;
  v_malformed_count integer;
  v_distinct_pages integer;
  v_min_page integer;
  v_max_page integer;
  v_total_bytes bigint;
  v_oversized_page_count integer;
  v_locked_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_document_id IS NULL OR p_attempt_id IS NULL THEN
    RAISE EXCEPTION 'Document ID and processing attempt ID are required.' USING ERRCODE = '22023';
  END IF;

  -- Verify active extraction attempt and ensure embedding is not active
  SELECT id
  INTO v_locked_id
  FROM public.documents
  WHERE id = p_document_id
    AND user_id = v_user_id
    AND status = 'processing'
    AND processing_attempt_id = p_attempt_id
    AND embedding_status <> 'processing'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stale or invalid processing attempt.' USING ERRCODE = 'P0002';
  END IF;

  IF p_pages IS NULL OR pg_catalog.jsonb_typeof(p_pages) <> 'array' THEN
    RAISE EXCEPTION 'Pages payload must be a JSON array.' USING ERRCODE = '22023';
  END IF;

  IF p_page_count IS NULL OR p_page_count < 1 OR p_page_count > c_max_pages THEN
    RAISE EXCEPTION 'Page count must be between 1 and %.', c_max_pages USING ERRCODE = '22023';
  END IF;

  v_array_len := pg_catalog.jsonb_array_length(p_pages);
  IF v_array_len <> p_page_count THEN
    RAISE EXCEPTION 'Pages array length (%) does not match page count (%).', v_array_len, p_page_count USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*)
  INTO v_malformed_count
  FROM pg_catalog.jsonb_array_elements(p_pages) AS elem
  WHERE pg_catalog.jsonb_typeof(elem) <> 'object'
    OR pg_catalog.jsonb_typeof(elem -> 'page_number') <> 'number'
    OR (elem ->> 'page_number') !~ '^[0-9]+$'
    OR pg_catalog.jsonb_typeof(elem -> 'content') <> 'string';

  IF v_malformed_count > 0 THEN
    RAISE EXCEPTION 'Malformed page entry in pages payload.' USING ERRCODE = '22023';
  END IF;

  SELECT
    COUNT(DISTINCT entry.page_number),
    MIN(entry.page_number),
    MAX(entry.page_number),
    COALESCE(SUM(pg_catalog.octet_length(entry.content)), 0),
    COUNT(*) FILTER (WHERE pg_catalog.octet_length(entry.content) > c_max_page_bytes)
  INTO
    v_distinct_pages,
    v_min_page,
    v_max_page,
    v_total_bytes,
    v_oversized_page_count
  FROM pg_catalog.jsonb_to_recordset(p_pages) AS entry(
    page_number integer,
    content text
  );

  IF v_distinct_pages <> p_page_count OR v_min_page IS DISTINCT FROM 1 OR v_max_page IS DISTINCT FROM p_page_count THEN
    RAISE EXCEPTION 'Page numbers must be unique and contiguous from 1 to %.', p_page_count USING ERRCODE = '22023';
  END IF;

  IF v_oversized_page_count > 0 OR v_total_bytes > c_max_total_bytes THEN
    RAISE EXCEPTION 'Extracted text exceeds maximum allowed UTF-8 byte limits.' USING ERRCODE = '22023';
  END IF;

  -- Invalidate stale staged and published chunks before replacing pages.
  -- Known RAG limitation: public.message_sources references document_chunks
  -- with ON DELETE CASCADE, so re-extraction once chat citations exist will
  -- cascade-delete citations pointing to the replaced chunks.
  DELETE FROM public.document_chunk_staging
  WHERE document_id = p_document_id
    AND user_id = v_user_id;

  DELETE FROM public.document_chunks
  WHERE document_id = p_document_id
    AND user_id = v_user_id;

  DELETE FROM public.document_pages
  WHERE document_id = p_document_id
    AND user_id = v_user_id;

  INSERT INTO public.document_pages (
    document_id,
    user_id,
    page_number,
    content,
    char_count
  )
  SELECT
    p_document_id,
    v_user_id,
    entry.page_number,
    entry.content,
    pg_catalog.char_length(pg_catalog.regexp_replace(entry.content, '[[:space:]]+', '', 'g'))
  FROM pg_catalog.jsonb_to_recordset(p_pages) AS entry(
    page_number integer,
    content text
  );

  UPDATE public.documents
  SET
    status = 'ready',
    page_count = p_page_count,
    error_message = NULL,
    processing_attempt_id = NULL,
    chunk_count = NULL,
    embedding_status = 'pending',
    embedding_error = NULL,
    embedding_attempt_id = NULL,
    embedding_spec_hash = NULL,
    embedding_total_chunks = NULL,
    embedded_at = NULL
  WHERE id = p_document_id
    AND user_id = v_user_id
    AND status = 'processing'
    AND processing_attempt_id = p_attempt_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document processing state changed unexpectedly.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_document_pages(uuid, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_document_pages(uuid, uuid, integer, jsonb) TO authenticated;

-- 5. Claim / Resume Embedding Attempt RPC (SECURITY INVOKER)
--    Rotates the fencing token on new claims/reclaims and adopts valid matching staged rows.
CREATE OR REPLACE FUNCTION public.claim_or_resume_document_embedding(
  p_document_id uuid,
  p_chunk_spec_hash text,
  p_expected_chunk_count integer,
  p_continue_attempt_id uuid DEFAULT NULL,
  p_force boolean DEFAULT false
)
RETURNS TABLE (
  attempt_id uuid,
  already_ready boolean,
  staged_indices integer[]
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  c_max_chunks constant integer := 500;
  v_doc public.documents%ROWTYPE;
  v_new_attempt_id uuid;
  v_staged integer[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_document_id IS NULL
     OR p_chunk_spec_hash IS NULL
     OR pg_catalog.char_length(pg_catalog.btrim(p_chunk_spec_hash)) = 0 THEN
    RAISE EXCEPTION 'Document ID and chunk spec hash are required.' USING ERRCODE = '22023';
  END IF;

  IF p_expected_chunk_count IS NULL OR p_expected_chunk_count < 1 OR p_expected_chunk_count > c_max_chunks THEN
    RAISE EXCEPTION 'Expected chunk count must be between 1 and %.', c_max_chunks USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_doc
  FROM public.documents
  WHERE id = p_document_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_doc.status <> 'ready' OR v_doc.page_count IS NULL OR v_doc.page_count < 1 OR v_doc.processing_attempt_id IS NOT NULL THEN
    RAISE EXCEPTION 'Document text must finish extraction before embedding.' USING ERRCODE = '55P03';
  END IF;

  IF p_continue_attempt_id IS NOT NULL THEN
    IF v_doc.embedding_status <> 'processing'
       OR v_doc.embedding_attempt_id IS DISTINCT FROM p_continue_attempt_id
       OR v_doc.embedding_spec_hash IS DISTINCT FROM p_chunk_spec_hash
       OR v_doc.embedding_total_chunks IS DISTINCT FROM p_expected_chunk_count THEN
      RAISE EXCEPTION 'Stale or invalid embedding attempt.' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.documents
    SET updated_at = pg_catalog.now()
    WHERE id = p_document_id
      AND user_id = v_user_id;

    SELECT COALESCE(
      ARRAY(
        SELECT s.chunk_index
        FROM public.document_chunk_staging s
        WHERE s.document_id = p_document_id
          AND s.user_id = v_user_id
          AND s.attempt_id = p_continue_attempt_id
          AND s.chunk_spec_hash = p_chunk_spec_hash
        ORDER BY s.chunk_index ASC
      ),
      ARRAY[]::integer[]
    )
    INTO v_staged;

    RETURN QUERY SELECT p_continue_attempt_id, false, v_staged;
    RETURN;
  END IF;

  IF NOT p_force
     AND v_doc.embedding_status = 'ready'
     AND v_doc.embedding_spec_hash = p_chunk_spec_hash
     AND v_doc.chunk_count = p_expected_chunk_count THEN
    RETURN QUERY SELECT NULL::uuid, true, ARRAY[]::integer[];
    RETURN;
  END IF;

  IF v_doc.embedding_status = 'processing' THEN
    IF v_doc.updated_at > pg_catalog.now() - interval '3 minutes' THEN
      RAISE EXCEPTION 'Document embeddings are already being generated.' USING ERRCODE = '55P03';
    END IF;
  END IF;

  v_new_attempt_id := gen_random_uuid();

  UPDATE public.documents
  SET
    embedding_status = 'processing',
    embedding_attempt_id = v_new_attempt_id,
    embedding_error = NULL,
    embedding_spec_hash = p_chunk_spec_hash,
    embedding_total_chunks = p_expected_chunk_count
  WHERE id = p_document_id
    AND user_id = v_user_id;

  -- Purge invalidated staging rows (force restart, changed pages/spec, or out-of-bounds indices)
  DELETE FROM public.document_chunk_staging
  WHERE document_id = p_document_id
    AND user_id = v_user_id
    AND (
      p_force
      OR chunk_spec_hash IS DISTINCT FROM p_chunk_spec_hash
      OR chunk_index >= p_expected_chunk_count
    );

  -- Adopt remaining valid staged chunks onto the newly claimed fencing token
  UPDATE public.document_chunk_staging
  SET attempt_id = v_new_attempt_id
  WHERE document_id = p_document_id
    AND user_id = v_user_id
    AND chunk_spec_hash = p_chunk_spec_hash;

  SELECT COALESCE(
    ARRAY(
      SELECT s.chunk_index
      FROM public.document_chunk_staging s
      WHERE s.document_id = p_document_id
        AND s.user_id = v_user_id
        AND s.attempt_id = v_new_attempt_id
        AND s.chunk_spec_hash = p_chunk_spec_hash
      ORDER BY s.chunk_index ASC
    ),
    ARRAY[]::integer[]
  )
  INTO v_staged;

  RETURN QUERY SELECT v_new_attempt_id, false, v_staged;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_or_resume_document_embedding(uuid, text, integer, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_or_resume_document_embedding(uuid, text, integer, uuid, boolean) TO authenticated;

-- 6. Stage Small Batch RPC (SECURITY INVOKER)
CREATE OR REPLACE FUNCTION public.stage_document_chunks_batch(
  p_document_id uuid,
  p_attempt_id uuid,
  p_chunk_spec_hash text,
  p_chunks jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  c_max_batch constant integer := 25;
  c_max_chunks constant integer := 500;
  c_max_tokens constant integer := 100000;
  v_doc public.documents%ROWTYPE;
  v_batch_len integer;
  v_malformed_count integer;
  v_total_staged integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_document_id IS NULL OR p_attempt_id IS NULL OR p_chunk_spec_hash IS NULL THEN
    RAISE EXCEPTION 'Document ID, attempt ID, and chunk spec hash are required.' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_doc
  FROM public.documents
  WHERE id = p_document_id
    AND user_id = v_user_id
    AND status = 'ready'
    AND processing_attempt_id IS NULL
    AND embedding_status = 'processing'
    AND embedding_attempt_id = p_attempt_id
    AND embedding_spec_hash = p_chunk_spec_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stale or invalid embedding attempt.' USING ERRCODE = 'P0002';
  END IF;

  IF v_doc.page_count IS NULL OR v_doc.page_count < 1 THEN
    RAISE EXCEPTION 'Document page count must be positive before staging chunks.' USING ERRCODE = '55P03';
  END IF;

  IF p_chunks IS NULL OR pg_catalog.jsonb_typeof(p_chunks) <> 'array' THEN
    RAISE EXCEPTION 'Chunks payload must be a JSON array.' USING ERRCODE = '22023';
  END IF;

  v_batch_len := pg_catalog.jsonb_array_length(p_chunks);
  IF v_batch_len < 1 OR v_batch_len > c_max_batch THEN
    RAISE EXCEPTION 'Batch length must be between 1 and %.', c_max_batch USING ERRCODE = '22023';
  END IF;

  -- Sequential CASE-based validation avoids PostgreSQL OR short-circuit assumptions
  -- before JSON type checks, integer casts, array extraction, or norm evaluation.
  SELECT COUNT(*)
  INTO v_malformed_count
  FROM pg_catalog.jsonb_array_elements(p_chunks) AS elem
  WHERE CASE
    WHEN pg_catalog.jsonb_typeof(elem) IS DISTINCT FROM 'object' THEN true
    WHEN pg_catalog.jsonb_typeof(elem -> 'chunk_index') IS DISTINCT FROM 'number' THEN true
    WHEN (elem ->> 'chunk_index') !~ '^[0-9]{1,4}$' THEN true
    WHEN (elem ->> 'chunk_index')::integer < 0
      OR (elem ->> 'chunk_index')::integer >= LEAST(COALESCE(v_doc.embedding_total_chunks, c_max_chunks), c_max_chunks) THEN true
    WHEN pg_catalog.jsonb_typeof(elem -> 'page_number') IS DISTINCT FROM 'number' THEN true
    WHEN (elem ->> 'page_number') !~ '^[1-9][0-9]{0,5}$' THEN true
    WHEN (elem ->> 'page_number')::integer < 1
      OR (elem ->> 'page_number')::integer > v_doc.page_count THEN true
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
    ) <= 1e-20 THEN true
    ELSE false
  END;

  IF v_malformed_count > 0 THEN
    RAISE EXCEPTION 'Malformed, out-of-range, or zero-magnitude chunk/embedding in batch payload.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.document_chunk_staging (
    document_id,
    user_id,
    attempt_id,
    chunk_spec_hash,
    chunk_index,
    page_number,
    content,
    token_count,
    embedding
  )
  SELECT
    p_document_id,
    v_user_id,
    p_attempt_id,
    p_chunk_spec_hash,
    (elem ->> 'chunk_index')::integer,
    (elem ->> 'page_number')::integer,
    elem ->> 'content',
    (elem ->> 'token_count')::integer,
    ((elem -> 'embedding')::text)::extensions.vector(768)
  FROM pg_catalog.jsonb_array_elements(p_chunks) AS elem
  ON CONFLICT (document_id, chunk_spec_hash, chunk_index) DO NOTHING;

  UPDATE public.documents
  SET updated_at = pg_catalog.now()
  WHERE id = p_document_id
    AND user_id = v_user_id
    AND embedding_status = 'processing'
    AND embedding_attempt_id = p_attempt_id;

  SELECT COUNT(*)
  INTO v_total_staged
  FROM public.document_chunk_staging s
  WHERE s.document_id = p_document_id
    AND s.user_id = v_user_id
    AND s.attempt_id = p_attempt_id
    AND s.chunk_spec_hash = p_chunk_spec_hash;

  RETURN v_total_staged;
END;
$$;

REVOKE ALL ON FUNCTION public.stage_document_chunks_batch(uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stage_document_chunks_batch(uuid, uuid, text, jsonb) TO authenticated;

-- 7. Attempt-Fenced Failure Update RPC (preserves valid staged chunks for resume)
CREATE OR REPLACE FUNCTION public.fail_document_embedding(
  p_document_id uuid,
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
  v_safe_error text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_document_id IS NULL OR p_attempt_id IS NULL THEN
    RAISE EXCEPTION 'Document ID and embedding attempt ID are required.' USING ERRCODE = '22023';
  END IF;

  v_safe_error := pg_catalog.left(
    COALESCE(NULLIF(pg_catalog.btrim(p_error_message), ''), 'Embedding generation failed.'),
    500
  );

  UPDATE public.documents
  SET
    embedding_status = 'failed',
    embedding_error = v_safe_error,
    embedding_attempt_id = NULL
  WHERE id = p_document_id
    AND user_id = v_user_id
    AND embedding_status = 'processing'
    AND embedding_attempt_id = p_attempt_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fail_document_embedding(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_document_embedding(uuid, uuid, text) TO authenticated;

-- 8. Atomic Publication RPC (SECURITY INVOKER)
CREATE OR REPLACE FUNCTION public.publish_staged_document_chunks(
  p_document_id uuid,
  p_attempt_id uuid,
  p_chunk_spec_hash text,
  p_expected_chunk_count integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_doc public.documents%ROWTYPE;
  v_staged_count integer;
  v_distinct_indices integer;
  v_min_index integer;
  v_max_index integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_document_id IS NULL
     OR p_attempt_id IS NULL
     OR p_chunk_spec_hash IS NULL
     OR p_expected_chunk_count IS NULL
     OR p_expected_chunk_count < 1 THEN
    RAISE EXCEPTION 'Valid publication parameters are required.' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_doc
  FROM public.documents
  WHERE id = p_document_id
    AND user_id = v_user_id
    AND status = 'ready'
    AND processing_attempt_id IS NULL
    AND embedding_status = 'processing'
    AND embedding_attempt_id = p_attempt_id
    AND embedding_spec_hash = p_chunk_spec_hash
    AND embedding_total_chunks = p_expected_chunk_count
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stale or invalid embedding attempt.' USING ERRCODE = 'P0002';
  END IF;

  SELECT
    COUNT(*),
    COUNT(DISTINCT s.chunk_index),
    MIN(s.chunk_index),
    MAX(s.chunk_index)
  INTO
    v_staged_count,
    v_distinct_indices,
    v_min_index,
    v_max_index
  FROM public.document_chunk_staging s
  WHERE s.document_id = p_document_id
    AND s.user_id = v_user_id
    AND s.attempt_id = p_attempt_id
    AND s.chunk_spec_hash = p_chunk_spec_hash;

  IF v_staged_count <> p_expected_chunk_count
     OR v_distinct_indices <> p_expected_chunk_count
     OR v_min_index IS DISTINCT FROM 0
     OR v_max_index IS DISTINCT FROM (p_expected_chunk_count - 1) THEN
    RAISE EXCEPTION 'Staged chunks are incomplete (% of % found).', v_staged_count, p_expected_chunk_count USING ERRCODE = '22023';
  END IF;

  -- Known RAG limitation: public.message_sources cascades ON DELETE from
  -- public.document_chunks, so re-indexing replaces prior chunk IDs/citations.
  DELETE FROM public.document_chunks
  WHERE document_id = p_document_id
    AND user_id = v_user_id;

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
    p_document_id,
    v_user_id,
    s.chunk_index,
    s.page_number,
    s.content,
    s.token_count,
    s.embedding
  FROM public.document_chunk_staging s
  WHERE s.document_id = p_document_id
    AND s.user_id = v_user_id
    AND s.attempt_id = p_attempt_id
    AND s.chunk_spec_hash = p_chunk_spec_hash
  ORDER BY s.chunk_index ASC;

  DELETE FROM public.document_chunk_staging
  WHERE document_id = p_document_id
    AND user_id = v_user_id;

  UPDATE public.documents
  SET
    chunk_count = p_expected_chunk_count,
    embedding_status = 'ready',
    embedding_error = NULL,
    embedding_attempt_id = NULL,
    embedded_at = pg_catalog.now()
  WHERE id = p_document_id
    AND user_id = v_user_id
    AND status = 'ready'
    AND embedding_status = 'processing'
    AND embedding_attempt_id = p_attempt_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document embedding state changed unexpectedly.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_staged_document_chunks(uuid, uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_staged_document_chunks(uuid, uuid, text, integer) TO authenticated;
