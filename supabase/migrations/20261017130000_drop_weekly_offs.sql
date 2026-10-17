-- Weekly offs were removed from client details on 15 October. Stop the creation
-- function writing them (edited in place from its live definition), then drop the column.
DO $fn$
DECLARE def text;
BEGIN
  def := pg_get_functiondef('private.create_implementation(jsonb, uuid, jsonb)'::regprocedure);
  IF position('weekly_offs' IN def) = 0 THEN RETURN; END IF;
  def := replace(def, ', weekly_offs, billing_type', ', billing_type');
  def := replace(def, 'NULLIF(client_fields->>''weekly_offs'',''''), ', '');
  IF position('weekly_offs' IN def) > 0 THEN RAISE EXCEPTION 'create_implementation still references weekly_offs; update this migration.'; END IF;
  EXECUTE def;
END
$fn$;

ALTER TABLE public.clients DROP COLUMN IF EXISTS weekly_offs;
