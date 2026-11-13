-- 1. A red flag on any client or trial, with a comment, so blockers stand out in the morning scrum.
--    Anyone in the workspace (admin or member) can raise or clear it, whoever owns the account.
-- 2. Lost trials record why; Completed trials record how the client felt about the trial.
BEGIN;

ALTER TABLE public.clients
  ADD COLUMN flagged boolean NOT NULL DEFAULT false,
  ADD COLUMN flag_note text CHECK (flag_note IS NULL OR length(flag_note) <= 1000),
  ADD COLUMN flagged_at timestamptz,
  ADD COLUMN flagged_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.trial_accounts
  ADD COLUMN flagged boolean NOT NULL DEFAULT false,
  ADD COLUMN flag_note text CHECK (flag_note IS NULL OR length(flag_note) <= 1000),
  ADD COLUMN flagged_at timestamptz,
  ADD COLUMN flagged_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN lost_reason text CHECK (lost_reason IS NULL OR length(lost_reason) <= 2000),
  ADD COLUMN client_sentiment text CHECK (client_sentiment IS NULL OR client_sentiment IN ('happy', 'neutral', 'unhappy'));

-- Clients are otherwise editable only by their owner or an admin, so the flag goes through this function.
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
  ELSIF p_kind = 'trial' THEN
    UPDATE public.trial_accounts SET flagged = p_flagged, flag_note = CASE WHEN p_flagged THEN note END,
      flagged_at = CASE WHEN p_flagged THEN now() END, flagged_by = CASE WHEN p_flagged THEN auth.uid() END
    WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'Unknown account type.';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_account_flag(text, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_account_flag(text, uuid, boolean, text) TO authenticated;

-- 3. The newest team note on each client and each trial, for the Notes column on the lists.
--    security_invoker keeps the notes' own read policy, so personal notes never show.
CREATE VIEW public.latest_account_notes WITH (security_invoker = true) AS
  (SELECT DISTINCT ON (client_id) 'client'::text AS kind, client_id AS account_id, content, author_name, created_at
     FROM public.client_notes WHERE client_id IS NOT NULL AND NOT is_personal
     ORDER BY client_id, created_at DESC)
  UNION ALL
  (SELECT DISTINCT ON (trial_account_id) 'trial'::text, trial_account_id, content, author_name, created_at
     FROM public.client_notes WHERE trial_account_id IS NOT NULL AND NOT is_personal
     ORDER BY trial_account_id, created_at DESC);
REVOKE ALL ON public.latest_account_notes FROM PUBLIC, anon;
GRANT SELECT ON public.latest_account_notes TO authenticated;

COMMIT;
