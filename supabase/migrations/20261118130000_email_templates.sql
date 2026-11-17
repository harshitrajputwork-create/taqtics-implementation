-- Email templates: reusable messages with attachments, contacts on trials, a record of every
-- email sent from the app, and each user's Gmail connection.
-- sent_emails and gmail_connections are written only by the server (service role).
BEGIN;

-- 1. Templates and their attachments. Any admin or member can manage them.
CREATE TABLE public.email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  subject text NOT NULL DEFAULT '' CHECK (length(subject) <= 500),
  body_html text NOT NULL DEFAULT '',
  created_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_templates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_templates TO authenticated;
CREATE POLICY templates_read ON public.email_templates FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY templates_insert ON public.email_templates FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member') AND created_by = (SELECT auth.uid()));
CREATE POLICY templates_update ON public.email_templates FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member')) WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY templates_delete ON public.email_templates FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));

CREATE TABLE public.email_template_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.email_templates(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
  path text NOT NULL,
  size integer NOT NULL CHECK (size >= 0),
  content_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_template_files_template ON public.email_template_files (template_id);
ALTER TABLE public.email_template_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_template_files FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_template_files TO authenticated;
CREATE POLICY template_files_read ON public.email_template_files FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY template_files_insert ON public.email_template_files FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY template_files_update ON public.email_template_files FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member')) WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY template_files_delete ON public.email_template_files FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));

-- 2. Contacts on a trial, shaped like client_spocs. Trials are shared for editing by every member and admin.
CREATE TABLE public.trial_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trial_account_id uuid NOT NULL REFERENCES public.trial_accounts(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text,
  department text,
  phone text CHECK (phone IS NULL OR length(phone) <= 40),
  notes text,
  sort_order int DEFAULT 0,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX trial_contacts_trial ON public.trial_contacts (trial_account_id);
ALTER TABLE public.trial_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trial_contacts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trial_contacts TO authenticated;
CREATE POLICY workspace_read ON public.trial_contacts FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY trial_contacts_insert ON public.trial_contacts FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY trial_contacts_update ON public.trial_contacts FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member')) WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY trial_contacts_delete ON public.trial_contacts FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE TRIGGER audit_trial_contacts AFTER INSERT OR UPDATE OR DELETE ON public.trial_contacts FOR EACH ROW EXECUTE FUNCTION private.audit_row('trials', 'trial contact', 'name');

-- 3. One row per email sent from the app. Written by the server only.
CREATE TABLE public.sent_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  trial_id uuid REFERENCES public.trial_accounts(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  sender_email text NOT NULL,
  to_name text,
  to_email text NOT NULL,
  subject text NOT NULL,
  body_html text NOT NULL,
  template_id uuid REFERENCES public.email_templates(id) ON DELETE SET NULL,
  template_name text,
  attachment_names text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  error text,
  gmail_message_id text,
  hubspot_email_id text,
  hubspot_status text CHECK (hubspot_status IS NULL OR hubspot_status IN ('logged', 'failed', 'not_linked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CHECK ((client_id IS NULL) <> (trial_id IS NULL))
);
CREATE INDEX sent_emails_client ON public.sent_emails (client_id, created_at DESC);
CREATE INDEX sent_emails_trial ON public.sent_emails (trial_id, created_at DESC);
ALTER TABLE public.sent_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sent_emails FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.sent_emails TO authenticated;
CREATE POLICY sent_emails_read ON public.sent_emails FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));

-- 4. Each user's Gmail connection. The refresh token is sealed; nobody signed in can read this table.
CREATE TABLE public.gmail_connections (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  google_email text NOT NULL,
  refresh_token_sealed text NOT NULL,
  connected_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gmail_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gmail_connections FROM PUBLIC, anon, authenticated;

-- 5. Private bucket for template attachments, reached only through the server (no user policies).
DO $storage$
BEGIN
  -- Plain PostgreSQL (the regression suite) has no Supabase Storage schema.
  IF to_regclass('storage.buckets') IS NULL THEN RETURN; END IF;
  INSERT INTO storage.buckets (id, name, public, file_size_limit)
  VALUES ('email-files', 'email-files', false, 26214400)
  ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit;
END
$storage$;

COMMIT;
