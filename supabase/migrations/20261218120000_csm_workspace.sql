-- CSM workspace: the CSM book that today lives in the Account_Billing Excel.
--   csm_accounts         one row per client account (the Account Master tab, plus deactivation details)
--   csm_billing_lines    how an account is billed: one line per entity, country or user type (Monthly Billing rows)
--   csm_billing_counts   the count for each line and month, who updated it, who verified it, whether invoiced
--   csm_invoices         the invoice and payment register (Payment Master tab): due, overdue, paid, follow-ups
--   csm_adjustments      billing adjustments and approvals (Invoice Adjustment tab)
--   csm_status_events    every status change (active, hold, churned) with its date, so a client that comes back keeps its history
--   csm_save_plans       what the CSM is doing to keep an at-risk account, and whether it worked
--   csm_icu_steps        the CSM team's ICU log: dated steps taken on an account at risk (Accounts Master, ICU Account tab)
--   ops_tenant_counts    every portal tenant's store count on the 1st and 15th (written by the store-count job)
--   csm_tenants          which tenants go in the store-count email, and the name finance knows them by
--   csm_count_emails     the store-count email to finance for each 1st and 15th: draft, then what was sent
--   csm_settings         whether the workspace is open to everyone (default) or only to the people picked
--   csm_members          the people picked, when an admin limits who can see the workspace
--   csm_platform_days    daily store totals from the operations portal's store-status download (no store names)
-- These are separate from public.clients so the book never shows up in the implementation views.
-- A csm_account can point at the implementation account it came from (client_id) to reuse its notes,
-- documents and the store counts the billing job records.
-- Everyone who can see the workspace shares one book; visitors only read. An admin can limit who sees it in
-- Settings > CSM workspace.
BEGIN;

CREATE TABLE public.csm_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  master_id text CHECK (master_id IS NULL OR length(master_id) <= 50),
  region text CHECK (region IS NULL OR length(region) <= 100),
  account_manager text CHECK (account_manager IS NULL OR length(account_manager) <= 100),
  size text CHECK (size IS NULL OR length(size) <= 50),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hold', 'churned')),
  store_count integer CHECK (store_count IS NULL OR store_count >= 0),
  user_count integer CHECK (user_count IS NULL OR user_count >= 0),
  billing_frequency text CHECK (billing_frequency IS NULL OR billing_frequency IN ('monthly', 'quarterly', 'half_yearly', 'yearly')),
  billing_unit text CHECK (billing_unit IS NULL OR length(billing_unit) <= 100),
  spoc_name text CHECK (spoc_name IS NULL OR length(spoc_name) <= 200),
  spoc_email text CHECK (spoc_email IS NULL OR length(spoc_email) <= 320),
  spoc_phone text CHECK (spoc_phone IS NULL OR length(spoc_phone) <= 50),
  loi_date date,
  live_date date,
  renewal_date date,
  churned_on date,
  churn_reason text CHECK (churn_reason IS NULL OR churn_reason IN ('price', 'low_adoption', 'competitor', 'stores_closed', 'business_closed', 'product_gap', 'support', 'budget', 'other')),
  churn_note text CHECK (churn_note IS NULL OR length(churn_note) <= 1000),
  churn_confirmed_via text CHECK (churn_confirmed_via IS NULL OR length(churn_confirmed_via) <= 200),
  billed_till date,
  paid_till date,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'sheet')),
  archived boolean NOT NULL DEFAULT false, -- entered by mistake: kept (nothing is deleted) but left out of every total
  -- From the CSM team's Accounts Master, as they enter it.
  csm_name text CHECK (csm_name IS NULL OR length(csm_name) <= 100),
  health text CHECK (health IS NULL OR health IN ('good', 'fair', 'poor')),
  modules jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(modules) = 'object'), -- {"audits": true, "vm": false}; a module not listed was not entered
  checklist_count integer CHECK (checklist_count IS NULL OR checklist_count >= 0),
  audit_count integer CHECK (audit_count IS NULL OR audit_count >= 0),
  spoc_level1 text CHECK (spoc_level1 IS NULL OR length(spoc_level1) <= 300),
  spoc_level2 text CHECK (spoc_level2 IS NULL OR length(spoc_level2) <= 300),
  spoc_level3 text CHECK (spoc_level3 IS NULL OR length(spoc_level3) <= 300),
  csm_remarks text CHECK (csm_remarks IS NULL OR length(csm_remarks) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'churned' OR (churn_reason IS NULL AND churned_on IS NULL))
);
CREATE UNIQUE INDEX csm_accounts_name ON public.csm_accounts (lower(btrim(name)));
CREATE UNIQUE INDEX csm_accounts_client ON public.csm_accounts (client_id) WHERE client_id IS NOT NULL;

CREATE TABLE public.csm_billing_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.csm_accounts(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  label text CHECK (label IS NULL OR length(label) <= 200),
  billing_entity text CHECK (billing_entity IS NULL OR length(billing_entity) <= 100),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hold', 'churned')),
  billing_type text CHECK (billing_type IS NULL OR billing_type IN ('store', 'user', 'fixed')),
  billing_cycle text CHECK (billing_cycle IS NULL OR billing_cycle IN ('monthly', 'quarterly', 'half_yearly', 'yearly')),
  service_start date,
  account_manager text CHECK (account_manager IS NULL OR length(account_manager) <= 100),
  rate numeric CHECK (rate IS NULL OR rate >= 0), -- per store or user per month; for a fixed line, the fee per month
  currency text CHECK (currency IS NULL OR currency IN ('INR', 'USD', 'AED')),
  rate_note text CHECK (rate_note IS NULL OR length(rate_note) <= 200),
  position integer NOT NULL DEFAULT 0,
  archived boolean NOT NULL DEFAULT false, -- entered by mistake: its counts are left out of every total
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX csm_billing_lines_account ON public.csm_billing_lines (account_id, position);

CREATE TABLE public.csm_billing_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  line_id uuid NOT NULL REFERENCES public.csm_billing_lines(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  -- The sheet's two counts: as of the start of the month, and stores added before the 15th.
  start_count integer CHECK (start_count IS NULL OR start_count >= 0),
  mid_count integer CHECK (mid_count IS NULL OR mid_count >= 0),
  -- Anything typed in a count cell that is not a number ("Hold", "Fixed $3600", "506 (users)") is kept as written.
  start_note text CHECK (start_note IS NULL OR length(start_note) <= 300),
  mid_note text CHECK (mid_note IS NULL OR length(mid_note) <= 300),
  updated_by_name text CHECK (updated_by_name IS NULL OR length(updated_by_name) <= 100),
  verified_by_name text CHECK (verified_by_name IS NULL OR length(verified_by_name) <= 100),
  invoiced boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (line_id, month)
);

CREATE TABLE public.csm_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.csm_accounts(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  invoice_no text NOT NULL CHECK (length(btrim(invoice_no)) BETWEEN 1 AND 100),
  invoice_date date NOT NULL,
  billing_period text CHECK (billing_period IS NULL OR length(billing_period) <= 50),
  billing_name text CHECK (billing_name IS NULL OR length(billing_name) <= 200),
  currency text NOT NULL CHECK (currency IN ('INR', 'USD', 'AED')),
  amount numeric NOT NULL CHECK (amount >= 0),
  due_date date,
  -- open: waiting for payment; paid; credit_note: cancelled by a credit note; void
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'credit_note', 'void')),
  paid_on date,
  expected_on date,
  followup_note text CHECK (followup_note IS NULL OR length(followup_note) <= 1000),
  followup_on date,
  received_amount numeric CHECK (received_amount IS NULL OR received_amount >= 0), -- part payments
  disputed boolean NOT NULL DEFAULT false, -- disputed invoices don't count against the client's payment health
  credit_for uuid REFERENCES public.csm_invoices(id) ON DELETE SET NULL, -- a credit note's original invoice
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'sheet')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'paid' OR paid_on IS NULL),
  CHECK (status = 'open' OR (received_amount IS NULL AND NOT disputed)),
  CHECK (credit_for IS NULL OR (status = 'credit_note' AND credit_for <> id))
);
CREATE INDEX csm_invoices_account ON public.csm_invoices (account_id, invoice_date DESC);

CREATE TABLE public.csm_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.csm_accounts(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  on_date date, -- the sheet's adjustments have no date
  kind text NOT NULL CHECK (kind IN ('stores_added', 'stores_removed', 'unbilled_stores', 'credit_note', 'rate_change', 'billing_start', 'cross_sell', 'other')),
  stores integer CHECK (stores IS NULL OR stores >= 0),
  currency text CHECK (currency IS NULL OR currency IN ('INR', 'USD', 'AED')),
  amount numeric CHECK (amount IS NULL OR amount >= 0),
  remarks text NOT NULL CHECK (length(btrim(remarks)) BETWEEN 1 AND 2000),
  confirmed_over text CHECK (confirmed_over IS NULL OR length(confirmed_over) <= 200),
  confirmed_by text CHECK (confirmed_by IS NULL OR length(confirmed_by) <= 200),
  approval_ref text CHECK (approval_ref IS NULL OR length(approval_ref) <= 500),
  collection_delay text CHECK (collection_delay IS NULL OR length(collection_delay) <= 500),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'sheet')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (amount IS NULL OR currency IS NOT NULL)
);
CREATE INDEX csm_adjustments_account ON public.csm_adjustments (account_id, on_date DESC);

CREATE TABLE public.csm_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.csm_accounts(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('active', 'hold', 'churned')),
  on_date date NOT NULL,
  reason text CHECK (reason IS NULL OR reason IN ('price', 'low_adoption', 'competitor', 'stores_closed', 'business_closed', 'product_gap', 'support', 'budget', 'other')),
  note text CHECK (note IS NULL OR length(note) <= 1000),
  by_name text CHECK (by_name IS NULL OR length(by_name) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX csm_status_events_account ON public.csm_status_events (account_id, on_date DESC);

CREATE TABLE public.csm_save_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.csm_accounts(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  opened_on date NOT NULL,
  risk text CHECK (risk IS NULL OR length(risk) <= 200),
  plan text NOT NULL CHECK (length(btrim(plan)) BETWEEN 1 AND 2000),
  due_on date,
  outcome text NOT NULL DEFAULT 'open' CHECK (outcome IN ('open', 'saved', 'lost')),
  closed_on date,
  outcome_note text CHECK (outcome_note IS NULL OR length(outcome_note) <= 1000),
  by_name text CHECK (by_name IS NULL OR length(by_name) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((outcome = 'open') = (closed_on IS NULL))
);
CREATE INDEX csm_save_plans_account ON public.csm_save_plans (account_id, opened_on DESC);

CREATE TABLE public.csm_icu_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.csm_accounts(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  on_date date, -- as written; a step from the sheet without a date stays undated
  step text NOT NULL CHECK (length(btrim(step)) BETWEEN 1 AND 2000),
  by_name text CHECK (by_name IS NULL OR length(by_name) <= 200),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'sheet')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX csm_icu_steps_account ON public.csm_icu_steps (account_id, on_date DESC);

CREATE TABLE public.csm_platform_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.csm_accounts(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  day date NOT NULL,
  functional integer NOT NULL CHECK (functional >= 0),
  non_functional integer NOT NULL CHECK (non_functional >= 0),
  added integer NOT NULL DEFAULT 0 CHECK (added >= 0),     -- stores present this day and not the day before
  removed integer NOT NULL DEFAULT 0 CHECK (removed >= 0), -- stores present the day before and not this day
  file_name text CHECK (file_name IS NULL OR length(file_name) <= 200),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, day)
);

-- Store counts for every tenant on the operations portal, written by the store-count job (scripts/store-counts.cjs)
-- on the 1st and 15th. The app only reads them.
CREATE TABLE public.ops_tenant_counts (
  cluster text NOT NULL CHECK (cluster IN ('operation1', 'operation2', 'operation5')),
  tenant text NOT NULL CHECK (tenant ~ '^[a-z0-9-]{1,63}$'),
  snapshot_date date NOT NULL,
  functional integer NOT NULL CHECK (functional >= 0),
  non_functional integer NOT NULL CHECK (non_functional >= 0),
  total integer NOT NULL CHECK (total >= 0),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cluster, tenant, snapshot_date)
);

-- The portal keeps churned tenants, so the CSM team removes them from the store-count email here (and can put
-- them back), and can give a tenant the name finance knows it by.
CREATE TABLE public.csm_tenants (
  cluster text NOT NULL CHECK (cluster IN ('operation1', 'operation2', 'operation5')),
  tenant text NOT NULL CHECK (tenant ~ '^[a-z0-9-]{1,63}$'),
  name text CHECK (name IS NULL OR length(btrim(name)) BETWEEN 1 AND 200),
  removed boolean NOT NULL DEFAULT false,
  changed_by_name text CHECK (changed_by_name IS NULL OR length(changed_by_name) <= 200),
  changed_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (cluster, tenant)
);

-- The store-count email for each 1st or 15th: drafted, edited and sent to finance from the workspace.
CREATE TABLE public.csm_count_emails (
  snapshot_date date PRIMARY KEY,
  to_address text NOT NULL CHECK (length(to_address) BETWEEN 3 AND 1000),
  subject text NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 300),
  intro text NOT NULL CHECK (length(intro) <= 5000),
  left_out jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(left_out) = 'array'), -- "cluster/tenant" not in this email
  updated_by_name text CHECK (updated_by_name IS NULL OR length(updated_by_name) <= 200),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  sent_by_name text CHECK (sent_by_name IS NULL OR length(sent_by_name) <= 200),
  sent_lines jsonb, -- exactly what was sent: [{ name, tenant, cluster, functional, non_functional, total }]
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  CHECK ((sent_at IS NULL) = (sent_lines IS NULL))
);

-- Who can see the workspace. An admin chooses in Settings: everyone in the workspace (the default), or only
-- the people picked (csm_members). Implementation and free trials are not affected.
CREATE TABLE public.csm_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  only_listed boolean NOT NULL DEFAULT false,
  updated_by_name text CHECK (updated_by_name IS NULL OR length(updated_by_name) <= 200),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.csm_settings (id) VALUES (true);
CREATE TABLE public.csm_members (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_by_name text CHECK (added_by_name IS NULL OR length(added_by_name) <= 200),
  added_at timestamptz NOT NULL DEFAULT now()
);
-- Everyone in the workspace can read the choice (it decides whether the menu shows); only admins change it.
ALTER TABLE public.csm_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.csm_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.csm_settings TO authenticated;
CREATE POLICY workspace_read ON public.csm_settings FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY admins_update ON public.csm_settings FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) = 'admin') WITH CHECK ((SELECT private.workspace_role()) = 'admin');
ALTER TABLE public.csm_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.csm_members FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.csm_members TO authenticated;
CREATE POLICY workspace_read ON public.csm_members FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY admins_insert ON public.csm_members FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) = 'admin');
CREATE POLICY admins_delete ON public.csm_members FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) = 'admin');

-- The same rule the app uses: a workspace user, and either everyone may see it or they were picked.
CREATE OR REPLACE FUNCTION private.can_see_csm()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
    AND (
      NOT COALESCE((SELECT s.only_listed FROM public.csm_settings s WHERE s.id), true)
      OR EXISTS (SELECT 1 FROM public.csm_members m WHERE m.user_id = (SELECT auth.uid()))
    )
$$;
REVOKE ALL ON FUNCTION private.can_see_csm() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_see_csm() TO authenticated;

-- The team shares one book: every member reads and edits every CSM row. created_by records who entered it.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['csm_accounts', 'csm_billing_lines', 'csm_billing_counts', 'csm_invoices', 'csm_adjustments', 'csm_status_events', 'csm_save_plans', 'csm_icu_steps', 'csm_platform_days', 'csm_tenants', 'csm_count_emails'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO authenticated', t);
    EXECUTE format('CREATE POLICY team_read ON public.%I FOR SELECT TO authenticated USING ((SELECT private.can_see_csm()))', t);
    EXECUTE format('CREATE POLICY team_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (created_by = (SELECT auth.uid()) AND (SELECT private.can_see_csm()) AND (SELECT private.workspace_role()) IN (''admin'', ''member''))', t);
    EXECUTE format('CREATE POLICY team_update ON public.%I FOR UPDATE TO authenticated USING ((SELECT private.can_see_csm())) WITH CHECK ((SELECT private.can_see_csm()) AND (SELECT private.workspace_role()) IN (''admin'', ''member''))', t);
  END LOOP;
END $$;

-- Portal counts: the team reads them; only the job (database owner) writes them.
ALTER TABLE public.ops_tenant_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_tenant_counts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ops_tenant_counts TO authenticated;
CREATE POLICY team_read ON public.ops_tenant_counts FOR SELECT TO authenticated USING ((SELECT private.can_see_csm()));

COMMIT;
