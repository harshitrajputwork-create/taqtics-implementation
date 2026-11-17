-- Go-Live Confirmation Report: one per account, and one per phase of a phased account.
-- The report itself is built from what the account already records (dates, markers, scope rows,
-- documents, changes, blockers); this table keeps only what people write into it, and it stays
-- editable. It works for every account, whether or not it was created from a COF.
BEGIN;

CREATE TABLE public.client_go_live_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  phase_id uuid,
  summary text CHECK (summary IS NULL OR length(summary) <= 5000),
  configured text CHECK (configured IS NULL OR length(configured) <= 5000),
  outstanding text CHECK (outstanding IS NULL OR length(outstanding) <= 5000),
  client_feedback text CHECK (client_feedback IS NULL OR length(client_feedback) <= 5000),
  notes text CHECK (notes IS NULL OR length(notes) <= 5000),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_go_live_confirmations_phase FOREIGN KEY (phase_id, client_id) REFERENCES public.client_phases (id, client_id) ON DELETE CASCADE,
  CONSTRAINT client_go_live_confirmations_one UNIQUE NULLS NOT DISTINCT (client_id, phase_id)
);

CREATE OR REPLACE FUNCTION private.stamp_go_live_confirmation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.updated_by := auth.uid();
    NEW.updated_by_name := (SELECT COALESCE(NULLIF(p.full_name, ''), p.email) FROM public.profiles p WHERE p.id = auth.uid());
  END IF;
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN NEW.created_at := now(); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.stamp_go_live_confirmation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER stamp_go_live_confirmation BEFORE INSERT OR UPDATE ON public.client_go_live_confirmations FOR EACH ROW EXECUTE FUNCTION private.stamp_go_live_confirmation();

ALTER TABLE public.client_go_live_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_go_live_confirmations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.client_go_live_confirmations TO authenticated;
GRANT UPDATE (summary, configured, outstanding, client_feedback, notes) ON public.client_go_live_confirmations TO authenticated;
CREATE POLICY go_live_confirmations_read ON public.client_go_live_confirmations FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY go_live_confirmations_insert ON public.client_go_live_confirmations FOR INSERT TO authenticated WITH CHECK (private.can_edit_client(client_id));
CREATE POLICY go_live_confirmations_update ON public.client_go_live_confirmations FOR UPDATE TO authenticated USING (private.can_edit_client(client_id)) WITH CHECK (private.can_edit_client(client_id));
CREATE TRIGGER audit_client_go_live_confirmations AFTER INSERT OR UPDATE OR DELETE ON public.client_go_live_confirmations FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'Go-Live Confirmation Report', NULL);

COMMIT;
