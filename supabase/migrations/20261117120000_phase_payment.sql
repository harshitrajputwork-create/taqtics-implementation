-- Phases are paid for one by one and end at Onboarding complete; the account is handed over once.
-- private.stamp_milestone only overwrites done_by when auth.uid() is set, so moved ticks keep who ticked them.
BEGIN;

-- 1b. A phase that has already started was paid for (no phase starts without payment), so it gets its own Paid,
--     dated on its start, when the account had been paid. The first phase is left to step 1, which keeps the real paid date.
INSERT INTO public.client_markers (client_id, phase_id, marker, done_on, done_by_name)
SELECT p.client_id, p.id, 'paid', p.actual_start, 'Carried over (dated on the phase start)'
FROM public.client_phases p
WHERE p.actual_start <= current_date
  AND p.id <> (SELECT f.id FROM public.client_phases f WHERE f.client_id = p.client_id ORDER BY f.position, f.created_at LIMIT 1)
  AND EXISTS (SELECT 1 FROM public.client_markers acct WHERE acct.client_id = p.client_id AND acct.phase_id IS NULL AND acct.marker = 'paid')
  AND NOT EXISTS (SELECT 1 FROM public.client_markers own WHERE own.client_id = p.client_id AND own.phase_id = p.id AND own.marker = 'paid');

-- 1. The account's Paid tick moves to its first phase, unless that phase already has its own Paid.
UPDATE public.client_markers m
SET phase_id = first.id
FROM (
  SELECT DISTINCT ON (client_id) id, client_id FROM public.client_phases ORDER BY client_id, position, created_at
) first
WHERE m.client_id = first.client_id
  AND m.phase_id IS NULL
  AND m.marker = 'paid'
  AND NOT EXISTS (SELECT 1 FROM public.client_markers own WHERE own.client_id = m.client_id AND own.phase_id = first.id AND own.marker = 'paid');

-- 2. Any account-level Paid left on a phased account (its first phase had its own) goes.
DELETE FROM public.client_markers m
WHERE m.phase_id IS NULL AND m.marker = 'paid'
  AND EXISTS (SELECT 1 FROM public.client_phases p WHERE p.client_id = m.client_id);

-- 3. A phase's "Handed to CSM" tick becomes its "Onboarding complete" tick, same date and person.
INSERT INTO public.client_markers (client_id, phase_id, marker, done_on, done_by, done_by_name)
SELECT h.client_id, h.phase_id, 'onboarded', h.done_on, h.done_by, h.done_by_name
FROM public.client_markers h
WHERE h.phase_id IS NOT NULL AND h.marker = 'handed_over'
  AND NOT EXISTS (SELECT 1 FROM public.client_markers o WHERE o.client_id = h.client_id AND o.phase_id = h.phase_id AND o.marker = 'onboarded');

DELETE FROM public.client_markers WHERE phase_id IS NOT NULL AND marker = 'handed_over';

COMMIT;
