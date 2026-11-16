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

-- Only the service role may set the HubSpot sync markers; anything a user inserts is cleared.
CREATE OR REPLACE FUNCTION private.clear_hubspot_markers()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'service_role' THEN
    NEW.hubspot_note_id := NULL;
    NEW.hubspot_sending_at := NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.clear_hubspot_markers() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS clear_hubspot_markers ON public.client_notes;
CREATE TRIGGER clear_hubspot_markers BEFORE INSERT ON public.client_notes FOR EACH ROW EXECUTE FUNCTION private.clear_hubspot_markers();

-- The push claims and saves each note with marker-only updates; those are bookkeeping, not changes worth an audit row.
CREATE OR REPLACE FUNCTION private.audit_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  area text := TG_ARGV[0];
  record_type text := TG_ARGV[1];
  label_field text := TG_ARGV[2];
  old_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  new_row jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  row_data jsonb := COALESCE(new_row, old_row);
  action text := CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END;
  target_client uuid;
  label text;
  diff jsonb;
  actor uuid := auth.uid();
BEGIN
  target_client := CASE WHEN TG_TABLE_NAME = 'clients' THEN (row_data->>'id')::uuid ELSE (row_data->>'client_id')::uuid END;
  -- Rows removed along with their client or trial belong to that delete.
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME <> 'clients' AND (
    (target_client IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.clients c WHERE c.id = target_client))
    OR (row_data->>'trial_account_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.trial_accounts t WHERE t.id = (row_data->>'trial_account_id')::uuid))
  ) THEN RETURN NULL; END IF;
  -- A new client's plan, scope and contacts are part of its creation entry.
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME <> 'clients' AND target_client IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.audit_log a WHERE a.tx = txid_current() AND a.action = 'create' AND a.record_type = 'client' AND a.client_id = target_client
  ) THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(n.key, jsonb_build_array(private.audit_value(record_type, n.key, o.value), private.audit_value(record_type, n.key, n.value)))
      INTO diff
      FROM jsonb_each(new_row) n JOIN jsonb_each(old_row) o USING (key)
      WHERE n.value IS DISTINCT FROM o.value AND n.key NOT IN ('updated_at', 'last_activity_at', 'hubspot_note_id', 'hubspot_sending_at');
    IF diff IS NULL THEN RETURN NULL; END IF;
  END IF;
  label := CASE
    WHEN record_type = 'note' THEN CASE WHEN (row_data->>'is_personal')::boolean THEN 'Personal note' ELSE 'Note' END
    WHEN label_field IS NOT NULL THEN left(row_data->>label_field, 200)
  END;
  INSERT INTO public.audit_log (actor_id, actor_name, action, area, record_type, record_id, record_label, client_id, client_name, changes)
  VALUES (
    actor,
    (SELECT COALESCE(NULLIF(p.full_name, ''), p.email) FROM public.profiles p WHERE p.id = actor),
    action, area, record_type, COALESCE(row_data->>'id', row_data->>'client_id'), label, target_client,
    CASE WHEN TG_TABLE_NAME = 'clients' THEN row_data->>'name' ELSE (SELECT c.name FROM public.clients c WHERE c.id = target_client) END,
    diff
  );
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.audit_row() FROM PUBLIC, anon, authenticated;

COMMIT;
