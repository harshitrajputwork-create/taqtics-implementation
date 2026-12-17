-- A catch-up meeting between Use and the closure call: a quick call to hear challenges or changes early.
BEGIN;

ALTER TABLE public.trial_milestones DROP CONSTRAINT trial_milestones_milestone_check;
ALTER TABLE public.trial_milestones ADD CONSTRAINT trial_milestones_milestone_check
  CHECK (milestone IN ('configured', 'trained', 'used', 'catch_up', 'closure_call', 'ended'));

COMMIT;
