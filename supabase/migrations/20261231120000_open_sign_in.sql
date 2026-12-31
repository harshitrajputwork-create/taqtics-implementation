-- Open sign-in: any Google account may sign in (personal experiment copy). New people get the default Visitor (read-only) role.
DROP TRIGGER IF EXISTS on_auth_user_domain_check ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_email_domain_check ON auth.users;
DROP FUNCTION IF EXISTS public.enforce_taqtics_domain();
-- Give every existing trusted (Google, confirmed) login a profile, whatever its email domain.
INSERT INTO public.profiles (id, email, full_name, avatar_url)
SELECT id, email, raw_user_meta_data->>'full_name', raw_user_meta_data->>'avatar_url'
FROM auth.users
WHERE private.is_trusted_sign_in(email_confirmed_at, raw_app_meta_data)
ON CONFLICT (id) DO NOTHING;
