-- Signed documents can be uploaded as files, not only linked.
-- Each document keeps either a link or a file. Files live in the private client-documents
-- bucket, which has no user policies: the app checks access and reaches it with the service key.
BEGIN;

ALTER TABLE public.client_documents
  ALTER COLUMN url DROP NOT NULL,
  ADD COLUMN file_path text,
  ADD COLUMN file_name text CHECK (file_name IS NULL OR length(btrim(file_name)) BETWEEN 1 AND 255),
  ADD COLUMN file_size bigint CHECK (file_size IS NULL OR file_size BETWEEN 1 AND 26214400),
  ADD COLUMN file_type text CHECK (file_type IS NULL OR length(file_type) <= 255),
  -- Only a path in this client's own folder, as the app names it ({client id}/{upload id}-{file name}).
  ADD CONSTRAINT client_documents_file_path CHECK (file_path IS NULL OR file_path ~* ('^' || client_id::text || '/[0-9a-f-]{36}-[A-Za-z0-9_.-]{1,100}$')),
  ADD CONSTRAINT client_documents_link_or_file CHECK ((url IS NULL) <> (file_path IS NULL)),
  ADD CONSTRAINT client_documents_file_named CHECK (file_path IS NULL OR file_name IS NOT NULL);

DO $storage$
BEGIN
  -- Plain PostgreSQL (the regression suite) has no Supabase Storage schema.
  IF to_regclass('storage.buckets') IS NULL THEN RETURN; END IF;
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('client-documents', 'client-documents', false, 26214400, ARRAY[
    'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv',
    'image/png', 'image/jpeg'])
  ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
END
$storage$;

COMMIT;
