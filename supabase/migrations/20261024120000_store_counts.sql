-- Store counts for billing: on the 1st and 15th of each month a scheduled job reads each client's
-- store list from its Taqtics account ({subdomain}.taqtics.co, from clients.account_url) and records
-- how many stores are Functional and Non-Functional. Rows are a history; they are never edited.
BEGIN;

-- Which Taqtics operations group the client's account is in (each group shares one master password).
-- The job signs in with that group's password only; the passwords themselves live in the job's secrets.
ALTER TABLE public.clients ADD COLUMN operations_group text
  CHECK (operations_group IS NULL OR operations_group IN ('Operation 1', 'Operation 2', 'Operation 5'));

CREATE TABLE public.store_counts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  snapshot_date date NOT NULL,
  functional integer NOT NULL CHECK (functional >= 0),
  non_functional integer NOT NULL CHECK (non_functional >= 0),
  total integer NOT NULL CHECK (total >= functional + non_functional),
  subdomain text NOT NULL CHECK (subdomain ~ '^[a-z0-9-]{1,63}$'),
  -- Which operations-group password signed in (not the password itself).
  password_group text CHECK (password_group IS NULL OR password_group ~ '^Operation [0-9]+$'),
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, snapshot_date)
);
CREATE INDEX store_counts_latest ON public.store_counts (client_id, snapshot_date DESC);

ALTER TABLE public.store_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_counts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.store_counts TO authenticated;
-- Everyone in the workspace can read the counts; only the scheduled job (database owner) writes them.
CREATE POLICY workspace_read ON public.store_counts FOR SELECT TO authenticated
  USING ((SELECT private.workspace_role()) IN ('admin', 'member', 'visitor'));

COMMIT;
