-- The client's registered company name from the COF (Part A), which finance knows the account by.
-- The account name stays the workspace name the implementation team uses.
ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS business_name text CHECK (business_name IS NULL OR length(business_name) <= 200);
