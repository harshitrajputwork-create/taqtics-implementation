-- Simplified COF scope sheet (scope version 2) and a guided delivery workflow.
--
-- The scope sheet is one table, "Modules, Features & Add-ons in Scope", grouped
-- as General, Modules, Product add-ons and Platform add-ons, with In Scope and
-- Quantity columns. There is no separate volumes or training section.
--
-- Guided workflow: fee receipt is Day 1 and fixes the period end. Client inputs
-- are a received checklist that no longer blocks tasks. Signed-scope tasks keep
-- their references, and closing still requires the Go-Live Report.
BEGIN;

-- 1. Stored snapshot: version 2 rows replace modules, volumes and training.
CREATE OR REPLACE FUNCTION private.valid_cof_snapshot(source_data jsonb, scope_data jsonb, warning_data jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  item jsonb;
  field text;
BEGIN
  IF octet_length(jsonb_build_object('source',source_data,'scope',scope_data,'warnings',warning_data)::text) > 200000 THEN RAISE EXCEPTION 'COF scope is too large.'; END IF;
  IF jsonb_typeof(source_data) IS DISTINCT FROM 'object' OR jsonb_typeof(scope_data) IS DISTINCT FROM 'object' OR jsonb_typeof(warning_data) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'COF source, scope and warnings are required.'; END IF;
  FOREACH field IN ARRAY ARRAY['kind','fileName','mimeType','sha256','annexure','excerpt'] LOOP
    IF jsonb_typeof(source_data->field) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'COF source fields must be text.'; END IF;
  END LOOP;
  IF source_data->>'kind' NOT IN ('upload','proposal') OR NULLIF(btrim(source_data->>'fileName'),'') IS NULL OR
     length(source_data->>'fileName') > 255 OR length(source_data->>'mimeType') > 128 OR
     length(source_data->>'annexure') > 200 OR NULLIF(btrim(source_data->>'annexure'),'') IS NULL OR
     length(source_data->>'excerpt') > 100000 OR COALESCE(source_data->>'sha256','') !~ '^[a-fA-F0-9]{64}$' THEN
    RAISE EXCEPTION 'COF source metadata is invalid.';
  END IF;
  IF source_data ? 'proposalId' AND (jsonb_typeof(source_data->'proposalId') IS DISTINCT FROM 'string' OR length(source_data->>'proposalId') > 200) THEN RAISE EXCEPTION 'Proposal reference is invalid.'; END IF;
  IF scope_data->'version' IS DISTINCT FROM '2'::jsonb THEN RAISE EXCEPTION 'Upload the COF again: this scope format is not supported.'; END IF;
  IF jsonb_typeof(scope_data->'reference') IS DISTINCT FROM 'string' OR length(scope_data->>'reference') > 160 THEN RAISE EXCEPTION 'COF reference is invalid.'; END IF;
  IF NOT scope_data ? 'implementationDays' OR jsonb_typeof(scope_data->'implementationDays') NOT IN ('number','null') THEN RAISE EXCEPTION 'Onboarding period is invalid.'; END IF;
  IF scope_data->'implementationDays' <> 'null'::jsonb THEN
    IF (scope_data->>'implementationDays') !~ '^[0-9]{1,3}$' OR (scope_data->>'implementationDays')::integer NOT BETWEEN 1 AND 366 THEN RAISE EXCEPTION 'Onboarding period must be between 1 and 366 days.'; END IF;
  END IF;
  IF jsonb_typeof(scope_data->'client') IS DISTINCT FROM 'object' OR jsonb_typeof(scope_data->'contacts') IS DISTINCT FROM 'object' OR jsonb_typeof(scope_data->'conditions') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'COF client, contacts and conditions are required.'; END IF;
  FOREACH field IN ARRAY ARRAY['name','country','accountUrl','salesSpoc'] LOOP
    IF jsonb_typeof(scope_data->'client'->field) IS DISTINCT FROM 'string' OR length(scope_data->'client'->>field) > 2048 THEN RAISE EXCEPTION 'COF client fields are invalid.'; END IF;
  END LOOP;
  IF NULLIF(btrim(scope_data->'client'->>'name'),'') IS NULL OR length(scope_data->'client'->>'name') > 200 THEN RAISE EXCEPTION 'COF client name is invalid.'; END IF;
  IF length(scope_data->'client'->>'country') > 100 OR length(scope_data->'client'->>'salesSpoc') > 120 THEN RAISE EXCEPTION 'COF client fields are too long.'; END IF;
  IF scope_data->'client'->>'accountUrl' <> '' AND scope_data->'client'->>'accountUrl' !~* '^https?://' THEN RAISE EXCEPTION 'COF account URL must use HTTP or HTTPS.'; END IF;
  FOREACH field IN ARRAY ARRAY['clientSpoc','projectManager'] LOOP
    IF jsonb_typeof(scope_data->'contacts'->field) IS DISTINCT FROM 'string' OR length(scope_data->'contacts'->>field) > 2000 THEN RAISE EXCEPTION 'COF contact fields are invalid.'; END IF;
  END LOOP;
  IF jsonb_typeof(scope_data->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(scope_data->'items') NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'The COF scope needs between 1 and 60 rows.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(scope_data->'items') LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR jsonb_typeof(item->'id') IS DISTINCT FROM 'string' OR jsonb_typeof(item->'label') IS DISTINCT FROM 'string'
       OR jsonb_typeof(item->'group') IS DISTINCT FROM 'string' OR jsonb_typeof(item->'included') IS DISTINCT FROM 'boolean' OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'COF scope row is invalid.';
    END IF;
    IF item->>'id' !~ '^[a-z0-9][a-z0-9-]{0,59}$' OR NULLIF(btrim(item->>'label'),'') IS NULL OR length(item->>'label') > 160
       OR item->>'group' NOT IN ('general','modules','product_addons','platform_addons') OR length(item->>'quantity') > 100 THEN
      RAISE EXCEPTION 'COF scope row name, group or quantity is invalid.';
    END IF;
  END LOOP;
  IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(scope_data->'items')) <> jsonb_array_length(scope_data->'items') THEN RAISE EXCEPTION 'COF scope rows contain duplicate IDs.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(scope_data->'items') WHERE value->'included' = 'true'::jsonb) THEN RAISE EXCEPTION 'Mark at least one row In scope.'; END IF;
  IF jsonb_array_length(warning_data) > 50 THEN RAISE EXCEPTION 'COF has too many warnings.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(warning_data) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'string' OR length(item #>> '{}') > 2000 THEN RAISE EXCEPTION 'COF warnings must be text.'; END IF;
  END LOOP;
  RETURN true;
END $$;

-- Module labels shown on the client come from the Modules group of the scope.
CREATE FUNCTION private.cof_module_labels(scope_data jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT COALESCE(array_agg(value->>'label' ORDER BY position), '{}')
  FROM jsonb_array_elements(scope_data->'items') WITH ORDINALITY AS rows(value, position)
  WHERE value->>'group' = 'modules' AND value->'included' = 'true'::jsonb
$$;
REVOKE ALL ON FUNCTION private.cof_module_labels(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.cof_module_labels(jsonb) TO authenticated;

-- 2. Signed agreement: the per-product quantity and training checks are gone.
CREATE OR REPLACE FUNCTION private.validate_signed_cof(source_data jsonb, scope_data jsonb, actor uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  agreement jsonb := source_data->'agreement';
  field text;
  signed_on date;
  confirmed_at timestamptz;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'The signed COF must be confirmed by the current user.'; END IF;
  IF source_data->>'kind' IS DISTINCT FROM 'upload' THEN RAISE EXCEPTION 'Upload the signed COF before creating the client.'; END IF;
  IF jsonb_typeof(agreement) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'A signed COF agreement is required to create this client.'; END IF;
  FOREACH field IN ARRAY ARRAY['status','signedOn','signerName','documentUrl','confirmedBy','confirmedAt','method'] LOOP
    IF jsonb_typeof(agreement->field) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Signed COF agreement fields are invalid.'; END IF;
  END LOOP;
  IF agreement->>'status' <> 'signed' OR agreement->>'method' <> 'internal_review' OR agreement->>'confirmedBy' <> actor::text THEN RAISE EXCEPTION 'The signed COF must be confirmed by the current user.'; END IF;
  IF NULLIF(btrim(agreement->>'signerName'),'') IS NULL OR length(agreement->>'signerName') > 200 THEN RAISE EXCEPTION 'Client signer name is required and must be 200 characters or fewer.'; END IF;
  IF length(agreement->>'documentUrl') > 2048 OR agreement->>'documentUrl' !~ '^https://[^/?#@[:space:]\\]+([/?#][^[:space:]\\]*)?$' THEN RAISE EXCEPTION 'The signed COF link must be a valid HTTPS address without login credentials.'; END IF;
  IF agreement->>'signedOn' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'COF signing date must be a valid date.'; END IF;
  signed_on := (agreement->>'signedOn')::date;
  IF to_char(signed_on,'YYYY-MM-DD') <> agreement->>'signedOn' OR signed_on > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date THEN RAISE EXCEPTION 'COF signing date must be a valid date that is not in the future.'; END IF;
  IF agreement->>'confirmedAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$' THEN RAISE EXCEPTION 'COF confirmation time is invalid.'; END IF;
  confirmed_at := (agreement->>'confirmedAt')::timestamptz;
  IF confirmed_at < CURRENT_TIMESTAMP - interval '10 minutes' OR confirmed_at > CURRENT_TIMESTAMP + interval '1 minute' THEN RAISE EXCEPTION 'COF confirmation has expired. Review the signed COF again.'; END IF;
  IF NULLIF(btrim(scope_data->>'reference'),'') IS NULL THEN RAISE EXCEPTION 'The signed COF reference is required.'; END IF;
  IF scope_data->'implementationDays' IS NULL OR scope_data->'implementationDays' = 'null'::jsonb THEN RAISE EXCEPTION 'The signed COF must state the onboarding period.'; END IF;
END;
$$;

-- 3. Client creation reads module labels from the new rows.
CREATE OR REPLACE FUNCTION public.create_implementation(client_fields jsonb, from_trial uuid DEFAULT NULL, fallback_steps jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  actor uuid := auth.uid();
  actor_role text := private.workspace_role();
  new_id uuid;
  existing_id uuid;
  assigned_owner uuid;
  step_count integer;
  envelope jsonb;
  source_data jsonb;
  scope_data jsonb;
  warning_data jsonb;
  steps_data jsonb;
  item jsonb;
  position integer := 0;
  range_parts text[];
  start_day integer;
  end_day integer;
  client_modules text[];
BEGIN
  IF actor IS NULL OR actor_role IS NULL OR actor_role NOT IN ('admin','member') THEN RAISE EXCEPTION 'Only members and admins can create clients.'; END IF;
  IF jsonb_typeof(client_fields) IS DISTINCT FROM 'object' OR octet_length(client_fields::text) > 1000000 THEN RAISE EXCEPTION 'Client data is invalid or too large.'; END IF;
  IF jsonb_typeof(client_fields->'name') IS DISTINCT FROM 'string' OR NULLIF(btrim(client_fields->>'name'), '') IS NULL THEN RAISE EXCEPTION 'Client name is required.'; END IF;
  assigned_owner := COALESCE(NULLIF(client_fields->>'owner_id','')::uuid, actor);
  IF actor_role <> 'admin' AND assigned_owner <> actor THEN RAISE EXCEPTION 'Only admins can assign a client to another member.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = assigned_owner AND role IN ('admin','member')) THEN RAISE EXCEPTION 'Choose a member or admin as the owner.'; END IF;
  IF from_trial IS NOT NULL THEN
    SELECT converted_client_id INTO existing_id FROM public.trial_accounts WHERE id = from_trial FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Trial account was not found.'; END IF;
    IF existing_id IS NOT NULL THEN RETURN existing_id; END IF;
  END IF;

  IF client_fields ? 'cof_scope' THEN
    envelope := client_fields->'cof_scope';
    IF jsonb_typeof(envelope) IS DISTINCT FROM 'object' OR octet_length(envelope::text) > 200000 THEN RAISE EXCEPTION 'COF scope is invalid or too large.'; END IF;
    source_data := envelope->'source'; scope_data := envelope->'scope'; warning_data := envelope->'warnings';
    PERFORM private.valid_cof_snapshot(source_data, scope_data, warning_data);
    IF btrim(scope_data->'client'->>'name') IS DISTINCT FROM btrim(client_fields->>'name') THEN RAISE EXCEPTION 'COF client name must match the client being created.'; END IF;
    client_modules := private.cof_module_labels(scope_data);
    steps_data := client_fields->'scoped_steps';
    IF jsonb_typeof(steps_data) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'A scoped onboarding plan is required.'; END IF;
    IF jsonb_array_length(steps_data) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'The onboarding plan needs between 1 and 100 tasks.'; END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(steps_data) LOOP
      position := position + 1;
      IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR jsonb_typeof(item->'step_name') IS DISTINCT FROM 'string' OR NULLIF(btrim(item->>'step_name'),'') IS NULL OR length(item->>'step_name') > 200 OR jsonb_typeof(item->'description') IS DISTINCT FROM 'string' OR length(item->>'description') > 5000 THEN RAISE EXCEPTION 'Onboarding task name or description is invalid.'; END IF;
      IF item->'step_order' IS DISTINCT FROM to_jsonb(position) THEN RAISE EXCEPTION 'Onboarding tasks must be in consecutive order.'; END IF;
      IF jsonb_typeof(item->'ideated_day_range') IS DISTINCT FROM 'string' OR length(item->>'ideated_day_range') > 30 THEN RAISE EXCEPTION 'Onboarding task day range is invalid.'; END IF;
      range_parts := regexp_match(item->>'ideated_day_range', '^\s*[dD]?([0-9]{1,4})\s*(?:[-–—]\s*[dD]?([0-9]{1,4}))?\s*$');
      IF range_parts IS NULL THEN RAISE EXCEPTION 'Onboarding task day range is invalid.'; END IF;
      start_day := range_parts[1]::integer; end_day := COALESCE(range_parts[2],range_parts[1])::integer;
      IF start_day < 1 OR end_day < start_day OR end_day > 3660 THEN RAISE EXCEPTION 'Onboarding task day range is invalid.'; END IF;
      IF jsonb_typeof(item->'scope_item_ids') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Task scope references must be a list.'; END IF;
      IF jsonb_array_length(item->'scope_item_ids') > 40 OR EXISTS (SELECT 1 FROM jsonb_array_elements(item->'scope_item_ids') AS refs(value) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR NULLIF(btrim(value #>> '{}'),'') IS NULL OR length(value #>> '{}') > 100) THEN RAISE EXCEPTION 'Task scope references are invalid.'; END IF;
    END LOOP;
  ELSE
    IF client_fields ? 'scoped_steps' THEN RAISE EXCEPTION 'A COF scope is required for a scoped plan.'; END IF;
    client_modules := ARRAY(SELECT jsonb_array_elements_text(COALESCE(client_fields->'modules','[]'::jsonb)));
  END IF;

  INSERT INTO public.clients(name, industry, company_size, owner_id, kickoff_date, notes, ticket_size, sales_spoc, country, modules, account_url, weekly_offs, tz_offset, billing_type, created_by)
  VALUES (btrim(client_fields->>'name'), NULLIF(client_fields->>'industry',''), NULLIF(client_fields->>'company_size',''), assigned_owner,
    NULLIF(client_fields->>'kickoff_date','')::date, NULLIF(client_fields->>'notes',''), NULLIF(client_fields->>'ticket_size',''), NULLIF(client_fields->>'sales_spoc',''),
    NULLIF(client_fields->>'country',''), client_modules, NULLIF(client_fields->>'account_url',''),
    NULLIF(client_fields->>'weekly_offs',''), NULLIF(client_fields->>'tz_offset',''), NULLIF(client_fields->>'billing_type',''), actor)
  RETURNING id INTO new_id;
  IF envelope IS NOT NULL THEN
    BEGIN
      INSERT INTO public.client_scope(client_id, source, scope, warnings, imported_by)
      VALUES (new_id, source_data, scope_data, warning_data, actor);
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'This COF document has already been imported.';
    END;
    INSERT INTO public.plan_steps(client_id, step_name, ideated_day_range, step_order, description, status, scope_item_ids)
    SELECT new_id, btrim(s.step_name), s.ideated_day_range, s.step_order, s.description, 'not_started', s.scope_item_ids
    FROM jsonb_to_recordset(steps_data) AS s(step_name text, ideated_day_range text, step_order integer, description text, scope_item_ids text[]);
  ELSE
    INSERT INTO public.plan_steps(client_id, step_name, ideated_day_range, step_order, description, status)
      SELECT new_id, step_name, ideated_day_range, step_order, description, 'not_started' FROM public.step_templates ORDER BY step_order;
    GET DIAGNOSTICS step_count = ROW_COUNT;
    IF step_count = 0 THEN
      INSERT INTO public.plan_steps(client_id, step_name, ideated_day_range, step_order, description, status)
      SELECT new_id, s.step_name, s.ideated_day_range, s.step_order, s.description, 'not_started'
      FROM jsonb_to_recordset(fallback_steps) AS s(step_name text, ideated_day_range text, step_order integer, description text);
      GET DIAGNOSTICS step_count = ROW_COUNT;
    END IF;
    IF step_count = 0 THEN RAISE EXCEPTION 'The default plan is empty. Add plan steps in Settings.'; END IF;
  END IF;
  IF from_trial IS NOT NULL THEN
    UPDATE public.trial_accounts SET status = 'Converted', converted_client_id = new_id WHERE id = from_trial;
    IF NOT FOUND THEN RAISE EXCEPTION 'The trial conversion could not be saved.'; END IF;
  END IF;
  RETURN new_id;
END $$;

-- 4. "How Onboarding Works" is section 4 and "Signatures" section 5 in the new
-- sheet. The clause text itself is unchanged.
CREATE OR REPLACE FUNCTION private.validate_delivery_conditions(terms jsonb, excerpt text)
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
    RAISE EXCEPTION 'Review the signed COF delivery conditions before starting onboarding.';
  END IF;
  IF terms->'dependencies' IS DISTINCT FROM '[{"id":"client-spoc","label":"Client SPOC"},{"id":"source-material","label":"Source material (SOPs, checklists and audit formats)"},{"id":"user-details","label":"User details"},{"id":"trainer-nominations","label":"Trainer nominations"},{"id":"device-access","label":"Device access"}]'::jsonb
    OR terms->'exclusions' IS DISTINCT FROM '["On-site visits","Custom development","Integrations","Writing SOP or checklist content from scratch","Hardware or network setup","Languages not listed in the signed scope"]'::jsonb
    OR jsonb_typeof(terms->'clauses') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'The complete signed COF client inputs, exclusions and clauses are required.'; END IF;
  FOREACH k IN ARRAY ARRAY['fee','dependencies','lateSubmissions','exclusions','goLiveReport','changeControl'] LOOP
    clause := terms->'clauses'->>k;
    IF jsonb_typeof(terms->'clauses'->k) IS DISTINCT FROM 'string' OR private.normalize_cof_clause(clause) IS DISTINCT FROM private.normalize_cof_clause(template->>k) THEN RAISE EXCEPTION 'The % clause is missing or differs from the supported signed COF terms.',k; END IF;
  END LOOP;
  IF (SELECT count(*) FROM regexp_split_to_table(replace(COALESCE(excerpt,''),E'\r',''),E'\n') l WHERE btrim(l) ~* '^Start(\t| {2,}| *: *)')<>1 THEN RAISE EXCEPTION 'The signed COF must contain one supported Start condition.'; END IF;
  SELECT regexp_replace(btrim(l),'^Start(\t| {2,}| *: *)','','i') INTO fee_line FROM regexp_split_to_table(replace(excerpt,E'\r',''),E'\n') l WHERE btrim(l) ~* '^Start(\t| {2,}| *: *)';
  IF private.normalize_cof_clause(fee_line)<>private.normalize_cof_clause(template->>'fee') OR array_length(regexp_split_to_array(normalized,'how onboarding works'),1)<>2 THEN RAISE EXCEPTION 'The signed COF start or delivery section requires review.'; END IF;
  section:=btrim(regexp_replace(split_part(normalized,'how onboarding works',2),'[[:space:]]*(?:[0-9]+[.)]?[[:space:]]*)?signatures.*$','','i'));
  section:=regexp_replace(section,'([1-6])\)','\1.','g');
  expected_section:='1. '||(template->>'changeControl')||' 2. '||(template->>'dependencies')||' 3. '||(template->>'lateSubmissions')||' 4. '||(template->>'exclusions')||' 5. '||(template->>'goLiveReport')||' 6. This document records scope only. It does not change the COF, MSA or Terms.';
  IF private.normalize_cof_clause(section)<>private.normalize_cof_clause(expected_section) THEN RAISE EXCEPTION 'Additional, missing or modified onboarding clauses need review before this signed COF workflow can be used.'; END IF;
END $$;

-- 5. Guided workflow: client inputs never gate tasks.
CREATE OR REPLACE FUNCTION private.required_cof_dependencies(scope_data jsonb, refs text[])
RETURNS text[] LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT '{}'::text[] $$;
DROP FUNCTION public.activate_cof_workflow(uuid, jsonb);

-- 6. Client inputs are a received checklist with notes.
DROP FUNCTION public.save_client_dependency(uuid, text, date, date, date, text, text);
ALTER TABLE public.client_dependencies DROP COLUMN requested_on, DROP COLUMN due_on, DROP COLUMN reference;
GRANT UPDATE (received_on, notes) ON public.client_dependencies TO authenticated;

CREATE OR REPLACE FUNCTION private.dependency_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE delivery public.client_delivery; expected_label text;
BEGIN
  PERFORM 1 FROM public.clients WHERE id=NEW.client_id FOR UPDATE;
  SELECT * INTO delivery FROM public.client_delivery WHERE client_id=NEW.client_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review the signed COF delivery conditions first.'; END IF;
  SELECT value->>'label' INTO expected_label FROM jsonb_array_elements(delivery.conditions->'dependencies') WHERE value->>'id'=NEW.dependency_key;
  IF expected_label IS NULL OR NEW.label IS DISTINCT FROM expected_label THEN RAISE EXCEPTION 'Client inputs must match the signed COF.'; END IF;
  IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.dependency_key IS DISTINCT FROM OLD.dependency_key OR NEW.label IS DISTINCT FROM OLD.label) THEN RAISE EXCEPTION 'Signed client inputs cannot change.'; END IF;
  IF length(NEW.notes)>5000 THEN RAISE EXCEPTION 'Client input notes are too long.'; END IF;
  IF NEW.received_on>(now() AT TIME ZONE 'UTC')::date THEN RAISE EXCEPTION 'The received date cannot be in the future.'; END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.record_client_input(p_client_id uuid, p_input_key text, p_received_on date, p_notes text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT COALESCE(private.can_edit_client(p_client_id),false) THEN RAISE EXCEPTION 'Only the client owner or an admin can record client inputs.'; END IF;
  UPDATE public.client_dependencies SET received_on=p_received_on, notes=COALESCE(btrim(p_notes),'') WHERE client_id=p_client_id AND dependency_key=p_input_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'This client input is not in the signed COF.'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.record_client_input(uuid, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_client_input(uuid, text, date, text) TO authenticated;

-- 7. Client products stay aligned with the Modules rows.
CREATE OR REPLACE FUNCTION private.client_delivery_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE delivery public.client_delivery; agreed_modules text[];
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.client_scope WHERE client_id=NEW.id) THEN RETURN NEW; END IF;
  SELECT private.cof_module_labels(scope) INTO agreed_modules FROM public.client_scope WHERE client_id=NEW.id;
  IF NEW.modules IS DISTINCT FROM OLD.modules AND NEW.modules IS DISTINCT FROM agreed_modules THEN RAISE EXCEPTION 'Client products must match the signed COF scope.'; END IF;
  SELECT * INTO delivery FROM public.client_delivery WHERE client_id=NEW.id;
  IF NEW.kickoff_date IS DISTINCT FROM OLD.kickoff_date AND NEW.kickoff_date IS DISTINCT FROM delivery.fee_received_on THEN RAISE EXCEPTION 'Kickoff is fixed to the fee receipt date in the signed COF.'; END IF;
  IF (NEW.is_handed_over AND NOT COALESCE(OLD.is_handed_over,false)) OR (NEW.status='handed_over' AND OLD.status<>'handed_over') OR (NEW.status_override='handed_over' AND OLD.status_override IS DISTINCT FROM 'handed_over') OR (NEW.handover_date IS NOT NULL AND NEW.handover_date IS DISTINCT FROM OLD.handover_date) THEN
    IF delivery.fee_received_on IS NULL THEN RAISE EXCEPTION 'Record fee receipt before closing onboarding.'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.go_live_reports WHERE client_id=NEW.id) THEN RAISE EXCEPTION 'Save the Go-Live Report before handing over this client.'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- 8. Plan tasks: signed-scope tasks stay, extra internal tasks are allowed, work
-- starts on fee receipt and closing needs the Go-Live Report.
CREATE OR REPLACE FUNCTION private.plan_delivery_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE target uuid; scope_data jsonb; delivery public.client_delivery; ref text; has_report boolean;
BEGIN
  IF TG_OP='UPDATE' AND NEW.client_id IS DISTINCT FROM OLD.client_id AND EXISTS(SELECT 1 FROM public.client_scope WHERE client_id=OLD.client_id) THEN RAISE EXCEPTION 'Signed scope tasks cannot be moved to another client.'; END IF;
  target:=CASE WHEN TG_OP='DELETE' THEN OLD.client_id ELSE NEW.client_id END;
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

CREATE OR REPLACE FUNCTION private.validate_workflow_plan(target uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE scope_data jsonb; ref text;
BEGIN
  SELECT scope INTO scope_data FROM public.client_scope WHERE client_id=target;
  FOR ref IN SELECT 'item:'||(value->>'id') FROM jsonb_array_elements(scope_data->'items') WHERE value->'included'='true'::jsonb
    UNION ALL SELECT unnest(ARRAY['kickoff','client-inputs','training','go-live-report','handover']) LOOP
    IF NOT EXISTS(SELECT 1 FROM public.plan_steps WHERE client_id=target AND ref=ANY(scope_item_ids)) THEN RAISE EXCEPTION 'The signed COF plan is missing a required task: %.',ref; END IF;
  END LOOP;
END $$;

-- 9. Go-Live Report: one result per in-scope row. It can be saved once every
-- task is done, or after the period ends with the open work explained.
CREATE OR REPLACE FUNCTION private.go_live_report_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE snapshot public.client_scope; delivery public.client_delivery; cutoff date; today date := (now() AT TIME ZONE 'UTC')::date; open_tasks boolean;
  expected jsonb:='[]'::jsonb; clean jsonb:='[]'::jsonb; item jsonb; submitted jsonb; summary text; outstanding text; deps jsonb; steps jsonb;
BEGIN
  IF NOT COALESCE(private.can_edit_client(NEW.client_id),false) THEN RAISE EXCEPTION 'Only the client owner or an admin can save a Go-Live Report.'; END IF;
  PERFORM 1 FROM public.clients WHERE id=NEW.client_id FOR UPDATE;
  SELECT * INTO snapshot FROM public.client_scope WHERE client_id=NEW.client_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'This client has no signed COF scope.'; END IF;
  SELECT * INTO delivery FROM public.client_delivery WHERE client_id=NEW.client_id;
  IF delivery.fee_received_on IS NULL THEN RAISE EXCEPTION 'Record fee receipt before preparing the Go-Live Report.'; END IF;
  cutoff:=delivery.fee_received_on+(snapshot.scope->>'implementationDays')::integer-1;
  summary:=btrim(COALESCE(NEW.report->>'summary','')); outstanding:=btrim(COALESCE(NEW.report->>'outstanding',''));
  IF summary='' OR length(summary)>5000 OR length(outstanding)>5000 OR jsonb_typeof(NEW.report->'deliveries') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Add a summary and a result for every in-scope row.'; END IF;
  open_tasks:=EXISTS(SELECT 1 FROM public.plan_steps WHERE client_id=NEW.client_id AND status<>'done' AND NOT scope_item_ids && ARRAY['go-live-report','handover']);
  IF open_tasks AND today<cutoff THEN RAISE EXCEPTION 'Finish the onboarding tasks, or wait until the onboarding period ends on %, before saving the Go-Live Report.',to_char(cutoff,'DD Mon YYYY'); END IF;
  IF open_tasks AND outstanding='' THEN RAISE EXCEPTION 'Explain the unfinished work and its next steps in the Go-Live Report.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(snapshot.scope->'items') WHERE value->'included'='true'::jsonb LOOP
    expected:=expected||jsonb_build_array(jsonb_build_object('key','item:'||(item->>'id'),'label',item->>'label','agreed',CASE WHEN private.cof_value_specified(item->>'quantity') THEN item->>'quantity' ELSE 'Included' END));
  END LOOP;
  IF jsonb_array_length(NEW.report->'deliveries')<>jsonb_array_length(expected) OR (SELECT count(*)<>count(DISTINCT value->>'key') FROM jsonb_array_elements(NEW.report->'deliveries')) THEN RAISE EXCEPTION 'Record one result for every in-scope row.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(expected) LOOP
    SELECT value INTO submitted FROM jsonb_array_elements(NEW.report->'deliveries') WHERE value->>'key'=item->>'key';
    IF submitted IS NULL OR submitted->>'status' IS NULL OR submitted->>'status' NOT IN ('configured','partial','not_configured') THEN RAISE EXCEPTION 'Choose a result for %.',item->>'label'; END IF;
    IF jsonb_typeof(COALESCE(submitted->'delivered','""'::jsonb)) IS DISTINCT FROM 'string' OR length(submitted->>'delivered')>200 OR jsonb_typeof(COALESCE(submitted->'notes','""'::jsonb)) IS DISTINCT FROM 'string' OR length(submitted->>'notes')>2000 THEN RAISE EXCEPTION 'The delivered amount or note for % is invalid.',item->>'label'; END IF;
    IF submitted->>'status'<>'configured' AND NULLIF(btrim(COALESCE(submitted->>'notes','')),'') IS NULL THEN RAISE EXCEPTION 'Add a note on what is outstanding for %.',item->>'label'; END IF;
    clean:=clean||jsonb_build_array(item||jsonb_build_object('status',submitted->>'status','delivered',btrim(COALESCE(submitted->>'delivered','')),'notes',btrim(COALESCE(submitted->>'notes',''))));
  END LOOP;
  SELECT COALESCE(jsonb_agg(to_jsonb(d)||jsonb_build_object('route',CASE WHEN d.received_on>cutoff OR (d.received_on IS NULL AND today>cutoff) THEN 'professional_support' ELSE 'onboarding' END) ORDER BY d.dependency_key),'[]'::jsonb) INTO deps FROM public.client_dependencies d WHERE client_id=NEW.client_id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'step_name',s.step_name,'scope_item_ids',s.scope_item_ids,'ideated_day_range',s.ideated_day_range,'status',s.status,'real_date_completed',s.real_date_completed) ORDER BY s.step_order),'[]'::jsonb) INTO steps FROM public.plan_steps s WHERE client_id=NEW.client_id;
  NEW.report:=jsonb_build_object('version',2,'scope',snapshot.scope,'source',snapshot.source,'conditions',delivery.conditions,'fee_received_on',delivery.fee_received_on,'fee_reference',delivery.fee_reference,'period_end',cutoff,'summary',summary,'deliveries',clean,'outstanding',outstanding,'dependencies',deps,'steps',steps);
  NEW.created_by:=auth.uid(); NEW.created_at:=now();
  RETURN NEW;
END $$;

COMMIT;
