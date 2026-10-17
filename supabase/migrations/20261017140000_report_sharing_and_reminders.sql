-- 1. Record when the Go-Live Report was sent to the client and when they acknowledged it.
--    The report itself stays fixed; this is a separate, editable record.
CREATE TABLE public.go_live_report_shares (
  client_id uuid PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  sent_on date NOT NULL,
  sent_to text NOT NULL CHECK (length(btrim(sent_to)) BETWEEN 1 AND 320),
  acknowledged_on date CHECK (acknowledged_on IS NULL OR acknowledged_on >= sent_on),
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.go_live_report_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.go_live_report_shares FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.go_live_report_shares TO authenticated;
CREATE POLICY workspace_read ON public.go_live_report_shares FOR SELECT TO authenticated USING ((SELECT private.workspace_role()) IN ('admin','member'));
CREATE POLICY owner_insert ON public.go_live_report_shares FOR INSERT TO authenticated
  WITH CHECK (private.can_edit_client(client_id) AND EXISTS (SELECT 1 FROM public.go_live_reports r WHERE r.client_id = go_live_report_shares.client_id));
CREATE POLICY owner_update ON public.go_live_report_shares FOR UPDATE TO authenticated
  USING (private.can_edit_client(client_id)) WITH CHECK (private.can_edit_client(client_id));

CREATE OR REPLACE FUNCTION private.stamp_report_share()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.sent_on > (now() AT TIME ZONE 'Asia/Kolkata')::date OR NEW.acknowledged_on > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RAISE EXCEPTION 'Dates cannot be in the future.';
  END IF;
  NEW.sent_to := btrim(NEW.sent_to);
  NEW.recorded_by := COALESCE(auth.uid(), NEW.recorded_by);
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.stamp_report_share() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER stamp_report_share BEFORE INSERT OR UPDATE ON public.go_live_report_shares FOR EACH ROW EXECUTE FUNCTION private.stamp_report_share();
CREATE TRIGGER audit_go_live_report_shares AFTER INSERT OR UPDATE OR DELETE ON public.go_live_report_shares FOR EACH ROW EXECUTE FUNCTION private.audit_row('onboarding', 'Go-Live Report sharing', 'sent_to');

-- 2. Notifications gain a system "reminder" type. People can still only create mentions.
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
  -- Only the scheduled job (no signed-in user) can send reminders.
  IF NOT (auth.uid() IS NULL AND NEW.type = 'reminder') THEN NEW.type := 'mention'; END IF;
  NEW.is_read := false;
  NEW.created_at := now();
  NEW.context := left(NEW.context, 80);
  NEW.preview := left(NEW.preview, 160);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.prepare_notification() FROM PUBLIC, anon, authenticated;

-- 3. Daily onboarding reminders to each client's owner. Each kind repeats at most every few days.
CREATE OR REPLACE FUNCTION private.remind(target uuid, recipient uuid, kind text, message text, quiet interval)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.notifications n WHERE n.client_id = target AND n.recipient_id = recipient AND n.type = 'reminder' AND n.context = kind AND n.created_at > now() - quiet) THEN RETURN 0; END IF;
  INSERT INTO public.notifications (recipient_id, type, client_id, context, preview, link_path) VALUES (recipient, 'reminder', target, kind, message, '/clients/' || target);
  RETURN 1;
END $$;

CREATE OR REPLACE FUNCTION private.send_onboarding_reminders(today date DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c record; sent integer := 0; period_end date; missing integer; open_tasks integer;
BEGIN
  FOR c IN
    SELECT cl.id, cl.owner_id, (cl.created_at AT TIME ZONE 'Asia/Kolkata')::date AS created_on, d.fee_received_on,
      CASE WHEN s.scope->>'implementationDays' ~ '^[0-9]{1,4}$' THEN (s.scope->>'implementationDays')::integer END AS days,
      r.created_at AS report_at, sh.sent_on
    FROM public.clients cl
    JOIN public.client_scope s ON s.client_id = cl.id
    LEFT JOIN public.client_delivery d ON d.client_id = cl.id
    LEFT JOIN public.go_live_reports r ON r.client_id = cl.id
    LEFT JOIN public.go_live_report_shares sh ON sh.client_id = cl.id
    WHERE cl.owner_id IS NOT NULL AND NOT COALESCE(cl.is_handed_over, false)
  LOOP
    IF c.fee_received_on IS NULL THEN
      IF today - c.created_on >= 3 THEN
        sent := sent + private.remind(c.id, c.owner_id, 'reminder:fee', format('Record the onboarding fee receipt. The signed COF was added %s days ago.', today - c.created_on), interval '3 days');
      END IF;
      CONTINUE;
    END IF;
    period_end := c.fee_received_on + COALESCE(c.days, 0) - 1;
    IF c.report_at IS NULL THEN
      SELECT count(*) INTO missing FROM public.client_dependencies cd WHERE cd.client_id = c.id AND cd.received_on IS NULL;
      SELECT count(*) INTO open_tasks FROM public.plan_steps ps WHERE ps.client_id = c.id AND ps.status <> 'done' AND NOT ps.scope_item_ids && ARRAY['go-live-report','handover'];
      IF missing > 0 AND today - c.fee_received_on >= 7 AND today <= period_end THEN
        sent := sent + private.remind(c.id, c.owner_id, 'reminder:inputs', format('%s client input%s still outstanding.', missing, CASE WHEN missing = 1 THEN ' is' ELSE 's are' END), interval '3 days');
      END IF;
      IF c.days IS NOT NULL AND period_end - today BETWEEN 0 AND 7 THEN
        sent := sent + private.remind(c.id, c.owner_id, 'reminder:period', format('The onboarding period ends on %s, with %s task%s open.', to_char(period_end, 'FMDD Mon'), open_tasks, CASE WHEN open_tasks = 1 THEN '' ELSE 's' END), interval '7 days');
      ELSIF c.days IS NOT NULL AND today > period_end THEN
        sent := sent + private.remind(c.id, c.owner_id, 'reminder:report', format('The onboarding period ended on %s. Save the Go-Live Report.', to_char(period_end, 'FMDD Mon')), interval '3 days');
      END IF;
    ELSIF c.sent_on IS NULL AND c.report_at < now() - interval '2 days' THEN
      sent := sent + private.remind(c.id, c.owner_id, 'reminder:send-report', 'Send the Go-Live Report to the client and record when it was sent.', interval '3 days');
    END IF;
  END LOOP;
  RETURN sent;
END $$;
REVOKE ALL ON FUNCTION private.remind(uuid, uuid, text, text, interval) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.send_onboarding_reminders(date) FROM PUBLIC, anon, authenticated;

-- Every day at 09:00 IST (03:30 UTC) with Supabase's built-in pg_cron. Skipped where pg_cron is unavailable (tests).
DO $cron$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN RETURN; END IF;
  CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'onboarding-reminders';
  PERFORM cron.schedule('onboarding-reminders', '30 3 * * *', 'SELECT private.send_onboarding_reminders()');
END
$cron$;
