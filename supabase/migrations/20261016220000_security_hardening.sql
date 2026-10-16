-- Security hardening for direct Data API writes. The app already behaves this
-- way; these rules make the database enforce it for every caller.

-- 1. Day ranges are short labels such as "D2–D5". The cap keeps a stored value
-- from stalling every page that reads the plan.
ALTER TABLE public.plan_steps ADD CONSTRAINT plan_steps_day_range_length CHECK (length(ideated_day_range) <= 30);

-- 2. Demo tenant passwords move to their own table, readable only by members and
-- admins. Visitors (any uninvited @taqtics.co sign-in) can still read trials.
CREATE TABLE public.trial_credentials (
  trial_account_id uuid PRIMARY KEY REFERENCES public.trial_accounts(id) ON DELETE CASCADE,
  credentials jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (CASE WHEN jsonb_typeof(credentials) = 'array' THEN jsonb_array_length(credentials) <= 500 ELSE false END),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.trial_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trial_credentials FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.trial_credentials TO authenticated;
CREATE POLICY member_read ON public.trial_credentials FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IN ('admin','member'));
CREATE POLICY member_insert ON public.trial_credentials FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) IN ('admin','member'));
CREATE POLICY member_update ON public.trial_credentials FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin','member')) WITH CHECK ((SELECT private.workspace_role()) IN ('admin','member'));

-- Nothing is lost: a malformed old value is kept, wrapped in a list the page skips.
INSERT INTO public.trial_credentials (trial_account_id, credentials)
SELECT id, CASE WHEN jsonb_typeof(demo_credentials) = 'array' THEN demo_credentials ELSE jsonb_build_array(demo_credentials) END
FROM public.trial_accounts
WHERE demo_credentials IS NOT NULL AND demo_credentials NOT IN ('[]'::jsonb, 'null'::jsonb);
-- trial_accounts is read with select('*'), so the old column must go, not just lose its grant.
ALTER TABLE public.trial_accounts DROP COLUMN demo_credentials;
-- Credential edits stay in the audit log (values are only marked as changed).
CREATE TRIGGER audit_trial_credentials AFTER INSERT OR UPDATE OR DELETE ON public.trial_credentials FOR EACH ROW EXECUTE FUNCTION private.audit_row('trials', 'demo logins', NULL);

-- 3. Clients are created only by create_implementation_with_cof_workflow, which
-- turns this transaction-local flag on around the insert. A direct REST insert
-- would skip the signed COF and switch every delivery gate off.
CREATE OR REPLACE FUNCTION private.require_cof_workflow_create()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND current_setting('app.cof_workflow_create', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Create clients from a signed COF in the app.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.require_cof_workflow_create() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER require_cof_workflow_create BEFORE INSERT ON public.clients FOR EACH ROW EXECUTE FUNCTION private.require_cof_workflow_create();

CREATE OR REPLACE FUNCTION public.create_implementation_with_cof_workflow(client_fields jsonb, from_trial uuid DEFAULT NULL, fallback_steps jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE created_id uuid;
BEGIN
  PERFORM private.validate_delivery_conditions(client_fields->'cof_scope'->'scope'->'conditions', client_fields->'cof_scope'->'source'->>'excerpt');
  PERFORM set_config('app.cof_workflow_create', 'on', true);
  created_id := private.create_implementation_from_signed_cof(jsonb_set(client_fields, '{kickoff_date}', 'null'::jsonb), from_trial, fallback_steps);
  PERFORM set_config('app.cof_workflow_create', 'off', true);
  PERFORM private.validate_workflow_plan(created_id);
  RETURN created_id;
END $$;

-- 4. Only the creation RPC links a trial to a client (guard_trial_update covers
-- updates). A new trial cannot start converted or be assigned to someone else
-- except by an admin.
CREATE OR REPLACE FUNCTION private.guard_trial_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.converted_client_id IS NOT NULL OR NEW.status = 'Converted' THEN
    RAISE EXCEPTION 'Use Convert to implementation to link this trial to a client.';
  END IF;
  IF NEW.owner_id IS NOT NULL AND NEW.owner_id <> auth.uid() AND private.workspace_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only an admin can create a trial for another owner.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_trial_insert() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_trial_insert BEFORE INSERT ON public.trial_accounts FOR EACH ROW EXECUTE FUNCTION private.guard_trial_insert();

-- 5. Notes, deviation entries and Activity show who wrote them. The database sets
-- the author, name and time from the signed-in user instead of trusting the request.
CREATE OR REPLACE FUNCTION private.stamp_author()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); actor_name text;
BEGIN
  IF actor IS NULL THEN RETURN NEW; END IF;
  SELECT COALESCE(NULLIF(p.full_name, ''), p.email) INTO actor_name FROM public.profiles p WHERE p.id = actor;
  NEW.created_at := now();
  IF TG_TABLE_NAME = 'activity_log' THEN
    NEW.user_id := actor; NEW.user_name := actor_name;
  ELSE
    NEW.author_id := actor;
    IF TG_TABLE_NAME = 'client_notes' THEN NEW.author_name := actor_name; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.stamp_author() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER stamp_author BEFORE INSERT ON public.client_notes FOR EACH ROW EXECUTE FUNCTION private.stamp_author();
CREATE TRIGGER stamp_author BEFORE INSERT ON public.deviation_log FOR EACH ROW EXECUTE FUNCTION private.stamp_author();
CREATE TRIGGER stamp_author BEFORE INSERT ON public.activity_log FOR EACH ROW EXECUTE FUNCTION private.stamp_author();

-- Client owners keep managing their own deviation entries; only admins change other people's.
DROP POLICY client_owner_update ON public.deviation_log;
DROP POLICY client_owner_delete ON public.deviation_log;
CREATE POLICY author_update ON public.deviation_log FOR UPDATE TO authenticated
  USING (private.can_edit_client(client_id) AND (author_id = (SELECT auth.uid()) OR (SELECT private.workspace_role()) = 'admin'))
  WITH CHECK (private.can_edit_client(client_id) AND (author_id = (SELECT auth.uid()) OR (SELECT private.workspace_role()) = 'admin'));
CREATE POLICY author_delete ON public.deviation_log FOR DELETE TO authenticated
  USING (private.can_edit_client(client_id) AND (author_id = (SELECT auth.uid()) OR (SELECT private.workspace_role()) = 'admin'));

-- 6. A task stays with its client. Moving one into a signed-scope client would skip
-- the scope-reference, fee-receipt and Go-Live checks that run on insert.
CREATE OR REPLACE FUNCTION private.plan_delivery_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE target uuid; scope_data jsonb; delivery public.client_delivery; ref text; has_report boolean;
BEGIN
  IF TG_OP='UPDATE' AND NEW.client_id IS DISTINCT FROM OLD.client_id THEN RAISE EXCEPTION 'Tasks cannot be moved to another client.'; END IF;
  target:=CASE WHEN TG_OP='DELETE' THEN OLD.client_id ELSE NEW.client_id END;
  -- Deleting the client removes its tasks too; only single-task deletes are restricted.
  IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM public.clients WHERE id=target) THEN RETURN OLD; END IF;
  PERFORM 1 FROM public.clients WHERE id=target FOR UPDATE;
  SELECT scope INTO scope_data FROM public.client_scope WHERE client_id=target;
  IF NOT FOUND THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
  SELECT EXISTS(SELECT 1 FROM public.go_live_reports WHERE client_id=target) INTO has_report;
  IF TG_OP='DELETE' THEN
    IF has_report THEN RAISE EXCEPTION 'The Go-Live Report has finalized the onboarding plan.'; END IF;
    IF cardinality(OLD.scope_item_ids)>0 THEN RAISE EXCEPTION 'Tasks for the signed scope cannot be deleted. Record unfinished work in the Go-Live Report.'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' AND NEW.scope_item_ids IS DISTINCT FROM OLD.scope_item_ids THEN RAISE EXCEPTION 'Signed scope references on a task cannot change.'; END IF;
  IF TG_OP='INSERT' THEN
    FOREACH ref IN ARRAY NEW.scope_item_ids LOOP
      IF ref IN ('kickoff','client-inputs','training','validation','rollout','go-live-report','handover') THEN CONTINUE; END IF;
      IF ref LIKE 'item:%' AND EXISTS(SELECT 1 FROM jsonb_array_elements(scope_data->'items') WHERE value->>'id'=substr(ref,6) AND value->'included'='true'::jsonb) THEN CONTINUE; END IF;
      RAISE EXCEPTION 'Task reference % is not in the signed COF. Record extra work as a change request.',ref;
    END LOOP;
  END IF;
  IF has_report AND (TG_OP='INSERT' OR NEW.step_name IS DISTINCT FROM OLD.step_name OR NEW.description IS DISTINCT FROM OLD.description OR NEW.ideated_day_range IS DISTINCT FROM OLD.ideated_day_range OR NEW.step_order IS DISTINCT FROM OLD.step_order OR ((NEW.status IS DISTINCT FROM OLD.status OR NEW.real_date_completed IS DISTINCT FROM OLD.real_date_completed) AND NOT (NEW.status='done' AND NEW.scope_item_ids && ARRAY['go-live-report','handover']))) THEN RAISE EXCEPTION 'The Go-Live Report has finalized the onboarding plan.'; END IF;
  SELECT * INTO delivery FROM public.client_delivery WHERE client_id=target;
  IF NEW.status<>'not_started' AND (TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.real_date_completed IS DISTINCT FROM OLD.real_date_completed) THEN
    IF delivery.fee_received_on IS NULL THEN RAISE EXCEPTION 'Record the onboarding fee receipt before starting work.'; END IF;
    IF NEW.status='done' AND (NEW.real_date_completed IS NULL OR NEW.real_date_completed<delivery.fee_received_on OR NEW.real_date_completed>(now() AT TIME ZONE 'UTC')::date) THEN RAISE EXCEPTION 'Enter a completion date on or after fee receipt that is not in the future.'; END IF;
    IF NEW.status='done' AND (NEW.scope_item_ids && ARRAY['go-live-report','handover'] OR NOT EXISTS(SELECT 1 FROM public.plan_steps WHERE client_id=target AND id<>NEW.id AND status<>'done')) AND NOT has_report THEN RAISE EXCEPTION 'Save the Go-Live Report before completing onboarding.'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- 7. Activity is visible to visitors, so fee entries keep only the receipt date;
-- the payment reference stays in the member-only client_delivery record.
UPDATE public.activity_log SET detail = split_part(detail, ' · ', 1)
WHERE action = 'recorded fee receipt' AND strpos(detail, ' · ') > 0;

-- 8. Only the app server stores signed COF files, with the service-role key and only
-- after hashing the bytes against the recorded SHA-256. No signed-in user can write to
-- the bucket, so nobody can put different bytes under a client's recorded file name.
DO $storage$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN RETURN; END IF;
  EXECUTE 'DROP POLICY IF EXISTS signed_cof_insert ON storage.objects';
END
$storage$;
DROP FUNCTION IF EXISTS private.signed_cof_path_allowed(text);
