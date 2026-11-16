-- The free trial tracker: store counts, monthly value and trial length on each trial, five milestone
-- boxes, a use-case list, and sales/implementation notes with blockers.
BEGIN;

-- 1. Size and length of each trial. Trials run 5 days unless set otherwise; the end of a running
--    trial is its start date plus this period, so the old target end date of active trials moves here.
ALTER TABLE public.trial_accounts
  ADD COLUMN stores_in_trial integer CHECK (stores_in_trial IS NULL OR stores_in_trial BETWEEN 0 AND 100000),
  ADD COLUMN total_stores integer CHECK (total_stores IS NULL OR total_stores BETWEEN 0 AND 100000),
  ADD COLUMN mrr_usd numeric(12, 2) CHECK (mrr_usd IS NULL OR mrr_usd BETWEEN 0 AND 10000000),
  ADD COLUMN trial_period_days integer NOT NULL DEFAULT 5 CHECK (trial_period_days BETWEEN 1 AND 365),
  ADD CONSTRAINT trial_stores_within_total CHECK (stores_in_trial IS NULL OR total_stores IS NULL OR stores_in_trial <= total_stores);

UPDATE public.trial_accounts
   SET trial_period_days = LEAST(365, GREATEST(1, trial_end_date - trial_start_date))
 WHERE trial_start_date IS NOT NULL AND trial_end_date IS NOT NULL;
-- For a trial that is still running, the end date now only records when it actually ended.
UPDATE public.trial_accounts SET trial_end_date = NULL WHERE status IN ('Active', 'Stalled');

-- 2. The implementation SPOC (owner) can be anyone in the team when a trial is created:
--    sales request the trial and name who sets it up. Reassigning later is unchanged.
CREATE OR REPLACE FUNCTION private.guard_trial_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.converted_client_id IS NOT NULL OR NEW.status = 'Converted' THEN
    RAISE EXCEPTION 'Use Convert to implementation to link this trial to a client.';
  END IF;
  IF NEW.owner_id IS NOT NULL AND NEW.owner_id <> auth.uid() AND NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = NEW.owner_id AND p.role IN ('admin', 'member')
  ) THEN
    RAISE EXCEPTION 'Choose a member or admin as the implementation SPOC.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_trial_insert() FROM PUBLIC, anon, authenticated;

-- 3. Milestones: Configured, Training call, Usage, Closure call, Ended. Each is ticked on its own,
--    in any order; a row means done, with the date and who ticked it.
CREATE TABLE public.trial_milestones (
  trial_account_id uuid NOT NULL REFERENCES public.trial_accounts(id) ON DELETE CASCADE,
  milestone text NOT NULL CHECK (milestone IN ('configured', 'trained', 'used', 'closure_call', 'ended')),
  done_on date NOT NULL DEFAULT current_date,
  done_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  done_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trial_account_id, milestone)
);
CREATE OR REPLACE FUNCTION private.stamp_milestone()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.done_by := auth.uid();
    NEW.done_by_name := (SELECT COALESCE(NULLIF(p.full_name, ''), p.email) FROM public.profiles p WHERE p.id = auth.uid());
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.stamp_milestone() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER stamp_trial_milestone BEFORE INSERT OR UPDATE ON public.trial_milestones FOR EACH ROW EXECUTE FUNCTION private.stamp_milestone();
ALTER TABLE public.trial_milestones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trial_milestones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.trial_milestones TO authenticated;
GRANT UPDATE (done_on) ON public.trial_milestones TO authenticated;
CREATE POLICY milestones_read ON public.trial_milestones FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY milestones_insert ON public.trial_milestones FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY milestones_update ON public.trial_milestones FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member')) WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY milestones_delete ON public.trial_milestones FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE TRIGGER audit_trial_milestones AFTER INSERT OR UPDATE OR DELETE ON public.trial_milestones FOR EACH ROW EXECUTE FUNCTION private.audit_row('trials', 'milestone', 'milestone');

-- A trial already marked Completed has ended; record that milestone with its completion date.
INSERT INTO public.trial_milestones (trial_account_id, milestone, done_on, done_by, done_by_name)
SELECT t.id, 'ended', t.trial_end_date, t.owner_id, (SELECT COALESCE(NULLIF(p.full_name, ''), p.email) FROM public.profiles p WHERE p.id = t.owner_id)
  FROM public.trial_accounts t
 WHERE t.status IN ('Completed', 'Converted') AND t.trial_end_date IS NOT NULL;

-- 4. Use cases built for the trial: what the prospect asked for, which module, which form, who on
--    their side uses it, and how far it has got.
CREATE TABLE public.trial_use_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trial_account_id uuid NOT NULL REFERENCES public.trial_accounts(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 200),
  module text CHECK (module IS NULL OR length(module) <= 120),
  form_id text CHECK (form_id IS NULL OR length(form_id) <= 120),
  assigned_to text CHECK (assigned_to IS NULL OR length(assigned_to) <= 200),
  status text NOT NULL DEFAULT 'to_build' CHECK (status IN ('to_build', 'configured', 'shared', 'in_use', 'dropped')),
  details text CHECK (details IS NULL OR length(details) <= 2000),
  created_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trial_use_cases_trial ON public.trial_use_cases (trial_account_id, position);
ALTER TABLE public.trial_use_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trial_use_cases FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.trial_use_cases TO authenticated;
GRANT UPDATE (position, title, module, form_id, assigned_to, status, details) ON public.trial_use_cases TO authenticated;
CREATE POLICY use_cases_read ON public.trial_use_cases FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY use_cases_insert ON public.trial_use_cases FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY use_cases_update ON public.trial_use_cases FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member')) WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY use_cases_delete ON public.trial_use_cases FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE TRIGGER audit_trial_use_cases AFTER INSERT OR UPDATE OR DELETE ON public.trial_use_cases FOR EACH ROW EXECUTE FUNCTION private.audit_row('trials', 'use case', 'title');

-- 5. Notes say whether they are from sales or implementation and what kind of contact it was.
--    A blocker note raises the account's flag; clearing the flag resolves its blocker notes.
ALTER TABLE public.client_notes
  ADD COLUMN note_team text CHECK (note_team IS NULL OR note_team IN ('sales', 'impl')),
  ADD COLUMN note_kind text CHECK (note_kind IS NULL OR note_kind IN ('note', 'meeting', 'call', 'email')),
  ADD COLUMN is_blocker boolean NOT NULL DEFAULT false,
  ADD COLUMN blocker_resolved_at timestamptz;

CREATE OR REPLACE FUNCTION public.set_account_flag(p_kind text, p_id uuid, p_flagged boolean, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF (SELECT private.workspace_role()) IS DISTINCT FROM 'admin' AND (SELECT private.workspace_role()) IS DISTINCT FROM 'member' THEN
    RAISE EXCEPTION 'Only workspace members can flag accounts.';
  END IF;
  IF length(note) > 1000 THEN RAISE EXCEPTION 'Keep the flag comment under 1,000 characters.'; END IF;
  IF p_kind = 'client' THEN
    UPDATE public.clients SET flagged = p_flagged, flag_note = CASE WHEN p_flagged THEN note END,
      flagged_at = CASE WHEN p_flagged THEN now() END, flagged_by = CASE WHEN p_flagged THEN auth.uid() END
    WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;
    IF NOT p_flagged THEN
      UPDATE public.client_notes SET blocker_resolved_at = now() WHERE client_id = p_id AND is_blocker AND blocker_resolved_at IS NULL;
    END IF;
  ELSIF p_kind = 'trial' THEN
    UPDATE public.trial_accounts SET flagged = p_flagged, flag_note = CASE WHEN p_flagged THEN note END,
      flagged_at = CASE WHEN p_flagged THEN now() END, flagged_by = CASE WHEN p_flagged THEN auth.uid() END
    WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;
    IF NOT p_flagged THEN
      UPDATE public.client_notes SET blocker_resolved_at = now() WHERE trial_account_id = p_id AND is_blocker AND blocker_resolved_at IS NULL;
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown account type.';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_account_flag(text, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_account_flag(text, uuid, boolean, text) TO authenticated;

COMMIT;
