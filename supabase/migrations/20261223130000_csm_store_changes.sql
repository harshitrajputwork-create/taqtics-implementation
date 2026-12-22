-- Store names and store changes from the operations portal, written by the store-count job
-- (scripts/store-counts.cjs), so the CSM team and finance can show a client which stores were added or deleted
-- and when:
--   ops_tenant_counts.stores   the tenant's stores (name and status) on each count day
--   ops_store_changes          each store added, deleted, or switched between functional and non-functional,
--                              dated the first day the portal shows it
-- The app only reads them. Each run reads the last 35 days, so a change already saved is never saved twice.
BEGIN;

ALTER TABLE public.ops_tenant_counts
  ADD COLUMN IF NOT EXISTS stores jsonb CHECK (stores IS NULL OR jsonb_typeof(stores) = 'array');

CREATE TABLE IF NOT EXISTS public.ops_store_changes (
  cluster text NOT NULL CHECK (cluster IN ('operation1', 'operation2', 'operation5')),
  tenant text NOT NULL CHECK (tenant ~ '^[a-z0-9-]{1,63}$'),
  change_date date NOT NULL,
  store_name text NOT NULL CHECK (length(store_name) BETWEEN 1 AND 300),
  change text NOT NULL CHECK (change IN ('added_functional', 'added_non_functional', 'removed', 'to_functional', 'to_non_functional')),
  -- How many stores of this name changed this way that day (two stores can share a name).
  stores integer NOT NULL DEFAULT 1 CHECK (stores >= 1),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cluster, tenant, change_date, store_name, change)
);
CREATE INDEX IF NOT EXISTS ops_store_changes_day ON public.ops_store_changes (change_date);

ALTER TABLE public.ops_store_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_store_changes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ops_store_changes TO authenticated;
DROP POLICY IF EXISTS team_read ON public.ops_store_changes;
CREATE POLICY team_read ON public.ops_store_changes FOR SELECT TO authenticated USING ((SELECT private.can_see_csm()));

COMMIT;
