-- Submissions by anyone@taqtics.co (our own test runs) are listed on the trial but no longer counted:
-- totals, today, last 7 days, forms used, average compliance and the last submission time cover the
-- client's submissions only. Same columns as before, so the app needs no change to read it.
BEGIN;

CREATE OR REPLACE VIEW public.trial_submission_stats WITH (security_invoker = true) AS
SELECT trial_account_id,
  count(*)::int AS total,
  (count(*) FILTER (WHERE (received_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date))::int AS today,
  (count(*) FILTER (WHERE received_at >= now() - interval '7 days'))::int AS week,
  max(received_at) AS last_at,
  (count(DISTINCT COALESCE(NULLIF(btrim(form_id), ''), process_title)))::int AS forms,
  round(avg(compliance), 1) AS avg_compliance
FROM public.trial_submissions
WHERE NOT internal
GROUP BY trial_account_id;

-- Forms seen on each subdomain: the count is client submissions only; the form is still listed when
-- only the Taqtics team has submitted it, so it can be assigned.
CREATE OR REPLACE VIEW public.account_submission_forms WITH (security_invoker = true) AS
SELECT s.subdomain, s.form_id, s.process_title, (count(*) FILTER (WHERE NOT s.internal))::int AS submissions, max(s.received_at) AS last_at,
  EXISTS (SELECT 1 FROM public.trial_submissions ts WHERE ts.id = (array_agg(s.id))[1]) AS claimed
FROM public.account_submissions s
GROUP BY s.subdomain, s.form_id, s.process_title;

GRANT SELECT ON public.trial_submission_stats, public.account_submission_forms TO authenticated;

COMMIT;
