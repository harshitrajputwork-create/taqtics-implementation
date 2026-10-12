-- Apply after 019. Removes permissive API policies and makes creation atomic.
-- No client data is removed. Existing roles and ownership remain unchanged.
BEGIN;
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

-- This narrow lookup must bypass profiles RLS to avoid recursive policies.
-- It only exposes the authenticated caller's role, never another user's role.
CREATE OR REPLACE FUNCTION private.workspace_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid())
$$;
REVOKE ALL ON FUNCTION private.workspace_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.workspace_role() TO authenticated;

CREATE OR REPLACE FUNCTION private.can_edit_client(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.workspace_role() = 'admin' OR
    (private.workspace_role() = 'member' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id = target AND c.owner_id = (SELECT auth.uid())))
$$;
REVOKE ALL ON FUNCTION private.can_edit_client(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_edit_client(uuid) TO authenticated;

-- Permissive policies combine with OR, so every old policy must be replaced.
DO $$ DECLARE p record; BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY(ARRAY[
    'profiles','clients','plan_steps','deviation_log','rollout_confirmations','invitations','use_cases','client_use_cases',
    'step_templates','config_options','client_spocs','personal_notes','client_notes','notifications','planner_tasks','activity_log','trial_accounts'
  ]) LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

CREATE POLICY workspace_profiles_read ON public.profiles FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY admins_update_profiles ON public.profiles FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) = 'admin') WITH CHECK ((SELECT private.workspace_role()) = 'admin');
CREATE POLICY admins_delete_profiles ON public.profiles FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) = 'admin' AND id <> (SELECT auth.uid()));
-- Profile insertion remains restricted to the auth trigger. A deleted member
-- cannot recreate a profile or give themselves an administrator role via REST.

CREATE POLICY workspace_clients_read ON public.clients FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY clients_insert ON public.clients FOR INSERT TO authenticated WITH CHECK (
  created_by = (SELECT auth.uid()) AND ((SELECT private.workspace_role()) = 'admin' OR ((SELECT private.workspace_role()) = 'member' AND owner_id = (SELECT auth.uid())))
);
CREATE POLICY clients_update ON public.clients FOR UPDATE TO authenticated USING (
  (SELECT private.workspace_role()) = 'admin' OR ((SELECT private.workspace_role()) = 'member' AND owner_id = (SELECT auth.uid()))
) WITH CHECK ((SELECT private.workspace_role()) = 'admin' OR ((SELECT private.workspace_role()) = 'member' AND owner_id = (SELECT auth.uid())));
CREATE POLICY clients_delete ON public.clients FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) = 'admin');

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['plan_steps','deviation_log','rollout_confirmations','client_spocs','client_use_cases'] LOOP
    EXECUTE format('CREATE POLICY workspace_read ON public.%I FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL)', t);
    EXECUTE format('CREATE POLICY client_owner_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (private.can_edit_client(client_id))', t);
    EXECUTE format('CREATE POLICY client_owner_update ON public.%I FOR UPDATE TO authenticated USING (private.can_edit_client(client_id)) WITH CHECK (private.can_edit_client(client_id))', t);
    EXECUTE format('CREATE POLICY client_owner_delete ON public.%I FOR DELETE TO authenticated USING (private.can_edit_client(client_id))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['invitations','use_cases','step_templates','config_options'] LOOP
    EXECUTE format('CREATE POLICY workspace_read ON public.%I FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL)', t);
    EXECUTE format('CREATE POLICY admin_manage ON public.%I FOR ALL TO authenticated USING ((SELECT private.workspace_role()) = ''admin'') WITH CHECK ((SELECT private.workspace_role()) = ''admin'')', t);
  END LOOP;
END $$;

CREATE POLICY workspace_trials_read ON public.trial_accounts FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
-- Trials are shared by the sales/implementation team, as in the existing UI.
CREATE POLICY trial_insert ON public.trial_accounts FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) IN ('admin','member') AND created_by = (SELECT auth.uid()));
CREATE POLICY trial_update ON public.trial_accounts FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin','member')) WITH CHECK ((SELECT private.workspace_role()) IN ('admin','member'));
CREATE POLICY trial_delete ON public.trial_accounts FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) = 'admin');

CREATE POLICY own_personal_notes ON public.personal_notes FOR ALL TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL AND user_id = (SELECT auth.uid())) WITH CHECK ((SELECT private.workspace_role()) IS NOT NULL AND user_id = (SELECT auth.uid()));
CREATE POLICY own_planner_tasks ON public.planner_tasks FOR ALL TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL AND user_id = (SELECT auth.uid())) WITH CHECK ((SELECT private.workspace_role()) IS NOT NULL AND user_id = (SELECT auth.uid()));
CREATE POLICY notes_read ON public.client_notes FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL AND (NOT is_personal OR author_id = (SELECT auth.uid())));
CREATE POLICY notes_insert ON public.client_notes FOR INSERT TO authenticated WITH CHECK (
  author_id = (SELECT auth.uid()) AND (SELECT private.workspace_role()) IN ('admin','member') AND
  (client_id IS NULL OR is_personal OR private.can_edit_client(client_id))
);
CREATE POLICY notes_update ON public.client_notes FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin','member') AND author_id = (SELECT auth.uid())) WITH CHECK ((SELECT private.workspace_role()) IN ('admin','member') AND author_id = (SELECT auth.uid()));
-- The only existing note update is completing its deadline. Restrict columns
-- so an author can finish a reminder after reassignment without moving a note
-- to another client or making a private note public through the Data API.
REVOKE UPDATE ON public.client_notes FROM authenticated, anon, PUBLIC;
GRANT UPDATE (deadline_done) ON public.client_notes TO authenticated;
CREATE POLICY notes_delete ON public.client_notes FOR DELETE TO authenticated USING ((SELECT private.workspace_role()) IN ('admin','member') AND author_id = (SELECT auth.uid()));
CREATE POLICY own_notifications_read ON public.notifications FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL AND recipient_id = (SELECT auth.uid()));
CREATE POLICY own_notifications_update ON public.notifications FOR UPDATE TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL AND recipient_id = (SELECT auth.uid())) WITH CHECK ((SELECT private.workspace_role()) IS NOT NULL AND recipient_id = (SELECT auth.uid()));
CREATE POLICY mentions_insert ON public.notifications FOR INSERT TO authenticated WITH CHECK ((SELECT private.workspace_role()) IN ('admin','member') AND actor_id = (SELECT auth.uid()) AND (client_id IS NULL OR private.can_edit_client(client_id)));
CREATE POLICY activity_read ON public.activity_log FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IS NOT NULL);
CREATE POLICY activity_insert ON public.activity_log FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND private.can_edit_client(client_id));

CREATE OR REPLACE FUNCTION public.create_implementation(client_fields jsonb, from_trial uuid DEFAULT NULL, fallback_steps jsonb DEFAULT '[]'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  actor uuid := auth.uid();
  actor_role text := private.workspace_role();
  new_id uuid;
  existing_id uuid;
  assigned_owner uuid;
  step_count integer;
BEGIN
  IF actor IS NULL OR actor_role IS NULL OR actor_role NOT IN ('admin','member') THEN RAISE EXCEPTION 'Only members and admins can create clients.'; END IF;
  IF NULLIF(btrim(client_fields->>'name'), '') IS NULL THEN RAISE EXCEPTION 'Client name is required.'; END IF;
  assigned_owner := COALESCE(NULLIF(client_fields->>'owner_id','')::uuid, actor);
  IF actor_role <> 'admin' AND assigned_owner <> actor THEN RAISE EXCEPTION 'Only admins can assign a client to another member.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = assigned_owner AND role IN ('admin','member')) THEN RAISE EXCEPTION 'Choose a member or admin as the owner.'; END IF;
  IF from_trial IS NOT NULL THEN
    SELECT converted_client_id INTO existing_id FROM public.trial_accounts WHERE id = from_trial FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Trial account was not found.'; END IF;
    IF existing_id IS NOT NULL THEN RETURN existing_id; END IF;
  END IF;
  INSERT INTO public.clients(name, industry, company_size, owner_id, kickoff_date, notes, ticket_size, sales_spoc, country, modules, account_url, weekly_offs, tz_offset, billing_type, created_by)
  VALUES (btrim(client_fields->>'name'), NULLIF(client_fields->>'industry',''), NULLIF(client_fields->>'company_size',''), assigned_owner,
    NULLIF(client_fields->>'kickoff_date','')::date, NULLIF(client_fields->>'notes',''), NULLIF(client_fields->>'ticket_size',''), NULLIF(client_fields->>'sales_spoc',''),
    NULLIF(client_fields->>'country',''), ARRAY(SELECT jsonb_array_elements_text(COALESCE(client_fields->'modules','[]'::jsonb))), NULLIF(client_fields->>'account_url',''),
    NULLIF(client_fields->>'weekly_offs',''), NULLIF(client_fields->>'tz_offset',''), NULLIF(client_fields->>'billing_type',''), actor)
  RETURNING id INTO new_id;
  INSERT INTO public.plan_steps(client_id, step_name, ideated_day_range, step_order, description, status)
    SELECT new_id, step_name, ideated_day_range, step_order, description, 'not_started' FROM public.step_templates ORDER BY step_order;
  GET DIAGNOSTICS step_count = ROW_COUNT;
  IF step_count = 0 THEN
    INSERT INTO public.plan_steps(client_id, step_name, ideated_day_range, step_order, description, status)
    SELECT new_id, s.step_name, s.ideated_day_range, s.step_order, s.description, 'not_started'
    FROM jsonb_to_recordset(fallback_steps) AS s(step_name text, ideated_day_range text, step_order integer, description text);
    GET DIAGNOSTICS step_count = ROW_COUNT;
  END IF;
  IF step_count = 0 THEN RAISE EXCEPTION 'The default plan is empty. Add plan steps in Settings.'; END IF;
  IF from_trial IS NOT NULL THEN
    UPDATE public.trial_accounts SET status = 'Converted', converted_client_id = new_id WHERE id = from_trial;
    IF NOT FOUND THEN RAISE EXCEPTION 'The trial conversion could not be saved.'; END IF;
  END IF;
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.create_implementation(jsonb,uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_implementation(jsonb,uuid,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.reorder_plan_templates(ordered_ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF private.workspace_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Only admins can reorder the default plan.'; END IF;
  LOCK TABLE public.step_templates IN SHARE ROW EXCLUSIVE MODE;
  IF cardinality(ordered_ids) IS DISTINCT FROM (SELECT count(*) FROM public.step_templates) OR
    cardinality(ordered_ids) IS DISTINCT FROM (SELECT count(DISTINCT requested.id) FROM unnest(ordered_ids) AS requested(id)) OR
    EXISTS (SELECT 1 FROM unnest(ordered_ids) AS requested(id) WHERE NOT EXISTS (SELECT 1 FROM public.step_templates s WHERE s.id = requested.id))
  THEN RAISE EXCEPTION 'The default plan changed. Refresh before reordering.'; END IF;
  UPDATE public.step_templates s SET step_order = ordered.position, updated_at = now()
  FROM unnest(ordered_ids) WITH ORDINALITY ordered(id, position) WHERE s.id = ordered.id;
END $$;
REVOKE ALL ON FUNCTION public.reorder_plan_templates(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_plan_templates(uuid[]) TO authenticated;

-- Keep the existing RPC, but put its privileged auth-table lookup outside the
-- exposed schema and require current workspace membership, even with an old JWT.
CREATE OR REPLACE FUNCTION private.member_login_times()
RETURNS TABLE(id uuid, email text, last_sign_in_at timestamptz, created_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT au.id, au.email, au.last_sign_in_at, au.created_at FROM auth.users au
  WHERE (auth.jwt()->>'email') = 'harshit.rajput@taqtics.co' AND private.workspace_role() = 'admin'
  ORDER BY au.last_sign_in_at DESC NULLS LAST
$$;
REVOKE ALL ON FUNCTION private.member_login_times() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.member_login_times() TO authenticated;
CREATE OR REPLACE FUNCTION public.get_member_login_times()
RETURNS TABLE(id uuid, email text, last_sign_in_at timestamptz, created_at timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT * FROM private.member_login_times()
$$;
REVOKE ALL ON FUNCTION public.get_member_login_times() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_login_times() TO authenticated;
COMMIT;
