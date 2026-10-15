-- Client contacts get a phone number; new clients take it from the COF.
ALTER TABLE public.client_spocs ADD COLUMN IF NOT EXISTS phone text CHECK (phone IS NULL OR length(phone) <= 40);
