-- Sample data for the experiment copy. Every company, person and number here is made up.
-- Safe to run once on an empty database. Owner of everything = the first admin.
DO $$
DECLARE
  me uuid := (SELECT id FROM public.profiles WHERE role = 'admin' ORDER BY (email ILIKE '%@gmail.com') DESC, created_at LIMIT 1);
  me_name text := (SELECT coalesce(full_name, email) FROM public.profiles WHERE id = (SELECT id FROM public.profiles WHERE role = 'admin' ORDER BY (email ILIKE '%@gmail.com') DESC, created_at LIMIT 1));
  c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); c3 uuid := gen_random_uuid();
  c4 uuid := gen_random_uuid(); c5 uuid := gen_random_uuid(); c6 uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); t3 uuid := gen_random_uuid();
  t4 uuid := gen_random_uuid(); t5 uuid := gen_random_uuid();
  a uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'No admin profile yet: sign in once first.'; END IF;
  IF EXISTS (SELECT 1 FROM public.clients WHERE name = 'Brew Lane Cafés') THEN RAISE EXCEPTION 'Sample data is already loaded.'; END IF;

  -- ── Implementations ──────────────────────────────────────────────
  INSERT INTO public.clients (id, name, business_name, industry, company_size, owner_id, created_by, status, country, modules, account_url,
    billing_type, stores_subscribed, mrr_usd, onboarding_period_days, kickoff_date, tentative_start, rollout, ticket_size, sales_spoc,
    cof_number, csm_name, is_handed_over, handover_date, flagged, flag_note, flagged_at, flagged_by, last_activity_at, hold_status)
  VALUES
  (c1,'Brew Lane Cafés','Brew Lane Hospitality Pvt Ltd','Food & Beverage (QSR)','51-200',me,me,'on_track','India',
    ARRAY['Checklists','Audits','Issue tracking'],'https://brewlane.example.com','Store-wise',40,1200,30,'2026-12-10',NULL,'single','Mid-market','Riya Kapoor',
    'COF-2026-101',NULL,false,NULL,false,NULL,NULL,NULL,now() - interval '1 day',NULL),
  (c2,'UrbanKart Grocers','UrbanKart Retail LLC','Retail','201-500',me,me,'at_risk','United Arab Emirates',
    ARRAY['Checklists','Audits','Visual merchandising','Training'],'https://urbankart.example.com','Store-wise',120,3600,60,'2026-11-20',NULL,'phased','Enterprise','Arjun Mehta',
    'COF-2026-094',NULL,false,NULL,true,'Store list still not shared by the client. Training slips if it is not in by 5 Jan.',now() - interval '2 days',me,now() - interval '2 days',NULL),
  (c3,'Spice Route Kitchens','Spice Route Foods Pvt Ltd','Food & Beverage (QSR)','11-50',me,me,'on_track','India',
    ARRAY['Checklists','Issue tracking'],'https://spiceroute.example.com','Store-wise',25,750,30,'2026-12-22',NULL,'single','SMB','Riya Kapoor',
    'COF-2026-108',NULL,false,NULL,false,NULL,NULL,NULL,now() - interval '3 hours',NULL),
  (c4,'Nova Fitness Clubs','Nova Wellness Co','Fitness','51-200',me,me,'on_track','Saudi Arabia',
    ARRAY['Checklists','Audits','Assets'],'https://novafitness.example.com','Store-wise',18,540,30,'2026-12-01',NULL,'single','SMB','Arjun Mehta',
    'COF-2026-089',NULL,false,NULL,false,NULL,NULL,NULL,now() - interval '5 hours',NULL),
  (c5,'FreshFold Laundry','FreshFold Services Pvt Ltd','Services','201-500',me,me,'handed_over','India',
    ARRAY['Checklists','Audits','Issue tracking','Reports'],'https://freshfold.example.com','Store-wise',60,1800,45,'2026-10-10',NULL,'single','Mid-market','Riya Kapoor',
    'COF-2026-071','Neha Iyer',true,'2026-11-28',false,NULL,NULL,NULL,now() - interval '20 days',NULL),
  (c6,'Coastal Pharmacy','Coastal Health Retail Pvt Ltd','Pharmacy','201-500',me,me,'blocked_on_client','India',
    ARRAY['Checklists','Audits'],'https://coastalpharmacy.example.com','Store-wise',80,2400,45,NULL,'2027-01-12','single','Enterprise','Arjun Mehta',
    'COF-2026-112',NULL,false,NULL,false,NULL,NULL,NULL,now() - interval '4 days',NULL);

  INSERT INTO public.client_markers (client_id, marker, done_on, done_by, done_by_name) VALUES
  (c1,'paid','2026-12-10',me,me_name),(c1,'requested','2026-12-10',me,me_name),(c1,'received','2026-12-15',me,me_name),(c1,'configured','2026-12-22',me,me_name),(c1,'approved','2026-12-24',me,me_name),
  (c2,'paid','2026-11-20',me,me_name),(c2,'requested','2026-11-21',me,me_name),(c2,'received','2026-12-08',me,me_name),
  (c3,'paid','2026-12-22',me,me_name),(c3,'requested','2026-12-22',me,me_name),
  (c4,'paid','2026-12-01',me,me_name),(c4,'requested','2026-12-01',me,me_name),(c4,'received','2026-12-04',me,me_name),(c4,'configured','2026-12-11',me,me_name),
  (c4,'approved','2026-12-12',me,me_name),(c4,'trained','2026-12-16',me,me_name),(c4,'adopted','2026-12-29',me,me_name),
  (c5,'paid','2026-10-10',me,me_name),(c5,'requested','2026-10-10',me,me_name),(c5,'received','2026-10-16',me,me_name),(c5,'configured','2026-10-27',me,me_name),
  (c5,'approved','2026-10-29',me,me_name),(c5,'trained','2026-11-04',me,me_name),(c5,'adopted','2026-11-20',me,me_name),(c5,'onboarded','2026-11-25',me,me_name),(c5,'handed_over','2026-11-28',me,me_name),
  (c6,'paid','2026-12-26',me,me_name);

  INSERT INTO public.client_spocs (client_id, name, email, department, phone, sort_order) VALUES
  (c1,'Kabir Sethi','kabir@brewlane.example.com','Operations','+91 90000 11111',1),
  (c2,'Layla Hassan','layla@urbankart.example.com','Store operations','+971 50 000 2222',1),
  (c2,'Omar Farouk','omar@urbankart.example.com','IT',NULL,2),
  (c3,'Meera Pillai','meera@spiceroute.example.com','Quality',NULL,1),
  (c4,'Faisal Al-Harbi','faisal@novafitness.example.com','Facilities',NULL,1),
  (c5,'Rohan Desai','rohan@freshfold.example.com','Operations',NULL,1),
  (c6,'Anita Rao','anita@coastalpharmacy.example.com','Compliance',NULL,1);

  INSERT INTO public.client_scope_rows (client_id, position, label, row_type, agreed, delivered, status) VALUES
  (c1,1,'Stores','locations',40,40,'delivered'),(c1,2,'Opening & closing checklists','checklists',6,6,'delivered'),(c1,3,'Monthly food-safety audit','audits',2,1,'in_progress'),
  (c2,1,'Stores','locations',120,64,'in_progress'),(c2,2,'Store users','user_ids',360,0,'planned'),(c2,3,'VM audits','vm_audits',4,2,'in_progress'),(c2,4,'Training courses','training',3,0,'planned'),
  (c4,1,'Clubs','locations',18,18,'delivered'),(c4,2,'Equipment checklists','checklists',5,5,'delivered'),(c4,3,'Asset register','assets',1,1,'delivered');

  INSERT INTO public.client_notes (client_id, author_id, author_name, content, is_personal, note_team, note_kind, spoke_with, is_blocker, created_at) VALUES
  (c1,me,me_name,'Kick-off done. Client wants opening checklists live before New Year.',false,'impl','meeting','Kabir Sethi',false,'2026-12-10 11:00+05:30'),
  (c1,me,me_name,'**Configuration approved** on the call. Training planned for 2 Jan.',false,'impl','call','Kabir Sethi',false,'2026-12-24 16:30+05:30'),
  (c2,me,me_name,'Only 64 of 120 stores shared so far. Asked Layla for the rest by 5 Jan.',false,'impl','email','Layla Hassan',true,'2026-12-29 10:15+05:30'),
  (c2,me,me_name,'Phase 2 (Abu Dhabi stores) to start in February.',false,'sales','note',NULL,false,'2026-12-18 14:00+05:30'),
  (c3,me,me_name,'Paid on 22 Dec. Waiting for the store list and SOP documents.',false,'impl','note',NULL,false,'2026-12-22 18:00+05:30'),
  (c4,me,me_name,'All 18 clubs submitting daily. Ready for handover next week.',false,'impl','note',NULL,false,'2026-12-29 12:00+05:30'),
  (c5,me,me_name,'Handed over to Neha (CSM). Client happy with the audit reports.',false,'impl','meeting','Rohan Desai',false,'2026-11-28 15:00+05:30'),
  (c6,me,me_name,'Start moved to 12 Jan: client waiting on internal IT approval.',false,'sales','call','Anita Rao',true,'2026-12-27 11:30+05:30');

  INSERT INTO public.deviation_log (client_id, author_id, note, cause, client_visible, created_at) VALUES
  (c2,me,'Store data came 17 days after payment instead of by Day 5.','client_caused',true,'2026-12-08 10:00+05:30'),
  (c6,me,'Start pushed from 2 Jan to 12 Jan for client IT approval.','client_caused',true,'2026-12-27 11:30+05:30');

  INSERT INTO public.client_use_cases (client_id, use_case_id, is_using)
  SELECT c1, id, true FROM public.use_cases WHERE industry_tag = 'Food & Beverage (QSR)' AND title IN ('Opening readiness','Closing controls','Food safety and HACCP audits');

  -- ── Free trials ──────────────────────────────────────────────────
  INSERT INTO public.trial_accounts (id, name, trial_url, sales_spoc, country, status, trial_start_date, trial_end_date, owner_id, created_by,
    company_size, modules, industry, stores_in_trial, total_stores, mrr_usd, trial_period_days, client_sentiment, lost_reason, converted_client_id, sales_remark)
  VALUES
  (t1,'Peak Bakery','https://peakbakery.example.com','Riya Kapoor','India','Active','2026-12-29','2027-01-02',me,me,'11-50',ARRAY['Checklists'],'Food & Beverage (QSR)',3,22,660,5,'happy',NULL,NULL,'Owner keen; wants opening checklists first.'),
  (t2,'Metro Mart','https://metromart.example.com','Arjun Mehta','United Arab Emirates','Active','2026-12-27','2026-12-31',me,me,'201-500',ARRAY['Checklists','Audits'],'Retail',5,90,2700,5,'neutral',NULL,NULL,NULL),
  (t3,'Green Bowl Salads','https://greenbowl.example.com','Riya Kapoor','India','Completed','2026-12-08','2026-12-12',me,me,'11-50',ARRAY['Checklists'],'Food & Beverage (QSR)',2,12,360,5,'happy',NULL,NULL,'Waiting on budget sign-off in January.'),
  (t4,'Zest Juice Bar','https://zestjuice.example.com','Arjun Mehta','India','Lost','2026-11-24','2026-11-28',me,me,'1-10',ARRAY['Checklists'],'Food & Beverage (QSR)',2,8,240,5,'unhappy','Chose a cheaper local tool.',NULL,NULL),
  (t5,'Brew Lane Cafés','https://brewlane.example.com','Riya Kapoor','India','Converted','2026-11-25','2026-11-29',me,me,'51-200',ARRAY['Checklists','Audits'],'Food & Beverage (QSR)',4,40,1200,5,'happy',NULL,c1,NULL);

  INSERT INTO public.trial_milestones (trial_account_id, milestone, done_on, done_by, done_by_name) VALUES
  (t1,'configured','2026-12-29',me,me_name),(t1,'trained','2026-12-30',me,me_name),
  (t2,'configured','2026-12-27',me,me_name),(t2,'trained','2026-12-28',me,me_name),(t2,'used','2026-12-29',me,me_name),
  (t3,'configured','2026-12-08',me,me_name),(t3,'trained','2026-12-09',me,me_name),(t3,'used','2026-12-10',me,me_name),(t3,'closure_call','2026-12-12',me,me_name),(t3,'ended','2026-12-12',me,me_name),
  (t4,'configured','2026-11-24',me,me_name),(t4,'ended','2026-11-28',me,me_name),
  (t5,'configured','2026-11-25',me,me_name),(t5,'trained','2026-11-26',me,me_name),(t5,'used','2026-11-26',me,me_name),(t5,'closure_call','2026-11-29',me,me_name),(t5,'ended','2026-11-29',me,me_name);

  INSERT INTO public.trial_use_cases (trial_account_id, position, title, module, assigned_to, status) VALUES
  (t1,1,'Opening checklist','Checklists','Store managers','in_use'),(t1,2,'Closing checklist','Checklists','Store managers','configured'),
  (t2,1,'Daily store walk','Checklists','Store managers','in_use'),(t2,2,'Monthly VM audit','Audits','Area managers','shared'),(t2,3,'Cold-chain log','Checklists','Store staff','to_build');

  INSERT INTO public.client_notes (trial_account_id, author_id, author_name, content, is_personal, note_team, note_kind, created_at) VALUES
  (t1,me,me_name,'Trial set up for 3 outlets. Training done with the owner.',false,'impl','call','2026-12-30 12:00+05:30'),
  (t2,me,me_name,'Trial ends today. Closure call booked for 2 Jan.',false,'sales','note','2026-12-31 09:30+05:30'),
  (t4,me,me_name,'Lost on price. Revisit in Q2.',false,'sales','note','2026-11-29 17:00+05:30');

  -- ── Planner ──────────────────────────────────────────────────────
  INSERT INTO public.planner_tasks (user_id, team, person, client_id, trial_account_id, account_name, task, priority, deadline, status, sort_order) VALUES
  (me,'Implementation',me_name,c2,NULL,'UrbanKart Grocers','Chase the remaining 56 stores','Urgent','2027-01-05','open',1),
  (me,'Implementation',me_name,c1,NULL,'Brew Lane Cafés','Run user training for store managers','High','2027-01-02','open',2),
  (me,'Sales','Riya Kapoor',NULL,t2,'Metro Mart','Closure call and pricing follow-up','High','2027-01-02','open',3),
  (me,'Implementation',me_name,c4,NULL,'Nova Fitness Clubs','Prepare go-live report and hand over to CSM','Medium','2027-01-06','open',4),
  (me,'Implementation',me_name,c3,NULL,'Spice Route Kitchens','Collect SOP documents','Medium','2027-01-03','open',5),
  (me,'Implementation',me_name,c5,NULL,'FreshFold Laundry','Share final scope sign-off','Low','2026-11-27','done',6);

  -- ── Customer success ─────────────────────────────────────────────
  INSERT INTO public.csm_members (user_id, added_by_name) VALUES (me, me_name) ON CONFLICT DO NOTHING;
  INSERT INTO public.csm_accounts (created_by, client_id, name, region, account_manager, size, status, store_count, user_count, billing_frequency,
    live_date, renewal_date, csm_name, health, modules, source, churned_on, churn_reason, churn_note, csm_remarks) VALUES
  (me,c5,'FreshFold Laundry','India','Riya Kapoor','Mid-market','active',60,180,'monthly','2026-11-28','2027-11-27','Neha Iyer','good','{"Checklists":true,"Audits":true}','manual',NULL,NULL,NULL,'Weekly reports going well.'),
  (me,NULL,'Harbor Hotels','UAE','Arjun Mehta','Enterprise','active',35,140,'quarterly','2026-06-15','2027-06-14','Neha Iyer','fair','{"Checklists":true,"Audits":true}','manual',NULL,NULL,NULL,'Usage dipped in two hotels.'),
  (me,NULL,'Kiddo Toy Stores','India','Riya Kapoor','SMB','active',22,66,'monthly','2026-08-01','2027-07-31','Vikram Shah','good','{"Checklists":true}','manual',NULL,NULL,NULL,NULL),
  (me,NULL,'Sunrise Diagnostics','India','Arjun Mehta','Mid-market','hold',30,90,'yearly','2026-04-10','2027-04-09','Vikram Shah','poor','{"Audits":true}','manual',NULL,NULL,NULL,'On hold until new budget in April.'),
  (me,NULL,'Bolt Burgers','India','Riya Kapoor','SMB','churned',15,45,'monthly','2026-02-01',NULL,'Neha Iyer','poor','{"Checklists":true}','manual','2026-10-31','price','Moved to a cheaper tool.',NULL);

  FOR a IN SELECT id FROM public.csm_accounts LOOP
    INSERT INTO public.csm_status_events (account_id, created_by, status, on_date, by_name)
    SELECT a, me, status, coalesce(churned_on, live_date, current_date), me_name FROM public.csm_accounts WHERE id = a;
  END LOOP;
END $$;
