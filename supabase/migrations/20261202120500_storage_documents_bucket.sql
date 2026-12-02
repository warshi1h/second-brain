-- ============================================================================
-- Second Brain — Private Documents Storage Bucket & RLS Policies
-- ============================================================================

-- 1. Create (or reconcile) private `documents` bucket
--    Max size: 25 MiB (26,214,400 bytes), PDF only, private (public = false)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'documents',
  'documents',
  false,
  26214400,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Note: RLS is already enabled on storage.objects by Supabase by default.
-- Do NOT run `ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;` here,
-- because `storage.objects` is owned by `supabase_storage_admin`.

-- 2. Storage Object RLS Policies (`<user_id>/<document_id>/<filename>.pdf`)
--    No `UPDATE` policy is defined so uploaded PDFs cannot be overwritten.
--    No `anon` policies are defined.

CREATE POLICY "documents_storage_select_own"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

CREATE POLICY "documents_storage_insert_own"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 2
    AND lower(storage.extension(name)) = 'pdf'
  );

CREATE POLICY "documents_storage_delete_own"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );
