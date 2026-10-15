-- Workspace audit log. Database triggers record every add, change and delete
-- on the main tables, plus sign-ins, so the log is complete whichever screen
-- or RPC made the change. Only admins can read it; nobody can edit or delete
-- entries, and entries outlive the records they describe (no foreign keys).
CREATE TABLE public.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  actor_name text,
  action text NOT NULL CHECK (action IN ('create', 'update', 'delete', 'sign_in')),
  area text NOT NULL,
  record_type text NOT NULL,
  record_id text,
  record_label text,
  client_id uuid,
  client_name text,
  changes jsonb,
  tx bigint NOT NULL DEFAULT txid_current()
);
CREATE INDEX audit_log_recent ON public.audit_log (occurred_at DESC, id DESC);
CREATE INDEX audit_log_action ON public.audit_log (action, occurred_at DESC);
CREATE INDEX audit_log_client ON public.audit_log (client_id);
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.audit_log TO authenticated;
CREATE POLICY audit_log_admin_read ON public.audit_log FOR SELECT TO authenticated
  USING ((SELECT private.workspace_role()) = 'admin');

-- Field values are shortened; free-text notes and large documents are only
-- marked as changed, so private note text never reaches the log.
CREATE OR REPLACE FUNCTION private.audit_value(record_type text, field text, value jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN (record_type = 'note' AND field IN ('content', 'spoke_with')) OR jsonb_typeof(value) IN ('object', 'array') THEN to_jsonb('(changed)'::text)
    WHEN jsonb_typeof(value) = 'string' AND length(value #>> '{}') > 200 THEN to_jsonb(left(value #>> '{}', 200) || '…')
    ELSE value END
$$;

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
      WHERE n.value IS DISTINCT FROM o.value AND n.key NOT IN ('updated_at', 'last_activity_at');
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

-- area, record type, field used as the entry's label
CREATE TRIGGER audit_clients AFTER INSERT OR UPDATE OR DELETE ON public.clients FOR EACH ROW EXECUTE FUNCTION private.audit_row('clients', 'client', 'name');
CREATE TRIGGER audit_plan_steps AFTER INSERT OR UPDATE OR DELETE ON public.plan_steps FOR EACH ROW EXECUTE FUNCTION private.audit_row('plan', 'task', 'step_name');
CREATE TRIGGER audit_client_scope AFTER INSERT OR UPDATE OR DELETE ON public.client_scope FOR EACH ROW EXECUTE FUNCTION private.audit_row('clients', 'signed COF scope', NULL);
CREATE TRIGGER audit_client_delivery AFTER INSERT OR UPDATE OR DELETE ON public.client_delivery FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'fee receipt', 'fee_reference');
CREATE TRIGGER audit_client_dependencies AFTER INSERT OR UPDATE OR DELETE ON public.client_dependencies FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'client input', 'label');
CREATE TRIGGER audit_go_live_reports AFTER INSERT OR UPDATE OR DELETE ON public.go_live_reports FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'Go-Live Report', NULL);
CREATE TRIGGER audit_deviation_log AFTER INSERT OR UPDATE OR DELETE ON public.deviation_log FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'deviation', 'note');
CREATE TRIGGER audit_rollout AFTER INSERT OR UPDATE OR DELETE ON public.rollout_confirmations FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'rollout date', 'confirmed_date');
CREATE TRIGGER audit_client_spocs AFTER INSERT OR UPDATE OR DELETE ON public.client_spocs FOR EACH ROW EXECUTE FUNCTION private.audit_row('clients', 'client contact', 'name');
CREATE TRIGGER audit_client_notes AFTER INSERT OR UPDATE OR DELETE ON public.client_notes FOR EACH ROW EXECUTE FUNCTION private.audit_row('notes', 'note', NULL);
CREATE TRIGGER audit_trial_accounts AFTER INSERT OR UPDATE OR DELETE ON public.trial_accounts FOR EACH ROW EXECUTE FUNCTION private.audit_row('trials', 'trial', 'name');
CREATE TRIGGER audit_profiles AFTER INSERT OR UPDATE OR DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.audit_row('team', 'member', 'email');
CREATE TRIGGER audit_invitations AFTER INSERT OR UPDATE OR DELETE ON public.invitations FOR EACH ROW EXECUTE FUNCTION private.audit_row('team', 'invitation', 'email');
CREATE TRIGGER audit_config_options AFTER INSERT OR UPDATE OR DELETE ON public.config_options FOR EACH ROW EXECUTE FUNCTION private.audit_row('settings', 'dropdown option', 'label');
CREATE TRIGGER audit_step_templates AFTER INSERT OR UPDATE OR DELETE ON public.step_templates FOR EACH ROW EXECUTE FUNCTION private.audit_row('settings', 'default plan step', 'step_name');
CREATE TRIGGER audit_use_cases AFTER INSERT OR UPDATE OR DELETE ON public.use_cases FOR EACH ROW EXECUTE FUNCTION private.audit_row('settings', 'use case', 'title');

-- Sign-ins. An audit failure must never block signing in.
CREATE OR REPLACE FUNCTION private.audit_sign_in()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.last_sign_in_at IS DISTINCT FROM OLD.last_sign_in_at AND NEW.last_sign_in_at IS NOT NULL THEN
    BEGIN
      INSERT INTO public.audit_log (actor_id, actor_name, action, area, record_type, record_id, record_label)
      VALUES (NEW.id, COALESCE((SELECT NULLIF(p.full_name, '') FROM public.profiles p WHERE p.id = NEW.id), NEW.email), 'sign_in', 'team', 'sign-in', NEW.id::text, NEW.email);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.audit_sign_in() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER audit_sign_in AFTER UPDATE OF last_sign_in_at ON auth.users FOR EACH ROW EXECUTE FUNCTION private.audit_sign_in();
