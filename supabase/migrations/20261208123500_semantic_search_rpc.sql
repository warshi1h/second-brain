-- ============================================================================
-- Task010 Stage 1: Semantic Search RPC (`public.match_document_chunks`)
-- Performs pgvector cosine similarity search over published document chunks
-- belonging to the authenticated user using the existing HNSW index.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.match_document_chunks(
  p_query_embedding extensions.vector(768),
  p_match_threshold double precision DEFAULT 0.45,
  p_match_count integer DEFAULT 8
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  file_name text,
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

  RETURN QUERY
  SELECT
    dc.id AS chunk_id,
    dc.document_id,
    d.title AS document_title,
    d.file_name,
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
    AND (1.0 - (dc.embedding OPERATOR(extensions.<=>) p_query_embedding)) >= p_match_threshold
  ORDER BY dc.embedding OPERATOR(extensions.<=>) p_query_embedding ASC
  LIMIT p_match_count;
END;
$$;

REVOKE ALL ON FUNCTION public.match_document_chunks(
  extensions.vector(768),
  double precision,
  integer
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.match_document_chunks(
  extensions.vector(768),
  double precision,
  integer
) TO authenticated;

COMMENT ON FUNCTION public.match_document_chunks(
  extensions.vector(768),
  double precision,
  integer
) IS 'Semantic cosine similarity search over published document chunks owned by the authenticated user.';
