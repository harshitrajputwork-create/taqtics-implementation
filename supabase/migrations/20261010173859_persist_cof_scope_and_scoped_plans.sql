BEGIN;

-- Validate the stored snapshot too: authenticated owners can insert through
-- the Data API without using the creation RPC. No table reads or privileges
-- are needed, so this validator is immutable and uses the caller's rights.
CREATE FUNCTION private.valid_cof_snapshot(source_data jsonb, scope_data jsonb, warning_data jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  item jsonb;
  field text;
  client_modules text[];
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
  IF scope_data->'version' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(scope_data->'reference') IS DISTINCT FROM 'string' OR length(scope_data->>'reference') > 160 THEN RAISE EXCEPTION 'COF scope version or reference is invalid.'; END IF;
  IF NOT scope_data ? 'implementationDays' OR jsonb_typeof(scope_data->'implementationDays') NOT IN ('number','null') THEN RAISE EXCEPTION 'Implementation period is invalid.'; END IF;
  IF scope_data->'implementationDays' <> 'null'::jsonb THEN
    IF (scope_data->>'implementationDays') !~ '^[0-9]{1,3}$' OR (scope_data->>'implementationDays')::integer NOT BETWEEN 1 AND 366 THEN RAISE EXCEPTION 'Implementation period must be between 1 and 366 days.'; END IF;
  END IF;
  IF jsonb_typeof(scope_data->'client') IS DISTINCT FROM 'object' OR jsonb_typeof(scope_data->'contacts') IS DISTINCT FROM 'object' OR jsonb_typeof(scope_data->'training') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'COF client, contacts and training are required.'; END IF;
  FOREACH field IN ARRAY ARRAY['name','country','accountUrl','salesSpoc'] LOOP
    IF jsonb_typeof(scope_data->'client'->field) IS DISTINCT FROM 'string' OR length(scope_data->'client'->>field) > 2048 THEN RAISE EXCEPTION 'COF client fields are invalid.'; END IF;
  END LOOP;
  IF NULLIF(btrim(scope_data->'client'->>'name'),'') IS NULL OR length(scope_data->'client'->>'name') > 200 THEN RAISE EXCEPTION 'COF client name is invalid.'; END IF;
  IF length(scope_data->'client'->>'country') > 100 OR length(scope_data->'client'->>'salesSpoc') > 120 THEN RAISE EXCEPTION 'COF client fields are too long.'; END IF;
  IF scope_data->'client'->>'accountUrl' <> '' AND scope_data->'client'->>'accountUrl' !~* '^https?://' THEN RAISE EXCEPTION 'COF account URL must use HTTP or HTTPS.'; END IF;
  FOREACH field IN ARRAY ARRAY['clientSpoc','projectManager'] LOOP
    IF jsonb_typeof(scope_data->'contacts'->field) IS DISTINCT FROM 'string' OR length(scope_data->'contacts'->>field) > 2000 THEN RAISE EXCEPTION 'COF contact fields are invalid.'; END IF;
  END LOOP;
  FOREACH field IN ARRAY ARRAY['audience','batches','languages','notes'] LOOP
    IF jsonb_typeof(scope_data->'training'->field) IS DISTINCT FROM 'string' OR length(scope_data->'training'->>field) > 2000 THEN RAISE EXCEPTION 'COF training fields are invalid.'; END IF;
  END LOOP;
  IF length(scope_data->'training'->>'batches') > 100 OR length(scope_data->'training'->>'languages') > 200 THEN RAISE EXCEPTION 'COF training fields are too long.'; END IF;
  IF jsonb_typeof(scope_data->'modules') IS DISTINCT FROM 'array' OR jsonb_typeof(scope_data->'volumes') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'COF products and quantities must be lists.'; END IF;
  IF jsonb_array_length(scope_data->'modules') NOT BETWEEN 1 AND 40 OR jsonb_array_length(scope_data->'volumes') > 40 THEN RAISE EXCEPTION 'COF contains too many products or quantities.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(scope_data->'modules') LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'COF product is invalid.'; END IF;
    FOREACH field IN ARRAY ARRAY['id','label','inScope','notes'] LOOP
      IF jsonb_typeof(item->field) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'COF product fields must be text.'; END IF;
    END LOOP;
    IF NULLIF(btrim(item->>'id'),'') IS NULL OR length(item->>'id') > 80 OR NULLIF(btrim(item->>'label'),'') IS NULL OR length(item->>'label') > 120 OR item->>'inScope' NOT IN ('yes','no','confirm') OR length(item->>'notes') > 2000 THEN RAISE EXCEPTION 'COF product or scope selection is invalid.'; END IF;
  END LOOP;
  IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(scope_data->'modules')) <> jsonb_array_length(scope_data->'modules') THEN RAISE EXCEPTION 'COF products contain duplicate IDs.'; END IF;
  SELECT array_agg(value->>'label') INTO client_modules FROM jsonb_array_elements(scope_data->'modules') WHERE value->>'inScope' = 'yes';
  IF COALESCE(cardinality(client_modules),0) = 0 THEN RAISE EXCEPTION 'Select at least one product that is in scope.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(scope_data->'volumes') LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'COF quantity is invalid.'; END IF;
    FOREACH field IN ARRAY ARRAY['key','label','quantity','notes'] LOOP
      IF jsonb_typeof(item->field) IS DISTINCT FROM 'string' OR length(item->>field) > 2000 THEN RAISE EXCEPTION 'COF quantity fields are invalid.'; END IF;
    END LOOP;
    IF NULLIF(btrim(item->>'key'),'') IS NULL OR length(item->>'key') > 80 OR NULLIF(btrim(item->>'label'),'') IS NULL OR length(item->>'label') > 120 OR length(item->>'quantity') > 100 THEN RAISE EXCEPTION 'COF quantity ID, label or amount is invalid.'; END IF;
  END LOOP;
  IF (SELECT count(DISTINCT value->>'key') FROM jsonb_array_elements(scope_data->'volumes')) <> jsonb_array_length(scope_data->'volumes') THEN RAISE EXCEPTION 'COF quantities contain duplicate IDs.'; END IF;
  IF jsonb_array_length(warning_data) > 50 THEN RAISE EXCEPTION 'COF has too many warnings.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(warning_data) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'string' OR length(item #>> '{}') > 2000 THEN RAISE EXCEPTION 'COF warnings must be text.'; END IF;
  END LOOP;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION private.valid_cof_snapshot(jsonb,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.valid_cof_snapshot(jsonb,jsonb,jsonb) TO authenticated;

-- The reviewed scope is an internal, immutable snapshot. The original file is
-- not stored: its digest, Annexure excerpt and source metadata identify it.
CREATE TABLE public.client_scope (
  client_id uuid PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  source jsonb NOT NULL CHECK (jsonb_typeof(source) = 'object'),
  scope jsonb NOT NULL CHECK (jsonb_typeof(scope) = 'object'),
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(warnings) = 'array'),
  imported_by uuid NOT NULL DEFAULT auth.uid(),
  imported_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_scope_snapshot_valid CHECK (private.valid_cof_snapshot(source, scope, warnings))
);
CREATE UNIQUE INDEX client_scope_source_sha256 ON public.client_scope (lower(source->>'sha256'));
-- Revised COFs may keep their reference; only identical document bytes collide.
ALTER TABLE public.client_scope ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_scope FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.client_scope TO authenticated;
GRANT INSERT (client_id, source, scope, warnings, imported_by) ON public.client_scope TO authenticated;
CREATE POLICY scope_read ON public.client_scope FOR SELECT TO authenticated
  USING ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY scope_insert ON public.client_scope FOR INSERT TO authenticated
  WITH CHECK (imported_by = (SELECT auth.uid()) AND private.can_edit_client(client_id));

ALTER TABLE public.plan_steps ADD COLUMN scope_item_ids text[] NOT NULL DEFAULT '{}';

-- Keep the existing signature so older callers still use configured templates.
-- Every write runs with the caller's RLS permissions and in one transaction.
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
    -- A repeated successful conversion returns its client before duplicate-file
    -- detection. The row lock also serializes concurrent conversion attempts.
    IF existing_id IS NOT NULL THEN RETURN existing_id; END IF;
  END IF;

  IF client_fields ? 'cof_scope' THEN
    envelope := client_fields->'cof_scope';
    IF jsonb_typeof(envelope) IS DISTINCT FROM 'object' OR octet_length(envelope::text) > 200000 THEN RAISE EXCEPTION 'COF scope is invalid or too large.'; END IF;
    source_data := envelope->'source'; scope_data := envelope->'scope'; warning_data := envelope->'warnings';
    PERFORM private.valid_cof_snapshot(source_data, scope_data, warning_data);
    IF btrim(scope_data->'client'->>'name') IS DISTINCT FROM btrim(client_fields->>'name') THEN RAISE EXCEPTION 'COF client name must match the client being created.'; END IF;
    SELECT array_agg(value->>'label') INTO client_modules FROM jsonb_array_elements(scope_data->'modules') WHERE value->>'inScope' = 'yes';
    steps_data := client_fields->'scoped_steps';
    IF jsonb_typeof(steps_data) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'A scoped implementation plan is required.'; END IF;
    IF jsonb_array_length(steps_data) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'The implementation plan needs between 1 and 100 tasks.'; END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(steps_data) LOOP
      position := position + 1;
      IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR jsonb_typeof(item->'step_name') IS DISTINCT FROM 'string' OR NULLIF(btrim(item->>'step_name'),'') IS NULL OR length(item->>'step_name') > 200 OR jsonb_typeof(item->'description') IS DISTINCT FROM 'string' OR length(item->>'description') > 5000 THEN RAISE EXCEPTION 'Implementation task name or description is invalid.'; END IF;
      IF item->'step_order' IS DISTINCT FROM to_jsonb(position) THEN RAISE EXCEPTION 'Implementation tasks must be in consecutive order.'; END IF;
      IF jsonb_typeof(item->'ideated_day_range') IS DISTINCT FROM 'string' OR length(item->>'ideated_day_range') > 30 THEN RAISE EXCEPTION 'Implementation task day range is invalid.'; END IF;
      range_parts := regexp_match(item->>'ideated_day_range', '^\s*[dD]?([0-9]{1,4})\s*(?:[-–—]\s*[dD]?([0-9]{1,4}))?\s*$');
      IF range_parts IS NULL THEN RAISE EXCEPTION 'Implementation task day range is invalid.'; END IF;
      start_day := range_parts[1]::integer; end_day := COALESCE(range_parts[2],range_parts[1])::integer;
      IF start_day < 1 OR end_day < start_day OR end_day > 3660 THEN RAISE EXCEPTION 'Implementation task day range is invalid.'; END IF;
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
REVOKE ALL ON FUNCTION public.create_implementation(jsonb,uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_implementation(jsonb,uuid,jsonb) TO authenticated;

-- A distinct endpoint lets the app fail closed on databases that have not yet
-- applied this migration. The legacy RPC ignored unknown JSON fields.
CREATE FUNCTION public.create_implementation_from_cof(client_fields jsonb, from_trial uuid DEFAULT NULL, fallback_steps jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF jsonb_typeof(client_fields->'cof_scope') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'A reviewed COF scope is required to create this client.';
  END IF;
  RETURN public.create_implementation(client_fields, from_trial, fallback_steps);
END $$;
REVOKE ALL ON FUNCTION public.create_implementation_from_cof(jsonb,uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_implementation_from_cof(jsonb,uuid,jsonb) TO authenticated;
COMMIT;
