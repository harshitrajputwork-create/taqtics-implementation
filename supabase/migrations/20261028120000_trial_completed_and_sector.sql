-- Free trials run for about a week. When the trial period is over but the client is still deciding,
-- the trial is "Completed": its end date is the completion date and the sales team adds a remark.
-- Trials also get a sector (Retail, F&B …), as clients have.
BEGIN;

DO $$
DECLARE c record;
BEGIN
  -- The status check was declared inline when the table was created; drop it whatever its name.
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.trial_accounts'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%status%Stalled%'
  LOOP
    EXECUTE format('ALTER TABLE public.trial_accounts DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.trial_accounts ADD CONSTRAINT trial_accounts_status_check
  CHECK (status IN ('Active', 'Completed', 'Stalled', 'Converted', 'Lost'));

ALTER TABLE public.trial_accounts
  ADD COLUMN industry text CHECK (industry IS NULL OR length(industry) <= 120),
  ADD COLUMN sales_remark text CHECK (sales_remark IS NULL OR length(sales_remark) <= 2000);

COMMIT;
