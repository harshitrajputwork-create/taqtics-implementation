BEGIN;

-- Only new inserts require signed-agreement metadata. Earlier snapshots remain
-- immutable and readable, without retrospectively labelling them as signed.
CREATE FUNCTION private.cof_value_specified(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT NULLIF(btrim(value), '') IS NOT NULL AND btrim(value) !~* '^(?:[—–\-�●[:space:]]+|n/?a|not applicable|not included|no|none|0(?:\.0+)?|client to complete|to be (?:completed|confirmed).*|confirm|\[.*\]|\{.*\})$' AND btrim(value) !~* '^(?:tbd|tbc|unknown|to confirm|pending|not specified|not stated)(?:\y.*)?$';
$$;
REVOKE ALL ON FUNCTION private.cof_value_specified(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.cof_value_specified(text) TO authenticated;

CREATE FUNCTION private.validate_signed_cof(source_data jsonb, scope_data jsonb, actor uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  agreement jsonb := source_data->'agreement';
  field text;
  item jsonb;
  quantity_key text;
  quantity text;
  batches text;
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
  IF scope_data->'implementationDays' IS NULL OR scope_data->'implementationDays' = 'null'::jsonb THEN RAISE EXCEPTION 'The signed COF must state the implementation period.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(scope_data->'modules') LOOP
    IF item->>'inScope' = 'confirm' AND (item->>'id' <> 'other' OR item->>'label' <> 'Other Module / Product' OR private.cof_value_specified(item->>'notes')) THEN RAISE EXCEPTION 'Resolve all products marked Confirm against the signed COF.'; END IF;
    quantity_key := CASE item->>'id' WHEN 'tasks' THEN 'checklistTemplates' WHEN 'audits' THEN 'auditTemplates' WHEN 'issues' THEN 'issueCategories' ELSE NULL END;
    IF quantity_key IS NOT NULL THEN
      SELECT value->>'quantity' INTO quantity FROM jsonb_array_elements(scope_data->'volumes') WHERE value->>'key' = quantity_key;
      IF item->>'inScope' = 'yes' AND NOT COALESCE(private.cof_value_specified(quantity), false) THEN RAISE EXCEPTION 'Enter the agreed quantity for % from the signed COF.', item->>'label'; END IF;
      IF item->>'inScope' <> 'yes' AND COALESCE(private.cof_value_specified(quantity), false) THEN RAISE EXCEPTION '% has a quantity but is not included in the signed scope.', item->>'label'; END IF;
    END IF;
  END LOOP;
  batches := btrim(scope_data->'training'->>'batches');
  IF batches !~* '^(?:0(?:\.0+)?|none|no|not included|not applicable|n/?a)$' THEN
    IF NOT COALESCE(private.cof_value_specified(batches),false) THEN RAISE EXCEPTION 'Enter the agreed training batches, or 0 if training is excluded.'; END IF;
    IF NOT COALESCE(private.cof_value_specified(scope_data->'training'->>'audience'),false) OR NOT COALESCE(private.cof_value_specified(scope_data->'training'->>'languages'),false) THEN RAISE EXCEPTION 'Enter the agreed training audience and languages.'; END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.validate_signed_cof(jsonb,jsonb,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.validate_signed_cof(jsonb,jsonb,uuid) TO authenticated;

CREATE FUNCTION private.enforce_signed_cof_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  PERFORM private.valid_cof_snapshot(NEW.source, NEW.scope, NEW.warnings);
  PERFORM private.validate_signed_cof(NEW.source, NEW.scope, NEW.imported_by);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.enforce_signed_cof_insert() FROM PUBLIC, anon;
CREATE TRIGGER enforce_signed_cof_insert BEFORE INSERT ON public.client_scope
FOR EACH ROW EXECUTE FUNCTION private.enforce_signed_cof_insert();

-- Distinct RPC prevents an older database accepting an unverified draft.
CREATE FUNCTION public.create_implementation_from_signed_cof(client_fields jsonb, from_trial uuid DEFAULT NULL, fallback_steps jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(private.workspace_role(),'') NOT IN ('member','admin') THEN RAISE EXCEPTION 'Only members and admins can create clients.'; END IF;
  IF jsonb_typeof(client_fields->'cof_scope') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'A reviewed COF scope is required to create this client.'; END IF;
  PERFORM private.valid_cof_snapshot(client_fields->'cof_scope'->'source', client_fields->'cof_scope'->'scope', client_fields->'cof_scope'->'warnings');
  PERFORM private.validate_signed_cof(client_fields->'cof_scope'->'source', client_fields->'cof_scope'->'scope', auth.uid());
  RETURN public.create_implementation_from_cof(client_fields, from_trial, fallback_steps);
END;
$$;
REVOKE ALL ON FUNCTION public.create_implementation_from_signed_cof(jsonb,uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_implementation_from_signed_cof(jsonb,uuid,jsonb) TO authenticated;
COMMIT;
