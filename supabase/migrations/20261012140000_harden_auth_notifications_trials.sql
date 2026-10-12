-- Security hardening from SECURITY_REVIEW_REPORT.md: H1, M5, M6 and M7.
BEGIN;

-- H1: an auth user receives a workspace profile, and therefore any pre-assigned
-- role, only after Google sign-in with a confirmed email. Email/password,
-- magic-link, phone and anonymous sign-ups cannot claim a pending invitation
-- even if those providers are enabled on the hosted project.
CREATE OR REPLACE FUNCTION private.is_trusted_sign_in(confirmed_at timestamptz, app_meta jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT confirmed_at IS NOT NULL AND COALESCE(app_meta->>'provider', '') = 'google'
$$;
REVOKE ALL ON FUNCTION private.is_trusted_sign_in(timestamptz, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF private.is_trusted_sign_in(NEW.email_confirmed_at, NEW.raw_app_meta_data) THEN
    INSERT INTO public.profiles (id, email, full_name, avatar_url)
    VALUES (NEW.id, NEW.email, NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'avatar_url')
    ON CONFLICT (id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

-- A Google user whose email is confirmed after creation is provisioned then.
-- This fires only on the first confirmation, so a removed member whose
-- profile was deleted is never re-provisioned by later sign-ins.
DROP TRIGGER IF EXISTS on_auth_user_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_confirmed
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
  EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.accept_invitation_on_login()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  inv_role text;
BEGIN
  SELECT i.role INTO inv_role FROM public.invitations i
  WHERE lower(i.email) = lower(NEW.email) AND i.accepted = false
  ORDER BY i.created_at DESC LIMIT 1;

  IF inv_role IS NOT NULL THEN
    UPDATE public.profiles SET role = inv_role WHERE id = NEW.id;
    UPDATE public.invitations SET accepted = true WHERE lower(email) = lower(NEW.email) AND accepted = false;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user(), public.accept_invitation_on_login()
FROM PUBLIC, anon, authenticated;

-- Pending invitations reveal who is about to receive which role. Only admins
-- manage them (the admin_manage policy already covers admin reads).
DROP POLICY IF EXISTS workspace_read ON public.invitations;

-- M6: the domain restriction also applies when an existing user changes email,
-- so an account cannot move to a personal address and keep its workspace role.
DROP TRIGGER IF EXISTS on_auth_user_email_domain_check ON auth.users;
CREATE TRIGGER on_auth_user_email_domain_check
  BEFORE UPDATE OF email ON auth.users
  FOR EACH ROW WHEN (NEW.email IS DISTINCT FROM OLD.email)
  EXECUTE FUNCTION public.enforce_taqtics_domain();

-- M5: mention notifications carry the sender's real name and the record's
-- real title, and can only link to the client or trial they belong to.
CREATE OR REPLACE FUNCTION private.prepare_notification()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.client_id IS NOT NULL AND NEW.trial_account_id IS NULL THEN
    IF NEW.link_path !~ ('^/clients/' || NEW.client_id::text || '(\?tab=[a-z]+)?(#[a-z]+-[0-9a-f-]*)?$') THEN
      RAISE EXCEPTION 'Notification links must point to their client.';
    END IF;
    SELECT c.name INTO NEW.client_name FROM public.clients c WHERE c.id = NEW.client_id;
  ELSIF NEW.trial_account_id IS NOT NULL AND NEW.client_id IS NULL THEN
    IF NEW.link_path !~ ('^/trial/' || NEW.trial_account_id::text || '(#[a-z]+-[0-9a-f-]*)?$') THEN
      RAISE EXCEPTION 'Notification links must point to their trial account.';
    END IF;
    SELECT t.name INTO NEW.client_name FROM public.trial_accounts t WHERE t.id = NEW.trial_account_id;
  ELSE
    RAISE EXCEPTION 'A notification must belong to exactly one client or trial account.';
  END IF;

  SELECT COALESCE(NULLIF(btrim(p.full_name), ''), p.email) INTO NEW.actor_name
  FROM public.profiles p WHERE p.id = NEW.actor_id;
  NEW.type := 'mention';
  NEW.is_read := false;
  NEW.created_at := now();
  NEW.context := left(NEW.context, 80);
  NEW.preview := left(NEW.preview, 160);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.prepare_notification() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS prepare_notification ON public.notifications;
CREATE TRIGGER prepare_notification
  BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION private.prepare_notification();

-- M7: trials stay editable by every member, but only the current owner or an
-- admin can reassign one, the creator is fixed, and conversion links can only
-- be written by the creation RPC in the same transaction that creates the client.
CREATE OR REPLACE FUNCTION private.guard_trial_update()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'The trial creator cannot be changed.';
  END IF;
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id
     AND private.workspace_role() IS DISTINCT FROM 'admin'
     AND OLD.owner_id IS NOT NULL AND OLD.owner_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the trial owner or an admin can reassign this trial.';
  END IF;
  IF NEW.converted_client_id IS DISTINCT FROM OLD.converted_client_id AND (
       OLD.converted_client_id IS NOT NULL
       OR NOT EXISTS (
         SELECT 1 FROM public.clients c
         WHERE c.id = NEW.converted_client_id AND c.created_by = auth.uid() AND c.created_at = now()
       )
     ) THEN
    RAISE EXCEPTION 'Use Convert to implementation to link this trial to a client.';
  END IF;
  IF NEW.status = 'Converted' AND NEW.converted_client_id IS NULL THEN
    RAISE EXCEPTION 'Use Convert to implementation to link this trial to a client.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_trial_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_trial_update ON public.trial_accounts;
CREATE TRIGGER guard_trial_update
  BEFORE UPDATE ON public.trial_accounts
  FOR EACH ROW EXECUTE FUNCTION private.guard_trial_update();

COMMIT;
