-- Links each account in the CSM book to its operations-portal URL(s), and fills the monthly counts from the
-- portal's store counts on the 1st and the 15th:
--   csm_account_portals                 which portal tenant(s) an account is (barns.taqtics.co on operation2, ...)
--   csm_billing_counts.start_source/mid_source   'portal' when the count came from the portal, null when typed
--   csm_fill_counts_from_portal(month)  fills that month's counts; run by the store-count job and the workspace
-- A count someone typed, verified or invoiced is never changed. Safe to run more than once.
BEGIN;

CREATE TABLE IF NOT EXISTS public.csm_account_portals (
  account_id uuid NOT NULL REFERENCES public.csm_accounts(id) ON DELETE CASCADE,
  cluster text NOT NULL CHECK (cluster IN ('operation1', 'operation2', 'operation5')),
  tenant text NOT NULL CHECK (tenant ~ '^[a-z0-9-]{1,63}$'),
  created_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, cluster, tenant)
);
CREATE INDEX IF NOT EXISTS csm_account_portals_tenant ON public.csm_account_portals (cluster, tenant);

ALTER TABLE public.csm_account_portals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.csm_account_portals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.csm_account_portals TO authenticated;
DROP POLICY IF EXISTS team_read ON public.csm_account_portals;
DROP POLICY IF EXISTS team_insert ON public.csm_account_portals;
DROP POLICY IF EXISTS team_delete ON public.csm_account_portals;
CREATE POLICY team_read ON public.csm_account_portals FOR SELECT TO authenticated USING ((SELECT private.can_see_csm()));
CREATE POLICY team_insert ON public.csm_account_portals FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()) AND (SELECT private.can_see_csm()) AND (SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY team_delete ON public.csm_account_portals FOR DELETE TO authenticated
  USING ((SELECT private.can_see_csm()) AND (SELECT private.workspace_role()) IN ('admin', 'member'));

ALTER TABLE public.csm_billing_counts ADD COLUMN IF NOT EXISTS start_source text CHECK (start_source IS NULL OR start_source = 'portal');
ALTER TABLE public.csm_billing_counts ADD COLUMN IF NOT EXISTS mid_source text CHECK (mid_source IS NULL OR mid_source = 'portal');

-- Fills one month. An account qualifies when it is active, is linked to portal URL(s) no other account shares,
-- and has exactly one store line that is not churned (and that line is active): the portal gives one number,
-- so it cannot be split across several lines or accounts. The 1st count is each URL's first portal count from
-- the 1st to the 14th, the 15th count its first from the 15th to the month's end, and the account's count is
-- the sum over its URLs, only when every URL has one. A cell is filled when it is empty (no count, and no note on the month) or
-- was filled from the portal before; never when someone typed it, or the month is verified or invoiced.
-- Returns how many counts were filled or changed.
CREATE OR REPLACE FUNCTION public.csm_fill_counts_from_portal(p_month date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  m0 date := date_trunc('month', p_month)::date;
  m1 date := (date_trunc('month', p_month) + interval '1 month')::date;
  r record;
  changed integer := 0;
  n integer;
BEGIN
  -- The store-count job connects as the database owner (no signed-in user); anyone else must be able to edit the book.
  IF (SELECT auth.uid()) IS NOT NULL AND NOT ((SELECT private.can_see_csm()) AND (SELECT private.workspace_role()) IN ('admin', 'member')) THEN
    RAISE EXCEPTION 'You cannot change the CSM workspace.' USING ERRCODE = '42501';
  END IF;

  FOR r IN
    WITH shared AS (
      SELECT cluster, tenant FROM public.csm_account_portals GROUP BY cluster, tenant HAVING count(*) > 1
    ), store_lines AS (
      -- A line with no billing type may be a store line too, so it counts here and blocks the fill.
      SELECT l.account_id, count(*) AS n, min(l.id::text) FILTER (WHERE l.status = 'active' AND l.billing_type = 'store') AS line_id
      FROM public.csm_billing_lines l
      WHERE NOT l.archived AND coalesce(l.billing_type, 'store') = 'store' AND l.status <> 'churned'
      GROUP BY l.account_id
    ), eligible AS (
      SELECT a.id AS account_id, sl.line_id::uuid AS line_id
      FROM public.csm_accounts a
      JOIN store_lines sl ON sl.account_id = a.id AND sl.n = 1 AND sl.line_id IS NOT NULL
      WHERE a.status = 'active' AND NOT a.archived
        AND EXISTS (SELECT 1 FROM public.csm_account_portals p WHERE p.account_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM public.csm_account_portals p JOIN shared s USING (cluster, tenant) WHERE p.account_id = a.id)
    ), firsts AS (
      SELECT p.account_id,
        (SELECT o.functional FROM public.ops_tenant_counts o WHERE o.cluster = p.cluster AND o.tenant = p.tenant
           AND o.snapshot_date >= m0 AND o.snapshot_date < m0 + 14 ORDER BY o.snapshot_date LIMIT 1) AS start_n,
        (SELECT o.functional FROM public.ops_tenant_counts o WHERE o.cluster = p.cluster AND o.tenant = p.tenant
           AND o.snapshot_date >= m0 + 14 AND o.snapshot_date < m1 ORDER BY o.snapshot_date LIMIT 1) AS mid_n
      FROM public.csm_account_portals p
    )
    SELECT e.line_id,
      CASE WHEN bool_and(f.start_n IS NOT NULL) THEN sum(f.start_n)::integer END AS start_n,
      CASE WHEN bool_and(f.mid_n IS NOT NULL) THEN sum(f.mid_n)::integer END AS mid_n
    FROM eligible e JOIN firsts f USING (account_id)
    GROUP BY e.line_id
  LOOP
    IF r.start_n IS NULL AND r.mid_n IS NULL THEN CONTINUE; END IF;
    INSERT INTO public.csm_billing_counts AS c (line_id, month, start_count, start_source, mid_count, mid_source, updated_by_name, created_by)
    VALUES (r.line_id, m0, r.start_n, CASE WHEN r.start_n IS NOT NULL THEN 'portal' END, r.mid_n, CASE WHEN r.mid_n IS NOT NULL THEN 'portal' END,
      'Operations portal', (SELECT auth.uid()))
    ON CONFLICT (line_id, month) DO UPDATE SET
      start_count = CASE WHEN EXCLUDED.start_count IS NOT NULL AND ((c.start_count IS NULL AND c.start_note IS NULL AND c.mid_note IS NULL) OR c.start_source = 'portal') THEN EXCLUDED.start_count ELSE c.start_count END,
      start_source = CASE WHEN EXCLUDED.start_count IS NOT NULL AND ((c.start_count IS NULL AND c.start_note IS NULL AND c.mid_note IS NULL) OR c.start_source = 'portal') THEN 'portal' ELSE c.start_source END,
      mid_count = CASE WHEN EXCLUDED.mid_count IS NOT NULL AND ((c.mid_count IS NULL AND c.start_note IS NULL AND c.mid_note IS NULL) OR c.mid_source = 'portal') THEN EXCLUDED.mid_count ELSE c.mid_count END,
      mid_source = CASE WHEN EXCLUDED.mid_count IS NOT NULL AND ((c.mid_count IS NULL AND c.start_note IS NULL AND c.mid_note IS NULL) OR c.mid_source = 'portal') THEN 'portal' ELSE c.mid_source END,
      updated_by_name = 'Operations portal',
      updated_at = now()
    WHERE c.verified_by_name IS NULL AND NOT c.invoiced
      AND ((EXCLUDED.start_count IS NOT NULL AND EXCLUDED.start_count IS DISTINCT FROM c.start_count AND ((c.start_count IS NULL AND c.start_note IS NULL AND c.mid_note IS NULL) OR c.start_source = 'portal'))
        OR (EXCLUDED.mid_count IS NOT NULL AND EXCLUDED.mid_count IS DISTINCT FROM c.mid_count AND ((c.mid_count IS NULL AND c.start_note IS NULL AND c.mid_note IS NULL) OR c.mid_source = 'portal')));
    GET DIAGNOSTICS n = ROW_COUNT;
    changed := changed + n;
  END LOOP;
  RETURN changed;
END $$;
REVOKE ALL ON FUNCTION public.csm_fill_counts_from_portal(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.csm_fill_counts_from_portal(date) TO authenticated;

COMMIT;
