-- 1. A free trial's "Use" box ticks itself when the first client submission counts for it (not one by
--    anyone@taqtics.co), dated the day that submission came in (India time) and signed "Live submissions".
-- 2. Implementation accounts get live submissions too, from the same Taqtics webhook on their own subdomain.
-- 3. system_runs: how the scheduled jobs last went (store counts, API key check, Slack digest), for the
--    Health card in Settings.
BEGIN;

-- 1. Auto-tick "Use".
CREATE OR REPLACE FUNCTION private.stamp_milestone()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- A box ticked by live submissions keeps its "Live submissions" signature, whoever's edit set it off.
  IF auth.uid() IS NOT NULL AND COALESCE(current_setting('app.auto_tick', true), '') <> 'on' THEN
    NEW.done_by := auth.uid();
    NEW.done_by_name := (SELECT COALESCE(NULLIF(p.full_name, ''), p.email) FROM public.profiles p WHERE p.id = auth.uid());
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION private.tick_used_from_submissions()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM set_config('app.auto_tick', 'on', true);
  INSERT INTO public.trial_milestones (trial_account_id, milestone, done_on, done_by, done_by_name)
  SELECT ts.trial_account_id, 'used', min((ts.received_at AT TIME ZONE 'Asia/Kolkata')::date), NULL, 'Live submissions'
    FROM public.trial_submissions ts
   WHERE NOT ts.internal
   GROUP BY ts.trial_account_id
  ON CONFLICT (trial_account_id, milestone) DO NOTHING;
  PERFORM set_config('app.auto_tick', '', true);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.tick_used_from_submissions() FROM PUBLIC, anon, authenticated;

-- A new submission, a use case naming its form, or the trial's URL pointing at the account can each make
-- a client submission count for a trial.
CREATE TRIGGER tick_used_on_submission AFTER INSERT ON public.account_submissions FOR EACH STATEMENT EXECUTE FUNCTION private.tick_used_from_submissions();
CREATE TRIGGER tick_used_on_use_case AFTER INSERT OR UPDATE ON public.trial_use_cases FOR EACH STATEMENT EXECUTE FUNCTION private.tick_used_from_submissions();
CREATE TRIGGER tick_used_on_trial_url AFTER UPDATE OF trial_url ON public.trial_accounts FOR EACH STATEMENT EXECUTE FUNCTION private.tick_used_from_submissions();

-- Trials that already have client submissions.
SELECT set_config('app.auto_tick', 'on', true);
INSERT INTO public.trial_milestones (trial_account_id, milestone, done_on, done_by, done_by_name)
SELECT ts.trial_account_id, 'used', min((ts.received_at AT TIME ZONE 'Asia/Kolkata')::date), NULL, 'Live submissions'
  FROM public.trial_submissions ts WHERE NOT ts.internal GROUP BY ts.trial_account_id
ON CONFLICT (trial_account_id, milestone) DO NOTHING;
SELECT set_config('app.auto_tick', '', true);

-- 2. Implementation accounts: every submission on the account's own subdomain.
CREATE VIEW public.client_submissions WITH (security_invoker = true) AS
SELECT c.id AS client_id, s.*
FROM public.clients c
JOIN public.account_submissions s ON s.subdomain = private.taqtics_subdomain(c.account_url);

CREATE VIEW public.client_submission_stats WITH (security_invoker = true) AS
SELECT client_id,
  count(*)::int AS total,
  (count(*) FILTER (WHERE (received_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date))::int AS today,
  (count(*) FILTER (WHERE received_at >= now() - interval '7 days'))::int AS week,
  max(received_at) AS last_at,
  (count(DISTINCT COALESCE(NULLIF(btrim(form_id), ''), process_title)))::int AS forms,
  round(avg(compliance), 1) AS avg_compliance
FROM public.client_submissions
WHERE NOT internal
GROUP BY client_id;

GRANT SELECT ON public.client_submissions, public.client_submission_stats TO authenticated;

-- 3. Scheduled job health: one row per job, replaced on each run. Written with the database URL or the
--    service key only.
CREATE TABLE public.system_runs (
  job text PRIMARY KEY CHECK (job ~ '^[a-z0-9-]{1,40}$'),
  ran_at timestamptz NOT NULL DEFAULT now(),
  ok boolean NOT NULL,
  summary text CHECK (summary IS NULL OR length(summary) <= 500),
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.system_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.system_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.system_runs TO authenticated;
CREATE POLICY system_runs_read ON public.system_runs FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));

COMMIT;
