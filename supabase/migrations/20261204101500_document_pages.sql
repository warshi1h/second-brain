-- ============================================================================
-- Second Brain — Extracted PDF Pages, Processing Fencing Token & Atomic RPC
-- ============================================================================

-- 1. Add fencing token to public.documents and enforce state/token consistency
ALTER TABLE public.documents
  ADD COLUMN processing_attempt_id uuid;

ALTER TABLE public.documents
  ADD CONSTRAINT documents_processing_attempt_state_chk
  CHECK (
    (status = 'processing' AND processing_attempt_id IS NOT NULL)
    OR (status <> 'processing' AND processing_attempt_id IS NULL)
  );

-- 2. Create public.document_pages
CREATE TABLE public.document_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  page_number integer NOT NULL CHECK (page_number >= 1),
  content text NOT NULL DEFAULT '',
  char_count integer NOT NULL DEFAULT 0 CHECK (char_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_pages_document_user_fkey
    FOREIGN KEY (document_id, user_id)
    REFERENCES public.documents(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT document_pages_document_page_key
    UNIQUE (document_id, page_number)
);

CREATE INDEX document_pages_user_doc_page_idx
  ON public.document_pages (user_id, document_id, page_number ASC);

-- 3. Row-Level Security & Least-Privilege Grants (no UPDATE grant/policy)
ALTER TABLE public.document_pages ENABLE ROW LEVEL SECURITY;

CREATE POLICY document_pages_select_own
  ON public.document_pages
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY document_pages_insert_own
  ON public.document_pages
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY document_pages_delete_own
  ON public.document_pages
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON TABLE public.document_pages FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, DELETE ON TABLE public.document_pages TO authenticated;

-- 4. Atomic Page Replacement & Fencing Verification RPC (SECURITY INVOKER)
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

  -- Verify active processing attempt first and lock the document row
  SELECT id
  INTO v_locked_id
  FROM public.documents
  WHERE id = p_document_id
    AND user_id = v_user_id
    AND status = 'processing'
    AND processing_attempt_id = p_attempt_id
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

  -- Reject malformed JSON elements before typed extraction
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

  -- Replace pages atomically within this transaction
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

  -- Finally transition document to ready and clear fencing token
  UPDATE public.documents
  SET
    status = 'ready',
    page_count = p_page_count,
    error_message = NULL,
    processing_attempt_id = NULL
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
