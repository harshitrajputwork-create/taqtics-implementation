-- The one-person sign-in times list is removed; the audit log records sign-ins.
DROP FUNCTION IF EXISTS public.get_member_login_times();
DROP FUNCTION IF EXISTS private.member_login_times();
