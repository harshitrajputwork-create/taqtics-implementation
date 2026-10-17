-- "Timezone vs IST" is gone from the app; the client page shows the country's UTC
-- offset and local time instead. Stop the creation function writing the old text,
-- then drop the stored values. The function is edited in place from its live
-- definition, so nothing else in it changes; it stops if any reference remains.
DO $fn$
DECLARE def text;
BEGIN
  def := pg_get_functiondef('private.create_implementation(jsonb, uuid, jsonb)'::regprocedure);
  IF position('tz_offset' IN def) = 0 THEN RETURN; END IF;
  def := replace(def, ', weekly_offs, tz_offset, billing_type', ', weekly_offs, billing_type');
  def := replace(def, 'NULLIF(client_fields->>''tz_offset'',''''), ', '');
  IF position('tz_offset' IN def) > 0 THEN RAISE EXCEPTION 'create_implementation still references tz_offset; update this migration.'; END IF;
  EXECUTE def;
END
$fn$;

ALTER TABLE public.clients DROP COLUMN IF EXISTS tz_offset;
