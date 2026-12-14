-- 1. The client's registered company name from the COF (Part A), which finance knows the account by.
--    The account name stays the workspace name the implementation team uses.
ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS business_name text CHECK (business_name IS NULL OR length(business_name) <= 200);

-- 2. Invoices are a signed-document type of their own (read for paid status and what they bill).
ALTER TABLE public.client_documents DROP CONSTRAINT IF EXISTS client_documents_doc_type_check;
ALTER TABLE public.client_documents ADD CONSTRAINT client_documents_doc_type_check
  CHECK (doc_type IN ('cof', 'scope', 'pao', 'msa', 'invoice', 'payment_receipt', 'purchase_order', 'nda', 'change_request', 'other'));
