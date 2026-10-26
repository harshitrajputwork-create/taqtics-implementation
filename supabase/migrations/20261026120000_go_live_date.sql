-- The rollout confirmation is now the client's Go-live date, set the same way on every client:
-- billing starts from it and setting it emails finance. Clients with a signed COF used to need the
-- date to be in the past and lost it once the Go-Live Report was saved; now they keep one check only:
-- the go-live date cannot be before the onboarding fee was received.
CREATE OR REPLACE FUNCTION private.rollout_delivery_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE receipt date;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.client_scope WHERE client_id=NEW.client_id) THEN RETURN NEW; END IF;
  PERFORM 1 FROM public.clients WHERE id=NEW.client_id FOR UPDATE;
  SELECT fee_received_on INTO receipt FROM public.client_delivery WHERE client_id=NEW.client_id;
  IF receipt IS NULL THEN RAISE EXCEPTION 'Record the fee receipt before setting the go-live date.'; END IF;
  IF NEW.confirmed_date<receipt THEN RAISE EXCEPTION 'The go-live date cannot be before the fee receipt.'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.rollout_delivery_gate() FROM PUBLIC, anon;
