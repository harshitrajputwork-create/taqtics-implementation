-- Phased roll-outs and the agreed scope.
-- A phased account activates stores and products in phases, each with its own MRR, implementation SPOC,
-- dates, go-live, Phase Activation Order and nine markers. The agreed scope is a list of rows (what was
-- agreed, what was delivered) that can be edited; a COF uploaded with its scope sheet prefills it.
BEGIN;

CREATE TABLE public.client_phases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 1,
  name text NOT NULL DEFAULT 'Phase' CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  adds text NOT NULL DEFAULT 'stores_products' CHECK (adds IN ('stores', 'products', 'stores_products')),
  scope_label text CHECK (scope_label IS NULL OR length(scope_label) <= 200),
  additional_stores integer CHECK (additional_stores IS NULL OR additional_stores BETWEEN 0 AND 100000),
  modules text[] NOT NULL DEFAULT '{}' CHECK (cardinality(modules) <= 40),
  mrr_usd numeric(12, 2) CHECK (mrr_usd IS NULL OR mrr_usd BETWEEN 0 AND 10000000),
  owner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  tentative_start date,
  actual_start date,
  onboarding_period_days integer NOT NULL DEFAULT 30 CHECK (onboarding_period_days BETWEEN 1 AND 730),
  go_live_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, client_id)
);
CREATE INDEX client_phases_client ON public.client_phases (client_id, position);
ALTER TABLE public.client_phases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_phases FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.client_phases TO authenticated;
GRANT UPDATE (position, name, adds, scope_label, additional_stores, modules, mrr_usd, owner_id, tentative_start, actual_start, onboarding_period_days, go_live_date) ON public.client_phases TO authenticated;
CREATE POLICY phases_read ON public.client_phases FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY phases_insert ON public.client_phases FOR INSERT TO authenticated WITH CHECK (private.can_edit_client(client_id));
CREATE POLICY phases_update ON public.client_phases FOR UPDATE TO authenticated USING (private.can_edit_client(client_id)) WITH CHECK (private.can_edit_client(client_id));
CREATE POLICY phases_delete ON public.client_phases FOR DELETE TO authenticated USING (private.can_edit_client(client_id));
CREATE TRIGGER audit_client_phases AFTER INSERT OR UPDATE OR DELETE ON public.client_phases FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'phase', 'name');

-- Markers, documents and dated changes can belong to one phase of the same account.
ALTER TABLE public.client_markers
  ADD COLUMN phase_id uuid,
  ADD CONSTRAINT client_markers_phase FOREIGN KEY (phase_id, client_id) REFERENCES public.client_phases (id, client_id) ON DELETE CASCADE,
  DROP CONSTRAINT client_markers_client_id_marker_key,
  ADD CONSTRAINT client_markers_one_per_phase UNIQUE NULLS NOT DISTINCT (client_id, phase_id, marker);
ALTER TABLE public.client_documents
  ADD COLUMN phase_id uuid,
  ADD CONSTRAINT client_documents_phase FOREIGN KEY (phase_id, client_id) REFERENCES public.client_phases (id, client_id) ON DELETE SET NULL (phase_id);
ALTER TABLE public.client_date_changes
  ADD COLUMN phase_id uuid,
  ADD CONSTRAINT client_date_changes_phase FOREIGN KEY (phase_id, client_id) REFERENCES public.client_phases (id, client_id) ON DELETE CASCADE;

-- The agreed scope: one row per location batch, user batch, checklist, audit, form and so on.
CREATE TABLE public.client_scope_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  phase_id uuid,
  position integer NOT NULL DEFAULT 0,
  label text NOT NULL DEFAULT '' CHECK (length(label) <= 200),
  row_type text NOT NULL DEFAULT 'other' CHECK (row_type IN ('locations', 'user_ids', 'checklists', 'audits', 'vm_audits', 'forms', 'workflows', 'issue_types', 'assets', 'training', 'noticeboard', 'reports', 'other')),
  agreed integer CHECK (agreed IS NULL OR agreed BETWEEN 0 AND 1000000),
  delivered integer CHECK (delivered IS NULL OR delivered BETWEEN 0 AND 1000000),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'delivered', 'dropped')),
  -- An extra request logged after signing, outside the original scope.
  is_extra boolean NOT NULL DEFAULT false,
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_scope_rows_phase FOREIGN KEY (phase_id, client_id) REFERENCES public.client_phases (id, client_id) ON DELETE SET NULL (phase_id)
);
CREATE INDEX client_scope_rows_client ON public.client_scope_rows (client_id, position);
ALTER TABLE public.client_scope_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_scope_rows FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.client_scope_rows TO authenticated;
GRANT UPDATE (phase_id, position, label, row_type, agreed, delivered, status, is_extra, notes) ON public.client_scope_rows TO authenticated;
CREATE POLICY scope_rows_read ON public.client_scope_rows FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY scope_rows_insert ON public.client_scope_rows FOR INSERT TO authenticated WITH CHECK (private.can_edit_client(client_id));
CREATE POLICY scope_rows_update ON public.client_scope_rows FOR UPDATE TO authenticated USING (private.can_edit_client(client_id)) WITH CHECK (private.can_edit_client(client_id));
CREATE POLICY scope_rows_delete ON public.client_scope_rows FOR DELETE TO authenticated USING (private.can_edit_client(client_id));
CREATE TRIGGER audit_client_scope_rows AFTER INSERT OR UPDATE OR DELETE ON public.client_scope_rows FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'scope row', 'label');

-- A COF uploaded with its scope sheet prefills the rows: one per included line, typed by its name,
-- with the first number in its quantity ("Up to 30" is 30) as the agreed amount.
CREATE OR REPLACE FUNCTION private.scope_row_type(label text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN label ~* 'user' THEN 'user_ids'
    WHEN label ~* 'location|store' THEN 'locations'
    WHEN label ~* 'visual|vm ' THEN 'vm_audits'
    WHEN label ~* 'audit' THEN 'audits'
    WHEN label ~* 'checklist|task' THEN 'checklists'
    WHEN label ~* 'form' THEN 'forms'
    WHEN label ~* 'workflow' THEN 'workflows'
    WHEN label ~* 'issue|ticket' THEN 'issue_types'
    WHEN label ~* 'asset' THEN 'assets'
    WHEN label ~* 'training|knowledge' THEN 'training'
    WHEN label ~* 'notice|announcement' THEN 'noticeboard'
    WHEN label ~* 'report' THEN 'reports'
    ELSE 'other' END
$$;
CREATE OR REPLACE FUNCTION private.seed_scope_rows(target uuid, scope jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.client_scope_rows WHERE client_id = target) THEN RETURN; END IF;
  INSERT INTO public.client_scope_rows (client_id, position, label, row_type, agreed, notes)
  SELECT target, row_number() OVER (), left(item->>'label', 200), private.scope_row_type(item->>'label'),
         NULLIF(substring(replace(COALESCE(item->>'quantity', ''), ',', '') FROM '\d{1,6}'), '')::integer,
         NULLIF(left(btrim(COALESCE(item->>'quantity', '')), 1000), '')
    FROM jsonb_array_elements(COALESCE(scope->'items', '[]'::jsonb)) AS item
   WHERE item->'included' = 'true'::jsonb;
END $$;
REVOKE ALL ON FUNCTION private.seed_scope_rows(uuid, jsonb) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION private.seed_scope_rows_from_cof()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.seed_scope_rows(NEW.client_id, NEW.scope);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.seed_scope_rows_from_cof() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER seed_scope_rows AFTER INSERT ON public.client_scope FOR EACH ROW EXECUTE FUNCTION private.seed_scope_rows_from_cof();
SELECT private.seed_scope_rows(client_id, scope) FROM public.client_scope;

COMMIT;
