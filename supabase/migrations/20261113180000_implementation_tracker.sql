-- Implementation tracker: nothing blocks creating or editing an account any more.
-- A signed COF, scope document or Go-Live Report shows as a to-do instead of a database error.
-- Every account follows nine markers (Paid … Handed over to CSM); dates that change, such as the
-- go-live date, are logged with a reason; signed documents are kept as links.
BEGIN;

-- 1. Remove the hard blocks.
--    Clients no longer need the COF creation function, their products and kickoff are no longer tied
--    to the signed scope and fee receipt, handover no longer waits for the Go-Live Report, the old
--    task plan is no longer guarded, and the go-live date no longer waits for the fee receipt.
DROP TRIGGER IF EXISTS require_cof_workflow_create ON public.clients;
DROP TRIGGER IF EXISTS client_delivery_gate ON public.clients;
DROP TRIGGER IF EXISTS plan_delivery_gate ON public.plan_steps;
DROP TRIGGER IF EXISTS rollout_delivery_gate ON public.rollout_confirmations;
-- Data hygiene stays: a task belongs to one client.
CREATE OR REPLACE FUNCTION private.plan_step_stays()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.client_id IS DISTINCT FROM OLD.client_id THEN RAISE EXCEPTION 'Tasks cannot be moved to another client.'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.plan_step_stays() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER plan_step_stays BEFORE UPDATE OF client_id ON public.plan_steps FOR EACH ROW EXECUTE FUNCTION private.plan_step_stays();

-- Any member can create an account and name its implementation SPOC; editing stays with the SPOC or an admin.
DROP POLICY IF EXISTS clients_insert ON public.clients;
CREATE POLICY clients_insert ON public.clients FOR INSERT TO authenticated WITH CHECK (
  created_by = (SELECT auth.uid()) AND (SELECT private.workspace_role()) IN ('admin', 'member')
  AND (owner_id IS NULL OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = owner_id AND p.role IN ('admin', 'member')))
);

-- Sales and implementation both write notes on any account; only private notes stay with their author.
DROP POLICY IF EXISTS notes_insert ON public.client_notes;
CREATE POLICY notes_insert ON public.client_notes FOR INSERT TO authenticated WITH CHECK (
  author_id = (SELECT auth.uid()) AND (SELECT private.workspace_role()) IN ('admin', 'member')
);

-- 2. Account details used by the list and the account page.
ALTER TABLE public.clients
  ADD COLUMN stores_subscribed integer CHECK (stores_subscribed IS NULL OR stores_subscribed BETWEEN 0 AND 100000),
  ADD COLUMN mrr_usd numeric(12, 2) CHECK (mrr_usd IS NULL OR mrr_usd BETWEEN 0 AND 10000000),
  ADD COLUMN onboarding_period_days integer NOT NULL DEFAULT 30 CHECK (onboarding_period_days BETWEEN 1 AND 730),
  ADD COLUMN tentative_start date,
  ADD COLUMN rollout text NOT NULL DEFAULT 'single' CHECK (rollout IN ('single', 'phased')),
  ADD COLUMN cof_number text CHECK (cof_number IS NULL OR length(cof_number) <= 120),
  ADD COLUMN payment_reference text CHECK (payment_reference IS NULL OR length(payment_reference) <= 200),
  ADD COLUMN csm_name text CHECK (csm_name IS NULL OR length(csm_name) <= 120),
  -- Set by hand; otherwise the status follows the plan.
  ADD COLUMN hold_status text CHECK (hold_status IS NULL OR hold_status IN ('on_hold', 'cancelled'));

-- Stores from the old "company size" text ("20", "2 locations"); period from the signed scope, else 30 days.
UPDATE public.clients c SET stores_subscribed = NULLIF(substring(c.company_size FROM '\d+'), '')::integer
 WHERE c.company_size ~ '\d' AND length(substring(c.company_size FROM '\d+')) <= 6;
UPDATE public.clients c SET onboarding_period_days = (s.scope->>'implementationDays')::integer
  FROM public.client_scope s
 WHERE s.client_id = c.id AND (s.scope->>'implementationDays') ~ '^\d+$' AND (s.scope->>'implementationDays')::integer BETWEEN 1 AND 730;
-- The account manager a client was handed over to is its Customer Success Manager.
UPDATE public.clients SET csm_name = left(handed_over_to_kam, 120) WHERE handed_over_to_kam IS NOT NULL;

-- 3. The nine markers. A row means done, with its date and who ticked it.
CREATE TABLE public.client_markers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  marker text NOT NULL CHECK (marker IN ('paid', 'requested', 'received', 'configured', 'approved', 'trained', 'adopted', 'onboarded', 'handed_over')),
  done_on date NOT NULL DEFAULT current_date,
  done_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  done_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, marker)
);
CREATE TRIGGER stamp_client_marker BEFORE INSERT OR UPDATE ON public.client_markers FOR EACH ROW EXECUTE FUNCTION private.stamp_milestone();
ALTER TABLE public.client_markers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_markers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.client_markers TO authenticated;
GRANT UPDATE (done_on) ON public.client_markers TO authenticated;
CREATE POLICY markers_read ON public.client_markers FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY markers_insert ON public.client_markers FOR INSERT TO authenticated WITH CHECK (private.can_edit_client(client_id));
CREATE POLICY markers_update ON public.client_markers FOR UPDATE TO authenticated USING (private.can_edit_client(client_id)) WITH CHECK (private.can_edit_client(client_id));
CREATE POLICY markers_delete ON public.client_markers FOR DELETE TO authenticated USING (private.can_edit_client(client_id));
CREATE TRIGGER audit_client_markers AFTER INSERT OR UPDATE OR DELETE ON public.client_markers FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'marker', 'marker');

-- Carry over what the old plans recorded. Handed-over accounts finished everything, so a marker
-- with no date of its own is dated on the handover and labelled so: that date is not when the work
-- was done, and analytics leave it out of delays.
CREATE TEMP TABLE marker_seed (client_id uuid, marker text, done_on date, filled boolean NOT NULL DEFAULT false) ON COMMIT DROP;
INSERT INTO marker_seed
SELECT c.id, 'paid', COALESCE(d.fee_received_on, CASE WHEN NOT EXISTS (SELECT 1 FROM public.client_scope s WHERE s.client_id = c.id) THEN c.kickoff_date END)
  FROM public.clients c LEFT JOIN public.client_delivery d ON d.client_id = c.id;
INSERT INTO marker_seed
SELECT s.client_id, m.marker, max(s.real_date_completed)
  FROM public.plan_steps s
  JOIN (VALUES
    ('requested', '^(kick ?off)'), ('received', '^(client data collection|collect client inputs)'),
    ('approved', '^(configuration sign-off|validate configuration)'), ('trained', '^(admin & store user training|train users)'),
    ('onboarded', '^(health check|prepare the go-live report)'), ('handed_over', '^(kam handover|hand over)')
  ) AS m(marker, pattern) ON lower(s.step_name) ~ m.pattern
 WHERE s.status = 'done' AND s.real_date_completed IS NOT NULL
 GROUP BY s.client_id, m.marker;
-- Configuration counts only once every configuration task is done.
INSERT INTO marker_seed
SELECT s.client_id, 'configured', max(s.real_date_completed)
  FROM public.plan_steps s
 WHERE lower(s.step_name) ~ '^(platform configuration|configure |set up locations)'
 GROUP BY s.client_id
HAVING bool_and(s.status = 'done' AND s.real_date_completed IS NOT NULL);
INSERT INTO marker_seed SELECT client_id, 'requested', done_on FROM marker_seed WHERE marker = 'received';
INSERT INTO marker_seed
SELECT c.id, m.marker, c.handover_date, m.marker <> 'handed_over'
  FROM public.clients c CROSS JOIN unnest(ARRAY['paid', 'requested', 'received', 'configured', 'approved', 'trained', 'adopted', 'onboarded', 'handed_over']) AS m(marker)
 WHERE c.is_handed_over AND c.handover_date IS NOT NULL;
INSERT INTO public.client_markers (client_id, marker, done_on, done_by_name)
SELECT DISTINCT ON (client_id, marker) client_id, marker, done_on, CASE WHEN filled THEN 'Dated on the handover (carried over)' ELSE 'Carried over from the old plan' END
  FROM marker_seed WHERE done_on IS NOT NULL
 ORDER BY client_id, marker, filled, done_on;

-- 4. Signed documents, kept as links for now.
CREATE TABLE public.client_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('cof', 'scope', 'pao', 'msa', 'payment_receipt', 'purchase_order', 'nda', 'change_request', 'other')),
  reference text NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 200),
  signed_on date NOT NULL,
  title text CHECK (title IS NULL OR length(title) <= 200),
  url text NOT NULL CHECK (url ~* '^https?://' AND length(url) <= 2048),
  created_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_documents_client ON public.client_documents (client_id, signed_on DESC);
CREATE OR REPLACE FUNCTION private.stamp_document()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.created_by := auth.uid();
    NEW.created_by_name := (SELECT COALESCE(NULLIF(p.full_name, ''), p.email) FROM public.profiles p WHERE p.id = auth.uid());
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.stamp_document() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER stamp_client_document BEFORE INSERT ON public.client_documents FOR EACH ROW EXECUTE FUNCTION private.stamp_document();
ALTER TABLE public.client_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.client_documents TO authenticated;
CREATE POLICY documents_read ON public.client_documents FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY documents_insert ON public.client_documents FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY documents_delete ON public.client_documents FOR DELETE TO authenticated USING (private.can_edit_client(client_id) OR created_by = (SELECT auth.uid()));
CREATE TRIGGER audit_client_documents AFTER INSERT OR UPDATE OR DELETE ON public.client_documents FOR EACH ROW EXECUTE FUNCTION private.audit_row('clients', 'document', 'reference');

-- 5. Key dates can change, but each change after the first keeps the old value, the new one and why.
CREATE TABLE public.client_date_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  field text NOT NULL CHECK (field IN ('go_live', 'start', 'tentative_start', 'onboarding_period')),
  old_value text,
  new_value text,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  changed_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_by_name text,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_date_changes_client ON public.client_date_changes (client_id, changed_at DESC);
CREATE OR REPLACE FUNCTION private.stamp_date_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.changed_by := auth.uid();
    NEW.changed_by_name := (SELECT COALESCE(NULLIF(p.full_name, ''), p.email) FROM public.profiles p WHERE p.id = auth.uid());
  END IF;
  NEW.changed_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.stamp_date_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER stamp_client_date_change BEFORE INSERT ON public.client_date_changes FOR EACH ROW EXECUTE FUNCTION private.stamp_date_change();
ALTER TABLE public.client_date_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_date_changes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.client_date_changes TO authenticated;
CREATE POLICY date_changes_read ON public.client_date_changes FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY date_changes_insert ON public.client_date_changes FOR INSERT TO authenticated WITH CHECK (private.can_edit_client(client_id));

COMMIT;
