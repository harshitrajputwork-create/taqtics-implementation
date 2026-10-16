-- Admins can delete a client that has a signed COF. Its tasks are removed with
-- it; deleting an individual signed-scope task on its own is still refused.
CREATE OR REPLACE FUNCTION private.plan_delivery_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE target uuid; scope_data jsonb; delivery public.client_delivery; ref text; has_report boolean;
BEGIN
  IF TG_OP='UPDATE' AND NEW.client_id IS DISTINCT FROM OLD.client_id AND EXISTS(SELECT 1 FROM public.client_scope WHERE client_id=OLD.client_id) THEN RAISE EXCEPTION 'Signed scope tasks cannot be moved to another client.'; END IF;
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
