-- Clients are created only through public.create_implementation_with_cof_workflow,
-- which requires a signed COF, its delivery conditions and the required plan tasks.
-- The functions it builds on move to the private schema, which the web API does not
-- expose, so a signed-in user can no longer call them to create a client without a COF.
-- Existing grants move with the functions.
ALTER FUNCTION public.create_implementation(jsonb, uuid, jsonb) SET SCHEMA private;
ALTER FUNCTION public.create_implementation_from_cof(jsonb, uuid, jsonb) SET SCHEMA private;
ALTER FUNCTION public.create_implementation_from_signed_cof(jsonb, uuid, jsonb) SET SCHEMA private;

CREATE OR REPLACE FUNCTION private.create_implementation_from_cof(client_fields jsonb, from_trial uuid DEFAULT NULL, fallback_steps jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF jsonb_typeof(client_fields->'cof_scope') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'A reviewed COF scope is required to create this client.';
  END IF;
  RETURN private.create_implementation(client_fields, from_trial, fallback_steps);
END $$;

CREATE OR REPLACE FUNCTION private.create_implementation_from_signed_cof(client_fields jsonb, from_trial uuid DEFAULT NULL, fallback_steps jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(private.workspace_role(),'') NOT IN ('member','admin') THEN RAISE EXCEPTION 'Only members and admins can create clients.'; END IF;
  IF jsonb_typeof(client_fields->'cof_scope') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'A reviewed COF scope is required to create this client.'; END IF;
  PERFORM private.valid_cof_snapshot(client_fields->'cof_scope'->'source', client_fields->'cof_scope'->'scope', client_fields->'cof_scope'->'warnings');
  PERFORM private.validate_signed_cof(client_fields->'cof_scope'->'source', client_fields->'cof_scope'->'scope', auth.uid());
  RETURN private.create_implementation_from_cof(client_fields, from_trial, fallback_steps);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_implementation_with_cof_workflow(client_fields jsonb, from_trial uuid DEFAULT NULL, fallback_steps jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE created_id uuid;
BEGIN
  PERFORM private.validate_delivery_conditions(client_fields->'cof_scope'->'scope'->'conditions', client_fields->'cof_scope'->'source'->>'excerpt');
  created_id := private.create_implementation_from_signed_cof(jsonb_set(client_fields, '{kickoff_date}', 'null'::jsonb), from_trial, fallback_steps);
  PERFORM private.validate_workflow_plan(created_id);
  RETURN created_id;
END $$;
