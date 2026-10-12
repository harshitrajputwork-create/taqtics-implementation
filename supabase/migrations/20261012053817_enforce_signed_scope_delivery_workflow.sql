BEGIN;

CREATE TABLE public.client_delivery (
  client_id uuid PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  conditions jsonb NOT NULL,
  conditions_reviewed_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  conditions_reviewed_at timestamptz NOT NULL DEFAULT now(),
  fee_received_on date,
  fee_reference text,
  fee_recorded_by uuid REFERENCES public.profiles(id),
  fee_recorded_at timestamptz
);
CREATE TABLE public.client_dependencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  dependency_key text NOT NULL,
  label text NOT NULL,
  requested_on date,
  due_on date,
  received_on date,
  reference text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  UNIQUE(client_id, dependency_key)
);
CREATE TABLE public.go_live_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL UNIQUE REFERENCES public.clients(id) ON DELETE CASCADE,
  report jsonb NOT NULL,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.client_delivery ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.go_live_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_delivery, public.client_dependencies, public.go_live_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.client_delivery, public.client_dependencies, public.go_live_reports TO authenticated;
GRANT INSERT(client_id, conditions), UPDATE(fee_received_on, fee_reference) ON public.client_delivery TO authenticated;
GRANT INSERT(client_id, dependency_key, label), UPDATE(requested_on, due_on, received_on, reference, notes) ON public.client_dependencies TO authenticated;
GRANT INSERT(client_id, report) ON public.go_live_reports TO authenticated;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['client_delivery','client_dependencies','go_live_reports'] LOOP
    EXECUTE format('CREATE POLICY member_read ON public.%I FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IN (''member'',''admin''))',t);
    EXECUTE format('CREATE POLICY owner_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (private.can_edit_client(client_id))',t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['client_delivery','client_dependencies'] LOOP
    EXECUTE format('CREATE POLICY owner_update ON public.%I FOR UPDATE TO authenticated USING (private.can_edit_client(client_id)) WITH CHECK (private.can_edit_client(client_id))',t);
  END LOOP;
END $$;

-- Clause text must be copied from the retained COF excerpt. Unknown or altered
-- terms remain blocked for a separate review rather than acquiring defaults.
CREATE FUNCTION private.normalize_cof_clause(value text)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT regexp_replace(regexp_replace(lower(btrim(regexp_replace(translate(COALESCE(value,''),'‘’‐‑–—',E'\'\'----'),'[[:space:]]+',' ','g'))),'\yimplementation\y','onboarding','g'),'\.$','');
$$;
CREATE FUNCTION private.validate_delivery_conditions(terms jsonb, excerpt text)
RETURNS void LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE k text; clause text; normalized text := private.normalize_cof_clause(excerpt); section text; expected_section text; fee_line text; template jsonb := jsonb_build_object(
 'fee','Works begin on the day the onboarding fee is received',
 'dependencies','The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer nominations and device access when Taqtics asks for them.',
 'lateSubmissions','Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period is completed later under the Client''s monthly Professional Support hours. This does not extend the Onboarding Period.',
 'exclusions','Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch, hardware or network setup, and languages not listed above.',
 'goLiveReport','At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured. The Subscription Term starts as set out in the COF.',
 'changeControl','The quantities above are the agreed scope. Additional items or quantities are handled through a Change Request (CRF) or Professional Services.');
BEGIN
  IF jsonb_typeof(terms) IS DISTINCT FROM 'object' OR terms->'version' IS DISTINCT FROM '1'::jsonb
    OR terms->'feeBeforeKickoff' IS DISTINCT FROM 'true'::jsonb OR terms->'startOnFeeReceipt' IS DISTINCT FROM 'true'::jsonb
    OR terms->>'lateSubmissionPolicy' IS DISTINCT FROM 'professional_support_no_extension'
    OR terms->'goLiveReportRequired' IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'Review the signed COF delivery conditions before starting implementation.';
  END IF;
  IF terms->'dependencies' IS DISTINCT FROM '[{"id":"client-spoc","label":"Client SPOC"},{"id":"source-material","label":"Source material (SOPs, checklists and audit formats)"},{"id":"user-details","label":"User details"},{"id":"trainer-nominations","label":"Trainer nominations"},{"id":"device-access","label":"Device access"}]'::jsonb
    OR terms->'exclusions' IS DISTINCT FROM '["On-site visits","Custom development","Integrations","Writing SOP or checklist content from scratch","Hardware or network setup","Languages not listed in the signed scope"]'::jsonb
    OR jsonb_typeof(terms->'clauses') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'The complete signed COF dependencies, exclusions and clauses are required.'; END IF;
  FOREACH k IN ARRAY ARRAY['fee','dependencies','lateSubmissions','exclusions','goLiveReport','changeControl'] LOOP
    clause := terms->'clauses'->>k;
    IF jsonb_typeof(terms->'clauses'->k) IS DISTINCT FROM 'string' OR private.normalize_cof_clause(clause) IS DISTINCT FROM private.normalize_cof_clause(template->>k) THEN RAISE EXCEPTION 'The % clause is missing or differs from the supported signed COF terms.',k; END IF;
  END LOOP;
  IF (SELECT count(*) FROM regexp_split_to_table(replace(COALESCE(excerpt,''),E'\r',''),E'\n') l WHERE btrim(l) ~* '^Start(\t| {2,}| *: *)')<>1 THEN RAISE EXCEPTION 'The signed COF must contain one supported Start condition.'; END IF;
  SELECT regexp_replace(btrim(l),'^Start(\t| {2,}| *: *)','','i') INTO fee_line FROM regexp_split_to_table(replace(excerpt,E'\r',''),E'\n') l WHERE btrim(l) ~* '^Start(\t| {2,}| *: *)';
  IF private.normalize_cof_clause(fee_line)<>private.normalize_cof_clause(template->>'fee') OR array_length(regexp_split_to_array(normalized,'how onboarding works'),1)<>2 THEN RAISE EXCEPTION 'The signed COF start or delivery section requires review.'; END IF;
  section:=btrim(regexp_replace(split_part(normalized,'how onboarding works',2),'[[:space:]]*(?:7[.)]?[[:space:]]*)?signatures.*$','','i'));
  section:=regexp_replace(section,'([1-6])\)','\1.','g');
  expected_section:='1. '||(template->>'changeControl')||' 2. '||(template->>'dependencies')||' 3. '||(template->>'lateSubmissions')||' 4. '||(template->>'exclusions')||' 5. '||(template->>'goLiveReport')||' 6. This document records scope only. It does not change the COF, MSA or Terms.';
  IF private.normalize_cof_clause(section)<>private.normalize_cof_clause(expected_section) THEN RAISE EXCEPTION 'Additional, missing or modified delivery clauses need review before this signed COF workflow can be used.'; END IF;
END $$;

CREATE FUNCTION private.delivery_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE snapshot public.client_scope; signed_on date; existing_kickoff date;
BEGIN
  PERFORM 1 FROM public.clients WHERE id=NEW.client_id FOR UPDATE;
  SELECT * INTO snapshot FROM public.client_scope WHERE client_id=NEW.client_id;
  IF NOT FOUND OR snapshot.source->'agreement'->>'status' IS DISTINCT FROM 'signed' THEN RAISE EXCEPTION 'Record a signed COF before enabling its delivery workflow.'; END IF;
  IF NOT COALESCE(private.can_edit_client(NEW.client_id),false) THEN RAISE EXCEPTION 'Only the client owner or an admin can update delivery.'; END IF;
  IF TG_OP='INSERT' THEN
    PERFORM private.validate_delivery_conditions(NEW.conditions,snapshot.source->>'excerpt');
    IF snapshot.scope ? 'conditions' AND NEW.conditions IS DISTINCT FROM snapshot.scope->'conditions' THEN RAISE EXCEPTION 'Delivery conditions must match the signed scope.'; END IF;
    NEW.conditions_reviewed_by:=auth.uid(); NEW.conditions_reviewed_at:=now();
    NEW.fee_received_on:=NULL; NEW.fee_reference:=NULL; NEW.fee_recorded_by:=NULL; NEW.fee_recorded_at:=NULL;
  ELSE
    IF NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.conditions IS DISTINCT FROM OLD.conditions OR NEW.conditions_reviewed_by IS DISTINCT FROM OLD.conditions_reviewed_by OR NEW.conditions_reviewed_at IS DISTINCT FROM OLD.conditions_reviewed_at THEN RAISE EXCEPTION 'Reviewed delivery conditions are immutable.'; END IF;
    IF EXISTS(SELECT 1 FROM public.go_live_reports WHERE client_id=NEW.client_id) THEN RAISE EXCEPTION 'The Go-Live Report has finalized this implementation.'; END IF;
    IF OLD.fee_received_on IS NOT NULL AND (NEW.fee_received_on IS DISTINCT FROM OLD.fee_received_on OR NEW.fee_reference IS DISTINCT FROM OLD.fee_reference) THEN RAISE EXCEPTION 'Recorded fee receipt cannot be changed or removed.'; END IF;
    IF NEW.fee_received_on IS NULL OR NULLIF(btrim(NEW.fee_reference),'') IS NULL OR length(NEW.fee_reference)>2000 THEN RAISE EXCEPTION 'Enter the fee receipt date and payment reference.'; END IF;
    signed_on:=(snapshot.source->'agreement'->>'signedOn')::date;
    IF NEW.fee_received_on<signed_on OR NEW.fee_received_on>(now() AT TIME ZONE 'UTC')::date THEN RAISE EXCEPTION 'Fee receipt must be on or after signing and cannot be in the future.'; END IF;
    SELECT kickoff_date INTO existing_kickoff FROM public.clients WHERE id=NEW.client_id;
    IF NOT snapshot.scope ? 'conditions' AND existing_kickoff IS NOT NULL AND existing_kickoff IS DISTINCT FROM NEW.fee_received_on THEN RAISE EXCEPTION 'The fee receipt date must reconcile with the existing kickoff date; review the historical records before proceeding.'; END IF;
    IF OLD.fee_received_on IS NULL THEN NEW.fee_recorded_by:=auth.uid(); NEW.fee_recorded_at:=now(); END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER delivery_guard BEFORE INSERT OR UPDATE ON public.client_delivery FOR EACH ROW EXECUTE FUNCTION private.delivery_guard();

CREATE FUNCTION private.seed_delivery_dependents()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.client_dependencies(client_id,dependency_key,label)
    SELECT NEW.client_id,value->>'id',value->>'label' FROM jsonb_array_elements(NEW.conditions->'dependencies');
  IF EXISTS(SELECT 1 FROM public.client_scope WHERE client_id=NEW.client_id AND scope ? 'conditions') THEN UPDATE public.clients SET kickoff_date=NULL WHERE id=NEW.client_id; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER seed_delivery_dependents AFTER INSERT ON public.client_delivery FOR EACH ROW EXECUTE FUNCTION private.seed_delivery_dependents();
CREATE FUNCTION private.seed_cof_delivery()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.scope ? 'conditions' THEN INSERT INTO public.client_delivery(client_id,conditions) VALUES(NEW.client_id,NEW.scope->'conditions'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER seed_cof_delivery AFTER INSERT ON public.client_scope FOR EACH ROW EXECUTE FUNCTION private.seed_cof_delivery();

CREATE FUNCTION private.required_cof_dependencies(scope_data jsonb,refs text[])
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE required text[]:='{}'; item jsonb; key text;
BEGIN
  IF 'contacts'=ANY(refs) THEN required:=array_append(required,'dependency:client-spoc'); END IF;
  IF EXISTS(SELECT 1 FROM unnest(refs) r WHERE r LIKE 'module:%') THEN required:=required||ARRAY['dependency:source-material','dependency:device-access']; END IF;
  IF 'training'=ANY(refs) THEN required:=required||ARRAY['dependency:trainer-nominations','dependency:device-access']; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(scope_data->'volumes') WHERE private.cof_value_specified(value->>'quantity') LOOP
    key:=item->>'key';
    IF key=ANY(refs) OR ('volume:'||key)=ANY(refs) THEN
      IF key IN ('locations','corporateUsers','locationUsers') THEN required:=required||ARRAY['dependency:user-details','dependency:device-access'];
      ELSE required:=required||ARRAY['dependency:source-material','dependency:device-access']; END IF;
    END IF;
  END LOOP;
  RETURN ARRAY(SELECT DISTINCT r FROM unnest(required) r ORDER BY r);
END $$;

CREATE FUNCTION public.activate_cof_workflow(p_client_id uuid,p_conditions jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE scope_data jsonb; step public.plan_steps; extra text[]; total integer;
BEGIN
  IF NOT COALESCE(private.can_edit_client(p_client_id),false) THEN RAISE EXCEPTION 'Only the client owner or an admin can review delivery conditions.'; END IF;
  PERFORM 1 FROM public.clients WHERE id=p_client_id FOR UPDATE;
  SELECT scope INTO scope_data FROM public.client_scope WHERE client_id=p_client_id;
  INSERT INTO public.client_delivery(client_id,conditions) VALUES(p_client_id,p_conditions);
  FOR step IN SELECT * FROM public.plan_steps WHERE client_id=p_client_id LOOP
    extra:=ARRAY(SELECT r FROM unnest(private.required_cof_dependencies(scope_data,step.scope_item_ids)) r WHERE NOT r=ANY(step.scope_item_ids));
    IF cardinality(extra)>0 THEN UPDATE public.plan_steps SET scope_item_ids=step.scope_item_ids||extra WHERE id=step.id; END IF;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM public.plan_steps WHERE client_id=p_client_id AND 'go-live-report'=ANY(scope_item_ids)) THEN
    total:=(scope_data->>'implementationDays')::integer;
    INSERT INTO public.plan_steps(client_id,step_name,description,ideated_day_range,step_order,scope_item_ids)
      SELECT p_client_id,'Complete the Go-Live Report','Record delivered scope, outstanding work and the Professional Support handover.','D'||total,COALESCE(max(step_order),0)+1,ARRAY['go-live-report'] FROM public.plan_steps WHERE client_id=p_client_id;
  END IF;
  PERFORM private.validate_workflow_plan(p_client_id);
END $$;
CREATE FUNCTION public.record_implementation_fee(p_client_id uuid,p_received_on date,p_reference text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT COALESCE(private.can_edit_client(p_client_id),false) THEN RAISE EXCEPTION 'Only the client owner or an admin can record fee receipt.'; END IF;
  PERFORM 1 FROM public.clients WHERE id=p_client_id FOR UPDATE;
  UPDATE public.client_delivery SET fee_received_on=p_received_on,fee_reference=btrim(p_reference) WHERE client_id=p_client_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review the signed COF delivery conditions before recording payment.'; END IF;
  UPDATE public.clients SET kickoff_date=p_received_on WHERE id=p_client_id;
END $$;
CREATE FUNCTION private.anchor_fee_kickoff()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  UPDATE public.clients SET kickoff_date=NEW.fee_received_on WHERE id=NEW.client_id;
  RETURN NEW;
END $$;
CREATE TRIGGER anchor_fee_kickoff AFTER UPDATE OF fee_received_on ON public.client_delivery FOR EACH ROW EXECUTE FUNCTION private.anchor_fee_kickoff();

CREATE FUNCTION private.dependency_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE delivery public.client_delivery; cutoff date; expected_label text;
BEGIN
  PERFORM 1 FROM public.clients WHERE id=NEW.client_id FOR UPDATE;
  SELECT * INTO delivery FROM public.client_delivery WHERE client_id=NEW.client_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review the signed COF delivery conditions first.'; END IF;
  SELECT value->>'label' INTO expected_label FROM jsonb_array_elements(delivery.conditions->'dependencies') WHERE value->>'id'=NEW.dependency_key;
  IF expected_label IS NULL OR NEW.label IS DISTINCT FROM expected_label THEN RAISE EXCEPTION 'Dependencies must match the signed COF.'; END IF;
  IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.dependency_key IS DISTINCT FROM OLD.dependency_key OR NEW.label IS DISTINCT FROM OLD.label) THEN RAISE EXCEPTION 'Signed dependency references cannot change.'; END IF;
  IF TG_OP='UPDATE' AND OLD.received_on IS NOT NULL AND (NEW.received_on IS DISTINCT FROM OLD.received_on OR NEW.due_on IS DISTINCT FROM OLD.due_on OR NEW.requested_on IS DISTINCT FROM OLD.requested_on OR NEW.reference IS DISTINCT FROM OLD.reference) THEN RAISE EXCEPTION 'Received dependency evidence and dates are immutable.'; END IF;
  IF length(NEW.reference)>2000 OR length(NEW.notes)>5000 THEN RAISE EXCEPTION 'Dependency reference or notes are too long.'; END IF;
  IF NEW.requested_on IS NULL AND (NEW.due_on IS NOT NULL OR NEW.received_on IS NOT NULL) THEN RAISE EXCEPTION 'Record when this dependency was requested.'; END IF;
  IF NEW.requested_on>(now() AT TIME ZONE 'UTC')::date OR NEW.received_on>(now() AT TIME ZONE 'UTC')::date OR NEW.received_on<NEW.requested_on THEN RAISE EXCEPTION 'Dependency request and receipt dates must be valid past dates.'; END IF;
  IF NEW.requested_on IS NOT NULL THEN
    IF delivery.fee_received_on IS NULL THEN RAISE EXCEPTION 'Record fee receipt before requesting implementation inputs.'; END IF;
    SELECT delivery.fee_received_on+(scope->>'implementationDays')::integer-1 INTO cutoff FROM public.client_scope WHERE client_id=NEW.client_id;
    IF NEW.due_on IS NULL OR NEW.due_on<NEW.requested_on OR (NEW.requested_on<=cutoff AND NEW.due_on>cutoff) OR NEW.requested_on<delivery.fee_received_on THEN RAISE EXCEPTION 'Dependency due date must fall within the agreed implementation period; a later first request is tracked separately for Professional Support.'; END IF;
  END IF;
  IF NEW.received_on IS NOT NULL AND NULLIF(btrim(NEW.reference),'') IS NULL THEN RAISE EXCEPTION 'Add a reference to the received client input.'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER dependency_guard BEFORE INSERT OR UPDATE ON public.client_dependencies FOR EACH ROW EXECUTE FUNCTION private.dependency_guard();
CREATE FUNCTION public.save_client_dependency(p_client_id uuid,p_dependency_key text,p_requested_on date,p_due_on date,p_received_on date,p_reference text,p_notes text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT COALESCE(private.can_edit_client(p_client_id),false) THEN RAISE EXCEPTION 'Only the client owner or an admin can record client inputs.'; END IF;
  UPDATE public.client_dependencies SET requested_on=p_requested_on,due_on=p_due_on,received_on=p_received_on,reference=COALESCE(btrim(p_reference),''),notes=COALESCE(btrim(p_notes),'') WHERE client_id=p_client_id AND dependency_key=p_dependency_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'This dependency is not in the signed COF.'; END IF;
END $$;

CREATE FUNCTION private.client_delivery_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE delivery public.client_delivery; agreed_modules text[];
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.client_scope WHERE client_id=NEW.id) THEN RETURN NEW; END IF;
  SELECT array_agg(value->>'label') INTO agreed_modules FROM public.client_scope s, jsonb_array_elements(s.scope->'modules') WHERE s.client_id=NEW.id AND value->>'inScope'='yes';
  IF NEW.modules IS DISTINCT FROM OLD.modules AND NEW.modules IS DISTINCT FROM agreed_modules THEN RAISE EXCEPTION 'Client products must match the immutable signed COF scope.'; END IF;
  SELECT * INTO delivery FROM public.client_delivery WHERE client_id=NEW.id;
  IF NEW.kickoff_date IS DISTINCT FROM OLD.kickoff_date AND NEW.kickoff_date IS DISTINCT FROM delivery.fee_received_on THEN RAISE EXCEPTION 'Kickoff is fixed to the fee receipt date in the signed COF.'; END IF;
  IF (NEW.is_handed_over AND NOT COALESCE(OLD.is_handed_over,false)) OR (NEW.status='handed_over' AND OLD.status<>'handed_over') OR (NEW.status_override='handed_over' AND OLD.status_override IS DISTINCT FROM 'handed_over') OR (NEW.handover_date IS NOT NULL AND NEW.handover_date IS DISTINCT FROM OLD.handover_date) THEN
    IF delivery.fee_received_on IS NULL THEN RAISE EXCEPTION 'Record fee receipt before closing implementation.'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.go_live_reports WHERE client_id=NEW.id) THEN RAISE EXCEPTION 'Finalize the Go-Live Report before handing over this implementation.'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER client_delivery_gate BEFORE UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION private.client_delivery_gate();

CREATE FUNCTION private.rollout_delivery_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE receipt date;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.client_scope WHERE client_id=NEW.client_id) THEN RETURN NEW; END IF;
  PERFORM 1 FROM public.clients WHERE id=NEW.client_id FOR UPDATE;
  SELECT fee_received_on INTO receipt FROM public.client_delivery WHERE client_id=NEW.client_id;
  IF receipt IS NULL THEN RAISE EXCEPTION 'Record fee receipt before confirming rollout.'; END IF;
  IF NEW.confirmed_date<receipt OR NEW.confirmed_date>(now() AT TIME ZONE 'UTC')::date THEN RAISE EXCEPTION 'Rollout confirmation must be on or after fee receipt and cannot be in the future.'; END IF;
  IF EXISTS(SELECT 1 FROM public.go_live_reports WHERE client_id=NEW.client_id) THEN RAISE EXCEPTION 'The Go-Live Report has finalized this rollout.'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rollout_delivery_gate BEFORE INSERT OR UPDATE ON public.rollout_confirmations FOR EACH ROW EXECUTE FUNCTION private.rollout_delivery_gate();

CREATE FUNCTION private.plan_delivery_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE target uuid; scope_data jsonb; delivery public.client_delivery; ref text; parts text[]; cutoff date; dependency public.client_dependencies; has_report boolean; required_refs text[];
BEGIN
  IF TG_OP='UPDATE' AND NEW.client_id IS DISTINCT FROM OLD.client_id AND EXISTS(SELECT 1 FROM public.client_scope WHERE client_id=OLD.client_id) THEN RAISE EXCEPTION 'Signed scope tasks cannot be moved to another client.'; END IF;
  target:=CASE WHEN TG_OP='DELETE' THEN OLD.client_id ELSE NEW.client_id END;
  PERFORM 1 FROM public.clients WHERE id=target FOR UPDATE;
  SELECT scope INTO scope_data FROM public.client_scope WHERE client_id=target;
  IF NOT FOUND THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Signed-scope plan tasks cannot be deleted. Record excluded or unfinished work in the Go-Live Report.'; END IF;
  SELECT * INTO delivery FROM public.client_delivery WHERE client_id=target;
  IF TG_OP='UPDATE' AND (NEW.client_id IS DISTINCT FROM OLD.client_id OR (NEW.scope_item_ids IS DISTINCT FROM OLD.scope_item_ids AND (NOT NEW.scope_item_ids @> OLD.scope_item_ids OR EXISTS(SELECT 1 FROM unnest(NEW.scope_item_ids) r WHERE NOT r=ANY(OLD.scope_item_ids) AND NOT r=ANY(private.required_cof_dependencies(scope_data,OLD.scope_item_ids)))))) THEN RAISE EXCEPTION 'Signed scope and dependency references cannot be removed or changed.'; END IF;
  SELECT EXISTS(SELECT 1 FROM public.go_live_reports WHERE client_id=target) INTO has_report;
  IF has_report AND (TG_OP='INSERT' OR NEW.step_name IS DISTINCT FROM OLD.step_name OR NEW.description IS DISTINCT FROM OLD.description OR NEW.ideated_day_range IS DISTINCT FROM OLD.ideated_day_range OR NEW.step_order IS DISTINCT FROM OLD.step_order OR ((NEW.status IS DISTINCT FROM OLD.status OR NEW.real_date_completed IS DISTINCT FROM OLD.real_date_completed) AND NOT (NEW.status='done' AND NEW.scope_item_ids && ARRAY['go-live-report','handover']))) THEN RAISE EXCEPTION 'The Go-Live Report has finalized the implementation plan.'; END IF;
  -- Old snapshots are preserved for review; any attempt to start or finish them
  -- is gated until their actual signed clauses have been reviewed.
  IF delivery.client_id IS NULL THEN
    IF (TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.real_date_completed IS DISTINCT FROM OLD.real_date_completed) AND NEW.status<>'not_started' THEN RAISE EXCEPTION 'Review the signed COF delivery conditions before starting implementation.'; END IF;
    RETURN NEW;
  END IF;
  parts:=regexp_match(NEW.ideated_day_range,'^\s*[dD]?([0-9]{1,4})\s*(?:[-–—]\s*[dD]?([0-9]{1,4}))?\s*$');
  IF parts IS NULL OR parts[1]::integer<1 OR COALESCE(parts[2],parts[1])::integer<parts[1]::integer OR COALESCE(parts[2],parts[1])::integer>(scope_data->>'implementationDays')::integer THEN RAISE EXCEPTION 'Task dates must stay within the signed COF implementation period.'; END IF;
  IF COALESCE(cardinality(NEW.scope_item_ids),0)=0 THEN RAISE EXCEPTION 'Every implementation task must reference the signed scope.'; END IF;
  FOREACH ref IN ARRAY NEW.scope_item_ids LOOP
    IF ref IN ('contacts','scope-review','rollout','go-live-report','handover') THEN CONTINUE; END IF;
    IF ref='training' AND private.cof_value_specified(scope_data->'training'->>'batches') THEN CONTINUE; END IF;
    IF ref LIKE 'dependency:%' AND EXISTS(SELECT 1 FROM public.client_dependencies WHERE client_id=target AND dependency_key=substr(ref,12)) THEN CONTINUE; END IF;
    IF ref LIKE 'module:%' AND EXISTS(SELECT 1 FROM jsonb_array_elements(scope_data->'modules') WHERE value->>'id'=substr(ref,8) AND value->>'inScope'='yes') THEN CONTINUE; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(scope_data->'volumes') WHERE value->>'key'=regexp_replace(ref,'^volume:','') AND private.cof_value_specified(value->>'quantity')) THEN CONTINUE; END IF;
    RAISE EXCEPTION 'Task reference % is not included in the signed COF. Record extra work as a change request.',ref;
  END LOOP;
  -- Apply dependency gates by scope meaning as well as the explicit references,
  -- so clients cannot bypass them by omitting dependency tags from a new task.
  required_refs:=private.required_cof_dependencies(scope_data,NEW.scope_item_ids);
  FOREACH ref IN ARRAY required_refs LOOP
    IF NOT ref=ANY(NEW.scope_item_ids) THEN RAISE EXCEPTION 'Task requires the signed COF dependency: %.',ref; END IF;
  END LOOP;
  IF NEW.status<>'not_started' AND (TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.real_date_completed IS DISTINCT FROM OLD.real_date_completed) THEN
    IF delivery.fee_received_on IS NULL THEN RAISE EXCEPTION 'Record fee receipt before kickoff or implementation work.'; END IF;
    cutoff:=delivery.fee_received_on+(scope_data->>'implementationDays')::integer-1;
    FOREACH ref IN ARRAY NEW.scope_item_ids LOOP
      IF ref LIKE 'dependency:%' THEN
        SELECT * INTO dependency FROM public.client_dependencies WHERE client_id=target AND dependency_key=substr(ref,12);
        IF dependency.received_on IS NULL THEN RAISE EXCEPTION 'Receive % before starting this task.',dependency.label; END IF;
        IF dependency.received_on>cutoff THEN RAISE EXCEPTION '% was received after the agreed period and belongs in Professional Support.',dependency.label; END IF;
      END IF;
    END LOOP;
    IF NEW.status='done' AND (NEW.real_date_completed IS NULL OR NEW.real_date_completed<delivery.fee_received_on OR NEW.real_date_completed>(now() AT TIME ZONE 'UTC')::date) THEN RAISE EXCEPTION 'Enter a completion date on or after fee receipt that is not in the future.'; END IF;
    IF NEW.status='done' AND (NEW.scope_item_ids && ARRAY['go-live-report','handover'] OR NOT EXISTS(SELECT 1 FROM public.plan_steps WHERE client_id=target AND id<>NEW.id AND status<>'done')) AND NOT has_report THEN RAISE EXCEPTION 'Finalize the Go-Live Report before completing this implementation.'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER plan_delivery_gate BEFORE INSERT OR UPDATE OR DELETE ON public.plan_steps FOR EACH ROW EXECUTE FUNCTION private.plan_delivery_gate();

CREATE FUNCTION private.validate_workflow_plan(target uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE scope_data jsonb; ref text;
BEGIN
  SELECT scope INTO scope_data FROM public.client_scope WHERE client_id=target;
  FOR ref IN SELECT 'module:'||(value->>'id') FROM jsonb_array_elements(scope_data->'modules') WHERE value->>'inScope'='yes'
    UNION ALL SELECT unnest(ARRAY['contacts','scope-review','rollout','go-live-report','handover']) LOOP
    IF NOT EXISTS(SELECT 1 FROM public.plan_steps WHERE client_id=target AND ref=ANY(scope_item_ids)) THEN RAISE EXCEPTION 'The signed COF plan is missing a required task: %.',ref; END IF;
  END LOOP;
  FOR ref IN SELECT value->>'key' FROM jsonb_array_elements(scope_data->'volumes') WHERE private.cof_value_specified(value->>'quantity') LOOP
    IF NOT EXISTS(SELECT 1 FROM public.plan_steps WHERE client_id=target AND (ref=ANY(scope_item_ids) OR ('volume:'||ref)=ANY(scope_item_ids))) THEN RAISE EXCEPTION 'The signed COF plan is missing agreed quantity work: %.',ref; END IF;
  END LOOP;
  IF private.cof_value_specified(scope_data->'training'->>'batches') AND NOT EXISTS(SELECT 1 FROM public.plan_steps WHERE client_id=target AND 'training'=ANY(scope_item_ids)) THEN RAISE EXCEPTION 'The signed COF plan is missing agreed training.'; END IF;
END $$;

CREATE FUNCTION public.create_implementation_with_cof_workflow(client_fields jsonb,from_trial uuid DEFAULT NULL,fallback_steps jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE created_id uuid;
BEGIN
  PERFORM private.validate_delivery_conditions(client_fields->'cof_scope'->'scope'->'conditions',client_fields->'cof_scope'->'source'->>'excerpt');
  created_id:=public.create_implementation_from_signed_cof(jsonb_set(client_fields,'{kickoff_date}','null'::jsonb),from_trial,fallback_steps);
  PERFORM private.validate_workflow_plan(created_id);
  RETURN created_id;
END $$;

-- Only the user's delivery assessment is accepted as input. All signed terms,
-- dates, task statuses and dependency evidence are reconstructed under a client
-- row lock, including when the Data API inserts a report directly.
CREATE FUNCTION private.go_live_report_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE snapshot public.client_scope; delivery public.client_delivery; cutoff date; expected jsonb:='[]'::jsonb; clean jsonb:='[]'::jsonb; item jsonb; submitted jsonb; limit_match text[]; agreed text; summary text; outstanding text; deps jsonb; steps jsonb;
BEGIN
  IF NOT COALESCE(private.can_edit_client(NEW.client_id),false) THEN RAISE EXCEPTION 'Only the client owner or an admin can finalize a Go-Live Report.'; END IF;
  PERFORM 1 FROM public.clients WHERE id=NEW.client_id FOR UPDATE;
  SELECT * INTO snapshot FROM public.client_scope WHERE client_id=NEW.client_id;
  SELECT * INTO delivery FROM public.client_delivery WHERE client_id=NEW.client_id;
  IF delivery.fee_received_on IS NULL THEN RAISE EXCEPTION 'Record fee receipt before preparing the Go-Live Report.'; END IF;
  PERFORM private.validate_workflow_plan(NEW.client_id);
  cutoff:=delivery.fee_received_on+(snapshot.scope->>'implementationDays')::integer-1;
  IF (now() AT TIME ZONE 'UTC')::date<cutoff THEN RAISE EXCEPTION 'Finalize the Go-Live Report at the end of the signed implementation period.'; END IF;
  summary:=btrim(NEW.report->>'summary'); outstanding:=btrim(COALESCE(NEW.report->>'outstanding',''));
  IF NULLIF(summary,'') IS NULL OR length(summary)>5000 OR length(outstanding)>5000 OR jsonb_typeof(NEW.report->'deliveries') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Add the configuration summary and complete delivery assessment.'; END IF;
  IF EXISTS(SELECT 1 FROM public.plan_steps WHERE client_id=NEW.client_id AND status<>'done' AND NOT scope_item_ids && ARRAY['go-live-report','handover']) THEN
    IF (now() AT TIME ZONE 'UTC')::date<cutoff THEN RAISE EXCEPTION 'Complete the implementation tasks before finalizing the Go-Live Report, or wait until the agreed period ends.'; END IF;
    IF outstanding='' THEN RAISE EXCEPTION 'Explain unfinished work and its next steps in the Go-Live Report.'; END IF;
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(snapshot.scope->'modules') WHERE value->>'inScope'='yes' LOOP
    expected:=expected||jsonb_build_array(jsonb_build_object('key','module:'||(item->>'id'),'label',item->>'label','agreed',COALESCE(NULLIF(item->>'notes',''),'Included')));
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(snapshot.scope->'volumes') WHERE private.cof_value_specified(value->>'quantity') LOOP
    expected:=expected||jsonb_build_array(jsonb_build_object('key','volume:'||(item->>'key'),'label',item->>'label','agreed',item->>'quantity'));
  END LOOP;
  IF private.cof_value_specified(snapshot.scope->'training'->>'batches') THEN expected:=expected||jsonb_build_array(jsonb_build_object('key','training','label','Training batches','agreed',snapshot.scope->'training'->>'batches')); END IF;
  IF jsonb_array_length(NEW.report->'deliveries')<>jsonb_array_length(expected) OR (SELECT count(*)<>count(DISTINCT value->>'key') FROM jsonb_array_elements(NEW.report->'deliveries')) THEN RAISE EXCEPTION 'Assess every agreed item once in the Go-Live Report.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(expected) LOOP
    SELECT value INTO submitted FROM jsonb_array_elements(NEW.report->'deliveries') WHERE value->>'key'=item->>'key';
    IF submitted IS NULL OR jsonb_typeof(submitted->'delivered') IS DISTINCT FROM 'string' OR NULLIF(btrim(submitted->>'delivered'),'') IS NULL OR length(submitted->>'delivered')>1000 OR jsonb_typeof(submitted->'notes') IS DISTINCT FROM 'string' OR length(submitted->>'notes')>2000 THEN RAISE EXCEPTION 'Enter the delivered result and notes for %.',item->>'label'; END IF;
    agreed:=item->>'agreed'; limit_match:=regexp_match(agreed,'^\s*(?:[Uu][Pp]\s+[Tt][Oo]\s+)?([0-9]+(?:\.[0-9]+)?)\s*$');
    IF limit_match IS NOT NULL AND item->>'key' NOT LIKE 'module:%' THEN
      IF btrim(submitted->>'delivered') !~ '^[0-9]+(?:\.[0-9]+)?$' OR length(submitted->>'delivered')>30 THEN RAISE EXCEPTION 'Enter a numeric delivered quantity for %.',item->>'label'; END IF;
      IF (submitted->>'delivered')::numeric>limit_match[1]::numeric THEN RAISE EXCEPTION '% exceeds the signed COF limit. Record additional work through change control.',item->>'label'; END IF;
      IF (submitted->>'delivered')::numeric<limit_match[1]::numeric AND NULLIF(btrim(submitted->>'notes'),'') IS NULL THEN RAISE EXCEPTION 'Explain the undelivered balance for %.',item->>'label'; END IF;
    ELSIF item->>'key' LIKE 'module:%' THEN
      IF lower(btrim(submitted->>'delivered')) NOT IN ('configured','not configured') THEN RAISE EXCEPTION 'Mark % as Configured or Not configured.',item->>'label'; END IF;
      IF lower(btrim(submitted->>'delivered'))='not configured' AND NULLIF(btrim(submitted->>'notes'),'') IS NULL THEN RAISE EXCEPTION 'Explain why % is not configured.',item->>'label'; END IF;
    ELSIF NULLIF(btrim(submitted->>'notes'),'') IS NULL THEN RAISE EXCEPTION 'Explain the delivered result against the agreed terms for %.',item->>'label'; END IF;
    clean:=clean||jsonb_build_array(item||jsonb_build_object('delivered',btrim(submitted->>'delivered'),'notes',btrim(submitted->>'notes')));
  END LOOP;
  SELECT COALESCE(jsonb_agg(to_jsonb(d)||jsonb_build_object('late',COALESCE(d.received_on,(now() AT TIME ZONE 'UTC')::date)>d.due_on,'route',CASE WHEN d.received_on>cutoff OR (d.received_on IS NULL AND (now() AT TIME ZONE 'UTC')::date>cutoff) THEN 'professional_support' ELSE 'implementation' END) ORDER BY d.dependency_key),'[]'::jsonb) INTO deps FROM public.client_dependencies d WHERE client_id=NEW.client_id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'step_name',s.step_name,'scope_item_ids',s.scope_item_ids,'ideated_day_range',s.ideated_day_range,'status',s.status,'real_date_completed',s.real_date_completed) ORDER BY s.step_order),'[]'::jsonb) INTO steps FROM public.plan_steps s WHERE client_id=NEW.client_id;
  NEW.report:=jsonb_build_object('version',1,'scope',snapshot.scope,'source',snapshot.source,'conditions',delivery.conditions,'fee_received_on',delivery.fee_received_on,'fee_reference',delivery.fee_reference,'period_end',cutoff,'summary',summary,'deliveries',clean,'outstanding',outstanding,'dependencies',deps,'steps',steps,'delivery_status','internal_ready');
  NEW.created_by:=auth.uid(); NEW.created_at:=now();
  RETURN NEW;
END $$;
CREATE TRIGGER go_live_report_guard BEFORE INSERT ON public.go_live_reports FOR EACH ROW EXECUTE FUNCTION private.go_live_report_guard();
CREATE FUNCTION public.publish_go_live_report(p_client_id uuid,p_summary text,p_deliveries jsonb,p_outstanding text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE report_id uuid;
BEGIN
  INSERT INTO public.go_live_reports(client_id,report) VALUES(p_client_id,jsonb_build_object('summary',p_summary,'deliveries',p_deliveries,'outstanding',p_outstanding)) RETURNING id INTO report_id;
  RETURN report_id;
END $$;

REVOKE ALL ON FUNCTION private.normalize_cof_clause(text),private.required_cof_dependencies(jsonb,text[]),private.validate_delivery_conditions(jsonb,text), private.validate_workflow_plan(uuid), private.delivery_guard(), private.seed_delivery_dependents(), private.seed_cof_delivery(), private.anchor_fee_kickoff(), private.dependency_guard(), private.client_delivery_gate(), private.rollout_delivery_gate(), private.plan_delivery_gate(), private.go_live_report_guard() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.normalize_cof_clause(text),private.required_cof_dependencies(jsonb,text[]),private.validate_delivery_conditions(jsonb,text),private.validate_workflow_plan(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.activate_cof_workflow(uuid,jsonb),public.record_implementation_fee(uuid,date,text),public.save_client_dependency(uuid,text,date,date,date,text,text),public.create_implementation_with_cof_workflow(jsonb,uuid,jsonb),public.publish_go_live_report(uuid,text,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.activate_cof_workflow(uuid,jsonb),public.record_implementation_fee(uuid,date,text),public.save_client_dependency(uuid,text,date,date,date,text,text),public.create_implementation_with_cof_workflow(jsonb,uuid,jsonb),public.publish_go_live_report(uuid,text,jsonb,text) TO authenticated;
COMMIT;
