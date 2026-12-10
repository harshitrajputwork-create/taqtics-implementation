-- Live submissions from Taqtics webhooks. Taqtics posts each process submission to the app's webhook;
-- the app (service key) stores it here against the account's subdomain.
-- A trial counts the submissions on its own subdomain. Several trials share demo accounts such as impl3,
-- so on a shared subdomain a submission counts for a trial only when one of its use cases names the form
-- (by Form ID or by title).
BEGIN;

CREATE TABLE public.account_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subdomain text NOT NULL CHECK (subdomain ~ '^[a-z0-9-]{1,63}$'),
  dedupe_key text NOT NULL CHECK (length(dedupe_key) <= 300),
  form_id text CHECK (form_id IS NULL OR length(form_id) <= 500),
  process_title text CHECK (process_title IS NULL OR length(process_title) <= 500),
  store_name text CHECK (store_name IS NULL OR length(store_name) <= 500),
  user_name text CHECK (user_name IS NULL OR length(user_name) <= 500),
  user_email text CHECK (user_email IS NULL OR length(user_email) <= 500),
  submitted_on text CHECK (submitted_on IS NULL OR length(submitted_on) <= 500),
  status text CHECK (status IS NULL OR length(status) <= 500),
  compliance numeric,
  score numeric,
  max_score numeric,
  non_compliances numeric,
  action_points numeric,
  payload jsonb,
  -- Submitted by someone at Taqtics (anyone@taqtics.co), e.g. while setting up or testing: no emails are sent for these.
  internal boolean GENERATED ALWAYS AS (COALESCE(lower(btrim(user_email)) LIKE '%@taqtics.co', false)) STORED,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subdomain, dedupe_key)
);
CREATE INDEX account_submissions_received ON public.account_submissions (subdomain, received_at DESC);
ALTER TABLE public.account_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_submissions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.account_submissions TO authenticated;
-- Everyone in the workspace reads; only the webhook (service key) writes.
CREATE POLICY account_submissions_read ON public.account_submissions FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);

CREATE OR REPLACE FUNCTION private.taqtics_subdomain(url text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT lower(substring(url FROM '^https?://([A-Za-z0-9-]{1,63})\.taqtics\.co(?:[/:?#]|$)'))
$$;
GRANT EXECUTE ON FUNCTION private.taqtics_subdomain(text) TO authenticated;

-- Each submission with the trial it counts for (a submission can count for no trial, or for several
-- trials that list the same form).
CREATE VIEW public.trial_submissions WITH (security_invoker = true) AS
WITH trial_subs AS (
  SELECT t.id, private.taqtics_subdomain(t.trial_url) AS subdomain FROM public.trial_accounts t
), shared AS (
  SELECT subdomain FROM trial_subs WHERE subdomain IS NOT NULL GROUP BY subdomain HAVING count(*) > 1
)
SELECT ts.id AS trial_account_id, s.*
FROM trial_subs ts
JOIN public.account_submissions s ON s.subdomain = ts.subdomain
WHERE ts.subdomain NOT IN (SELECT subdomain FROM shared)
   OR EXISTS (
     SELECT 1 FROM public.trial_use_cases u
     WHERE u.trial_account_id = ts.id AND u.status <> 'dropped' AND (
       (NULLIF(btrim(u.form_id), '') IS NOT NULL AND lower(btrim(u.form_id)) = lower(btrim(s.form_id)))
       OR (NULLIF(btrim(u.title), '') IS NOT NULL AND lower(btrim(u.title)) = lower(btrim(s.process_title)))
     )
   );

-- Per trial: total, today and last 7 days (India time), the last one, forms used, average compliance.
CREATE VIEW public.trial_submission_stats WITH (security_invoker = true) AS
SELECT trial_account_id,
  count(*)::int AS total,
  (count(*) FILTER (WHERE (received_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date))::int AS today,
  (count(*) FILTER (WHERE received_at >= now() - interval '7 days'))::int AS week,
  max(received_at) AS last_at,
  (count(DISTINCT COALESCE(NULLIF(btrim(form_id), ''), process_title)))::int AS forms,
  round(avg(compliance), 1) AS avg_compliance
FROM public.trial_submissions
GROUP BY trial_account_id;

-- Forms seen on each subdomain, and whether any trial claims them, so unclaimed ones can be assigned.
CREATE VIEW public.account_submission_forms WITH (security_invoker = true) AS
SELECT s.subdomain, s.form_id, s.process_title, count(*)::int AS submissions, max(s.received_at) AS last_at,
  EXISTS (SELECT 1 FROM public.trial_submissions ts WHERE ts.id = (array_agg(s.id))[1]) AS claimed
FROM public.account_submissions s
GROUP BY s.subdomain, s.form_id, s.process_title;

GRANT SELECT ON public.trial_submissions, public.trial_submission_stats, public.account_submission_forms TO authenticated;

COMMIT;
