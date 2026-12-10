-- Notes can carry screenshots (a meeting, a person, a screen) pasted or attached in the note box.
-- Files live in the private note-images bucket, which has no user policies: the app checks the
-- note can be read and hands out a short-lived link. Paths are {account id}/{random id}.{ext}.
BEGIN;

CREATE OR REPLACE FUNCTION private.note_image_paths_ok(paths text[], account_id uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT cardinality(paths) <= 6
     AND NOT EXISTS (
       SELECT 1 FROM unnest(paths) AS p
       WHERE p IS NULL OR account_id IS NULL
          OR p !~* ('^' || account_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif)$'))
$$;

ALTER TABLE public.client_notes
  ADD COLUMN image_paths text[] NOT NULL DEFAULT '{}',
  -- Up to 6 images, each in this note's own account folder.
  ADD CONSTRAINT client_notes_image_paths CHECK (private.note_image_paths_ok(image_paths, COALESCE(client_id, trial_account_id)));

DO $storage$
BEGIN
  -- Plain PostgreSQL (the regression suite) has no Supabase Storage schema.
  IF to_regclass('storage.buckets') IS NULL THEN RETURN; END IF;
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('note-images', 'note-images', false, 10485760, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
  ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
END
$storage$;

COMMIT;
