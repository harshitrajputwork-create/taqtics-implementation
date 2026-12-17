-- How the deal ended, once a trial has finished: Closed - Won (the client is buying; convert it when the
-- account is set up) and Closed - Lost (the client did not buy). Lost stays for a trial that fell through.
BEGIN;

ALTER TABLE public.trial_accounts DROP CONSTRAINT trial_accounts_status_check;
ALTER TABLE public.trial_accounts ADD CONSTRAINT trial_accounts_status_check
  CHECK (status IN ('Active', 'Completed', 'Stalled', 'Converted', 'Lost', 'Closed - Won', 'Closed - Lost'));

COMMIT;
