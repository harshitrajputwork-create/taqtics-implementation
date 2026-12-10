-- Each free trial and implementation account can name its Slack thread (the prospect's thread in
-- #free_trials, for example). @mentions in the account's notes are then posted there, so everyone
-- in the thread is looped in. Stored as the message link Slack's "Copy link" gives.
BEGIN;

ALTER TABLE public.trial_accounts
  ADD COLUMN slack_thread_url text
  CONSTRAINT trial_accounts_slack_thread_url CHECK (slack_thread_url IS NULL OR slack_thread_url ~ '^https://[a-z0-9-]+\.slack\.com/archives/[CG][A-Z0-9]{6,20}/p[0-9]{16}$');
ALTER TABLE public.clients
  ADD COLUMN slack_thread_url text
  CONSTRAINT clients_slack_thread_url CHECK (slack_thread_url IS NULL OR slack_thread_url ~ '^https://[a-z0-9-]+\.slack\.com/archives/[CG][A-Z0-9]{6,20}/p[0-9]{16}$');

-- Any member or admin can link or unlink the thread, whoever owns the account.
CREATE OR REPLACE FUNCTION public.set_slack_thread(p_kind text, p_id uuid, p_url text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE url text := NULLIF(btrim(COALESCE(p_url, '')), '');
BEGIN
  IF (SELECT private.workspace_role()) IS DISTINCT FROM 'admin' AND (SELECT private.workspace_role()) IS DISTINCT FROM 'member' THEN
    RAISE EXCEPTION 'Only workspace members can link a Slack thread.';
  END IF;
  IF p_kind = 'client' THEN
    UPDATE public.clients SET slack_thread_url = url WHERE id = p_id;
  ELSIF p_kind = 'trial' THEN
    UPDATE public.trial_accounts SET slack_thread_url = url WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'Unknown account type.';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_slack_thread(text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_slack_thread(text, uuid, text) TO authenticated;


-- Replies in a linked Slack thread are copied into the account's notes. Each keeps the Slack message
-- it came from (channel/ts), so a retry or an edit finds it. Someone without a tracker login can
-- still reply in Slack: their note has no author_id, only their Slack name.
ALTER TABLE public.client_notes
  ADD COLUMN slack_message text CONSTRAINT client_notes_slack_message CHECK (slack_message IS NULL OR slack_message ~ '^[CG][A-Z0-9]{6,20}/[0-9]{10}\.[0-9]{6}$'),
  ADD COLUMN slack_url text CONSTRAINT client_notes_slack_url CHECK (slack_url IS NULL OR slack_url ~ '^https://[a-z0-9-]+\.slack\.com/archives/'),
  ALTER COLUMN author_id DROP NOT NULL,
  ADD CONSTRAINT client_notes_author_or_slack CHECK (author_id IS NOT NULL OR slack_message IS NOT NULL);
CREATE UNIQUE INDEX client_notes_slack_message_key ON public.client_notes (slack_message) WHERE slack_message IS NOT NULL;
-- Only the Slack sync (service key, no signed-in user) says a note came from Slack.
CREATE OR REPLACE FUNCTION private.clear_slack_source()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN NEW.slack_message := NULL; NEW.slack_url := NULL; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.clear_slack_source() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER clear_slack_source BEFORE INSERT ON public.client_notes FOR EACH ROW EXECUTE FUNCTION private.clear_slack_source();

COMMIT;
