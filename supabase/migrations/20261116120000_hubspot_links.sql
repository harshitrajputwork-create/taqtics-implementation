-- HubSpot links: deal id per client/trial, note sync markers, owner id per config option.
-- hubspot_note_id / hubspot_sending_at are written by the service role only (no authenticated UPDATE grant on client_notes beyond deadline_done).
BEGIN;

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS hubspot_deal_id text CHECK (hubspot_deal_id IS NULL OR hubspot_deal_id ~ '^[0-9]{1,20}$'),
  ADD COLUMN IF NOT EXISTS hubspot_auto_match boolean NOT NULL DEFAULT true;
ALTER TABLE public.trial_accounts
  ADD COLUMN IF NOT EXISTS hubspot_deal_id text CHECK (hubspot_deal_id IS NULL OR hubspot_deal_id ~ '^[0-9]{1,20}$'),
  ADD COLUMN IF NOT EXISTS hubspot_auto_match boolean NOT NULL DEFAULT true;
ALTER TABLE public.client_notes
  ADD COLUMN IF NOT EXISTS hubspot_note_id text,
  ADD COLUMN IF NOT EXISTS hubspot_sending_at timestamptz;
ALTER TABLE public.config_options
  ADD COLUMN IF NOT EXISTS hubspot_owner_id text CHECK (hubspot_owner_id IS NULL OR hubspot_owner_id ~ '^[0-9]{1,20}$');

-- Linking sets the deal; unlinking (NULL) also stops auto-matching from re-linking it.
CREATE OR REPLACE FUNCTION public.set_hubspot_deal(p_kind text, p_id uuid, p_deal_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (SELECT private.workspace_role()) IS DISTINCT FROM 'admin' AND (SELECT private.workspace_role()) IS DISTINCT FROM 'member' THEN
    RAISE EXCEPTION 'Only workspace members can link HubSpot deals.';
  END IF;
  IF p_kind = 'client' THEN
    UPDATE public.clients SET hubspot_deal_id = p_deal_id, hubspot_auto_match = (p_deal_id IS NOT NULL) WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;
  ELSIF p_kind = 'trial' THEN
    UPDATE public.trial_accounts SET hubspot_deal_id = p_deal_id, hubspot_auto_match = (p_deal_id IS NOT NULL) WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;
  ELSE
    RAISE EXCEPTION 'Unknown account type.';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_hubspot_deal(text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_hubspot_deal(text, uuid, text) TO authenticated;

COMMIT;
