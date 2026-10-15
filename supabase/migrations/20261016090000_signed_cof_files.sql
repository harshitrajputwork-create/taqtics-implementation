-- Keep each client's signed COF in a private Storage bucket so it can be
-- opened from the client page. Objects are named <client id>/<sha256>.<pdf|docx>,
-- where the SHA-256 is the one recorded on the client's COF scope.
--   Read:   any workspace member (as for the scope itself).
--   Add:    the client's owner or an admin, and only the recorded file name.
--   Remove: admins (when a client is deleted). Files are never replaced.
-- The app checks the uploaded bytes against the SHA-256 before storing them.

CREATE OR REPLACE FUNCTION private.signed_cof_path_allowed(object_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT CASE WHEN object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{64}\.(pdf|docx)$' THEN
    private.can_edit_client(split_part(object_name, '/', 1)::uuid)
    AND EXISTS (
      SELECT 1 FROM public.client_scope s
      WHERE s.client_id = split_part(object_name, '/', 1)::uuid
        AND s.source->>'sha256' = split_part(split_part(object_name, '/', 2), '.', 1)
    )
  ELSE false END
$$;
REVOKE ALL ON FUNCTION private.signed_cof_path_allowed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.signed_cof_path_allowed(text) TO authenticated;

DO $storage$
BEGIN
  -- Plain PostgreSQL (the regression suite) has no Supabase Storage schema.
  IF to_regclass('storage.buckets') IS NULL OR to_regclass('storage.objects') IS NULL THEN RETURN; END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('signed-cofs', 'signed-cofs', false, 8388608,
    ARRAY['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
  ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

  EXECUTE 'DROP POLICY IF EXISTS signed_cof_read ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS signed_cof_insert ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS signed_cof_delete ON storage.objects';
  EXECUTE $p$CREATE POLICY signed_cof_read ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'signed-cofs' AND (SELECT private.workspace_role()) IN ('admin', 'member'))$p$;
  EXECUTE $p$CREATE POLICY signed_cof_insert ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'signed-cofs' AND private.signed_cof_path_allowed(name))$p$;
  EXECUTE $p$CREATE POLICY signed_cof_delete ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'signed-cofs' AND (SELECT private.workspace_role()) = 'admin')$p$;
END
$storage$;
