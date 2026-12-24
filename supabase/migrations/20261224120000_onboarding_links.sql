-- The Onboarding workspace: one private link per company that collects their stores, users and checklists.
--   onboarding_links     one row per link. The company may be a free trial, an implementation account, or not in the tracker
--   onboarding_answers   what the client has filled in: the page's own data, gzipped, as base64
--   onboarding_files     the original files the client added; the bytes are in the private onboarding-files bucket
-- The client has no sign-in. Whoever holds the 128-bit token in the link can read and change that one company's
-- answers, until the link is closed. They never reach the database: the app server checks the token and uses the
-- service role. Members and admins see every link; visitors see none, because the token itself gives access.
BEGIN;

CREATE TABLE public.onboarding_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE CHECK (token ~ '^[0-9a-f]{32}$'),
  company text NOT NULL CHECK (company = btrim(company) AND length(company) BETWEEN 1 AND 200),
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  trial_id uuid REFERENCES public.trial_accounts(id) ON DELETE SET NULL,
  sent_to text CHECK (length(sent_to) BETWEEN 1 AND 200),
  modules text[] NOT NULL DEFAULT '{}' CHECK (modules <@ ARRAY['processes', 'training', 'tickets']),
  created_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  saved_at timestamptz,
  submitted_at timestamptz,
  closed_at timestamptz,
  -- Goes up by one on every save, so two people on the same link cannot silently overwrite each other.
  version integer NOT NULL DEFAULT 0,
  -- Rows entered and rows still to fix per list, as the client's page last counted them.
  lists jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(lists) = 'object' AND length(lists::text) <= 2000),
  CHECK (client_id IS NULL OR trial_id IS NULL)
);
-- A company has one open link at a time; a second would split its answers in two.
CREATE UNIQUE INDEX onboarding_links_open_company ON public.onboarding_links (lower(company)) WHERE closed_at IS NULL;
CREATE UNIQUE INDEX onboarding_links_open_client ON public.onboarding_links (client_id) WHERE closed_at IS NULL;
CREATE UNIQUE INDEX onboarding_links_open_trial ON public.onboarding_links (trial_id) WHERE closed_at IS NULL;

CREATE TABLE public.onboarding_answers (
  link_id uuid PRIMARY KEY REFERENCES public.onboarding_links(id) ON DELETE CASCADE,
  data text NOT NULL CHECK (length(data) <= 4000000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.onboarding_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES public.onboarding_links(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
  size integer NOT NULL CHECK (size BETWEEN 1 AND 26214400),
  added_at timestamptz NOT NULL DEFAULT now(),
  -- False until the upload has landed in the bucket, at {link id}/{file id}.
  stored boolean NOT NULL DEFAULT false
);
CREATE INDEX onboarding_files_link ON public.onboarding_files (link_id);

CREATE OR REPLACE FUNCTION private.stamp_onboarding_link()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  NEW.created_by_name := (SELECT COALESCE(NULLIF(p.full_name, ''), p.email) FROM public.profiles p WHERE p.id = NEW.created_by);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.stamp_onboarding_link() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER stamp_onboarding_link BEFORE INSERT ON public.onboarding_links FOR EACH ROW EXECUTE FUNCTION private.stamp_onboarding_link();

ALTER TABLE public.onboarding_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onboarding_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onboarding_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.onboarding_links, public.onboarding_answers, public.onboarding_files FROM PUBLIC, anon, authenticated;
-- The team creates a link and closes or reopens it. Everything else about it comes from the client's page.
GRANT SELECT, INSERT (token, company, client_id, trial_id, sent_to, modules), UPDATE (closed_at) ON public.onboarding_links TO authenticated;
GRANT SELECT ON public.onboarding_files TO authenticated;
CREATE POLICY team_read ON public.onboarding_links FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY team_insert ON public.onboarding_links FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()) AND (SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY team_close ON public.onboarding_links FOR UPDATE TO authenticated
  USING ((SELECT private.workspace_role()) IN ('admin', 'member')) WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY team_read ON public.onboarding_files FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));

-- Saves the client's page in one step. Returns the new version, or null when the link is closed or unknown, or when
-- someone else saved since this page loaded (p_version is no longer the current one).
CREATE OR REPLACE FUNCTION public.save_onboarding_answers(p_token text, p_version integer, p_data text, p_lists jsonb, p_submit boolean)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  l_id uuid;
  l_version integer;
BEGIN
  UPDATE public.onboarding_links SET version = version + 1, lists = p_lists, saved_at = now(),
      submitted_at = CASE WHEN p_submit THEN now() ELSE submitted_at END
    WHERE token = p_token AND version = p_version AND closed_at IS NULL
    RETURNING id, version INTO l_id, l_version;
  IF l_id IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.onboarding_answers (link_id, data) VALUES (l_id, p_data)
    ON CONFLICT (link_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();
  RETURN l_version;
END $$;
REVOKE ALL ON FUNCTION public.save_onboarding_answers(text, integer, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;

DO $grants$
BEGIN
  -- Plain PostgreSQL (the regression suite) has no Supabase roles or Storage schema.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON public.onboarding_links, public.onboarding_answers, public.onboarding_files TO service_role;
    GRANT EXECUTE ON FUNCTION public.save_onboarding_answers(text, integer, text, jsonb, boolean) TO service_role;
  END IF;
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('onboarding-files', 'onboarding-files', false, 26214400, ARRAY['application/octet-stream'])
    ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;
END
$grants$;

COMMIT;
