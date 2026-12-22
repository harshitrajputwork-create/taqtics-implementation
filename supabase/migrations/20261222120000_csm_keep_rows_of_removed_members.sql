-- Removing someone in Team deleted every CSM record they had entered, and whatever others had added to it.
-- Keep the records and clear who entered them instead, as clients and trials do. Safe to run more than once.
BEGIN;

DO $$
DECLARE t text; c record;
BEGIN
  FOREACH t IN ARRAY ARRAY['csm_accounts', 'csm_billing_lines', 'csm_billing_counts', 'csm_invoices', 'csm_adjustments', 'csm_status_events', 'csm_save_plans', 'csm_icu_steps', 'csm_platform_days', 'csm_tenants', 'csm_count_emails'] LOOP
    FOR c IN SELECT con.conname FROM pg_constraint con
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
      WHERE con.contype = 'f' AND con.conrelid = format('public.%I', t)::regclass AND a.attname = 'created_by'
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', t, c.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN created_by DROP NOT NULL, ADD CONSTRAINT %I FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL', t, t || '_created_by_fkey');
  END LOOP;
END $$;

COMMIT;
