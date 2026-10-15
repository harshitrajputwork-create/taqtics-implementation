-- The uploaded file is the signed COF, so creating a client no longer asks for
-- the signatory, signing date or a link to another copy. The confirming user
-- and time are still required. Records that include the older details (and
-- the local sandbox's simulated ones) are still checked.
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
  FOREACH field IN ARRAY ARRAY['status','confirmedBy','confirmedAt','method'] LOOP
    IF jsonb_typeof(agreement->field) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Signed COF agreement fields are invalid.'; END IF;
  END LOOP;
  FOREACH field IN ARRAY ARRAY['signedOn','signerName','documentUrl'] LOOP
    IF agreement ? field AND jsonb_typeof(agreement->field) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Signed COF agreement fields are invalid.'; END IF;
  END LOOP;
  IF agreement->>'status' <> 'signed' OR agreement->>'method' <> 'internal_review' OR agreement->>'confirmedBy' <> actor::text THEN RAISE EXCEPTION 'The signed COF must be confirmed by the current user.'; END IF;
  IF agreement ? 'signerName' AND (NULLIF(btrim(agreement->>'signerName'),'') IS NULL OR length(agreement->>'signerName') > 200) THEN RAISE EXCEPTION 'Client signer name must be 1 to 200 characters.'; END IF;
  IF agreement ? 'documentUrl' AND (length(agreement->>'documentUrl') > 2048 OR agreement->>'documentUrl' !~ '^https://[^/?#@[:space:]\\]+([/?#][^[:space:]\\]*)?$') THEN RAISE EXCEPTION 'The signed COF link must be a valid HTTPS address without login credentials.'; END IF;
  IF agreement ? 'signedOn' THEN
    IF agreement->>'signedOn' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'COF signing date must be a valid date.'; END IF;
    signed_on := (agreement->>'signedOn')::date;
    IF to_char(signed_on,'YYYY-MM-DD') <> agreement->>'signedOn' OR signed_on > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date THEN RAISE EXCEPTION 'COF signing date must be a valid date that is not in the future.'; END IF;
  END IF;
  IF agreement->>'confirmedAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$' THEN RAISE EXCEPTION 'COF confirmation time is invalid.'; END IF;
  confirmed_at := (agreement->>'confirmedAt')::timestamptz;
  IF confirmed_at < CURRENT_TIMESTAMP - interval '10 minutes' OR confirmed_at > CURRENT_TIMESTAMP + interval '1 minute' THEN RAISE EXCEPTION 'COF confirmation has expired. Review the signed COF again.'; END IF;
  IF NULLIF(btrim(scope_data->>'reference'),'') IS NULL THEN RAISE EXCEPTION 'The signed COF reference is required.'; END IF;
  IF scope_data->'implementationDays' IS NULL OR scope_data->'implementationDays' = 'null'::jsonb THEN RAISE EXCEPTION 'The signed COF must state the onboarding period.'; END IF;
END;
$$;
