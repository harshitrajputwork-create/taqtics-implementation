-- These functions are invoked only by existing database triggers. Application
-- roles do not need direct EXECUTE permission; the auth triggers remain active.
BEGIN;

REVOKE EXECUTE ON FUNCTION public.handle_new_user(),
  public.accept_invitation_on_login(),
  public.enforce_taqtics_domain()
FROM PUBLIC, anon, authenticated;

COMMIT;
