-- New-template (November 2026) COFs no longer track Device access as a client input; the other five
-- inputs are unchanged. COFs on the older template still list it. Clients already created from the new
-- template drop the input if it has not been recorded and no Go-Live Report exists.
CREATE OR REPLACE FUNCTION private.validate_delivery_conditions(terms jsonb, excerpt text)
RETURNS void LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE k text; clause text; normalized text := private.normalize_cof_clause(excerpt); section text; expected_section text; fee_line text; template jsonb := jsonb_build_object(
 'fee','Works begin on the day the onboarding fee is received',
 'dependencies','The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer nominations and device access when Taqtics asks for them.',
 'lateSubmissions','Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period is completed later under the Client''s monthly Professional Support hours. This does not extend the Onboarding Period.',
 'exclusions','Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch, hardware or network setup, and languages not listed above.',
 'goLiveReport','At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured. The Subscription Term starts as set out in the COF.',
 'changeControl','The quantities above are the agreed scope. Additional items or quantities are handled through a Change Request (CRF) or Professional Services.');
BEGIN
  -- November 2026 scope sheet: Sections 4-7 replace "How Onboarding Works"; it has no late-inputs rule.
  IF terms->>'lateSubmissionPolicy' = 'not_in_cof' THEN
    DECLARE v2 jsonb := jsonb_build_object(
      'changeControl','Subject to the scope identified in this Scope Sheet, the configuration activities may include: (a) creation and configuration of applicable Locations and organisational structures; (b) creation and configuration of User accounts and applicable User hierarchies; (c) configuration of agreed use cases, processes and workflows; (d) configuration of checklists, audit templates, issue categories and related operational components; (e) configuration of dashboards and reporting features included within the agreed scope; (f) configuration of applicable language, content and Platform settings; (g) configuration of agreed AI Review / VM templates, where applicable; and (h) review and validation of the configured Platform with the Client prior to training and launch. The specific configuration activities shall be limited to the modules, quantities and requirements identified in this Scope Sheet and shall not include Professional Services or other out-of-scope work unless expressly agreed in writing.',
      'exclusions','The following items are outside the scope recorded in this Scope Sheet and may be addressed separately through the applicable CRF or Professional Services process, as applicable: (a) on-site visits or travel; (b) custom software development; (c) API integrations or bespoke integrations; (d) bespoke reports, dashboards or functionality not included in the agreed scope; (e) authoring of SOPs, checklist content or other substantive Client content from scratch; (f) hardware procurement or device setup; (g) network configuration or remediation at Client locations; (h) configuration of modules, features or products not identified as being in scope; (i) configuration volumes exceeding the quantities identified in this Scope Sheet; and (j) any other requirement materially outside the agreed configuration scope.',
      'dependencies','The Client shall provide such information, access, personnel and other inputs reasonably required by Taqtics to undertake the configuration and rollout activities, including: (a) completed configuration and data requirements reasonably requested by Taqtics; (b) a designated Client SPOC responsible for coordinating implementation activities and obtaining required decisions and approvals; (c) relevant source materials required for configuration of checklists, audits, workflows and other agreed items; (d) required User information and access details necessary for User creation and configuration; (e) nominated trainers and relevant trainee groups for scheduled training sessions; and (f) devices, connectivity, access permissions and other Client-side technical requirements necessary for configuration, testing, training and launch. The Client shall provide such information, approvals, access and other dependencies within the timelines reasonably requested by Taqtics to facilitate implementation.',
      'goLiveReport','Following completion of the applicable configuration activities, Taqtics shall make the configured Platform available to the Client for review and validation. The Client shall review the configured Platform and provide its comments, corrections or approvals within a reasonable period communicated by Taqtics. Comments relating to configuration items within the agreed scope shall be considered by Taqtics for incorporation as part of the implementation. Any requirement that constitutes a material change to, or falls outside, the agreed configuration scope may be addressed separately through the applicable CRF or Professional Services process, as applicable.');
      v2_section text;
    BEGIN
      IF jsonb_typeof(terms) IS DISTINCT FROM 'object' OR terms->'version' IS DISTINCT FROM '1'::jsonb
        OR terms->'feeBeforeKickoff' IS DISTINCT FROM 'true'::jsonb OR terms->'startOnFeeReceipt' IS DISTINCT FROM 'true'::jsonb
        OR terms->'goLiveReportRequired' IS DISTINCT FROM 'true'::jsonb THEN
        RAISE EXCEPTION 'Review the signed COF delivery conditions before starting onboarding.';
      END IF;
      IF terms->'dependencies' IS DISTINCT FROM '[{"id":"configuration-data","label":"Configuration and data requirements"},{"id":"client-spoc","label":"Client SPOC"},{"id":"source-material","label":"Source material (SOPs, checklists and audit formats)"},{"id":"user-details","label":"User details"},{"id":"trainer-nominations","label":"Trainer nominations"}]'::jsonb
        OR terms->'exclusions' IS DISTINCT FROM '["On-site visits or travel","Custom software development","API or bespoke integrations","Bespoke reports, dashboards or functionality","Writing SOPs, checklist content or other Client content from scratch","Hardware procurement or device setup","Network configuration or remediation at Client locations","Modules, features or products not in scope","Configuration volumes above the agreed quantities","Other requirements materially outside the agreed scope"]'::jsonb
        OR jsonb_typeof(terms->'clauses') IS DISTINCT FROM 'object' OR terms->'clauses'->>'lateSubmissions' IS DISTINCT FROM '' THEN
        RAISE EXCEPTION 'The complete signed COF client inputs, exclusions and clauses are required.';
      END IF;
      IF private.normalize_cof_clause(terms->'clauses'->>'fee') IS DISTINCT FROM private.normalize_cof_clause(template->>'fee') THEN RAISE EXCEPTION 'The fee clause is missing or differs from the supported signed COF terms.'; END IF;
      FOREACH k IN ARRAY ARRAY['dependencies','exclusions','goLiveReport','changeControl'] LOOP
        IF jsonb_typeof(terms->'clauses'->k) IS DISTINCT FROM 'string' OR private.normalize_cof_clause(terms->'clauses'->>k) IS DISTINCT FROM private.normalize_cof_clause(v2->>k) THEN RAISE EXCEPTION 'The % clause is missing or differs from the supported signed COF terms.',k; END IF;
      END LOOP;
      IF (SELECT count(*) FROM regexp_split_to_table(replace(COALESCE(excerpt,''),E'\r',''),E'\n') l WHERE btrim(l) ~* '^Start(\t| {2,}| *: *)')<>1 THEN RAISE EXCEPTION 'The signed COF must contain one supported Start condition.'; END IF;
      SELECT regexp_replace(btrim(l),'^Start(\t| {2,}| *: *)','','i') INTO fee_line FROM regexp_split_to_table(replace(excerpt,E'\r',''),E'\n') l WHERE btrim(l) ~* '^Start(\t| {2,}| *: *)';
      IF private.normalize_cof_clause(fee_line)<>private.normalize_cof_clause(template->>'fee') OR array_length(string_to_array(normalized,'4. configuration activities'),1)<>2 THEN RAISE EXCEPTION 'The signed COF start or delivery section requires review.'; END IF;
      v2_section := btrim(regexp_replace('4. configuration activities'||split_part(normalized,'4. configuration activities',2),'[[:space:]]*no signature by the client is required for acceptance of this scope sheet$',''));
      IF private.normalize_cof_clause(v2_section)<>private.normalize_cof_clause('4. Configuration Activities '||(v2->>'changeControl')||' '||'5. Out-of-Scope Items '||(v2->>'exclusions')||' '||'6. Client Dependencies '||(v2->>'dependencies')||' '||'7. Configuration Validation '||(v2->>'goLiveReport')) THEN RAISE EXCEPTION 'Additional, missing or modified onboarding clauses need review before this signed COF workflow can be used.'; END IF;
    END;
    RETURN;
  END IF;
  IF jsonb_typeof(terms) IS DISTINCT FROM 'object' OR terms->'version' IS DISTINCT FROM '1'::jsonb
    OR terms->'feeBeforeKickoff' IS DISTINCT FROM 'true'::jsonb OR terms->'startOnFeeReceipt' IS DISTINCT FROM 'true'::jsonb
    OR terms->>'lateSubmissionPolicy' IS DISTINCT FROM 'professional_support_no_extension'
    OR terms->'goLiveReportRequired' IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'Review the signed COF delivery conditions before starting onboarding.';
  END IF;
  IF terms->'dependencies' IS DISTINCT FROM '[{"id":"client-spoc","label":"Client SPOC"},{"id":"source-material","label":"Source material (SOPs, checklists and audit formats)"},{"id":"user-details","label":"User details"},{"id":"trainer-nominations","label":"Trainer nominations"},{"id":"device-access","label":"Device access"}]'::jsonb
    OR terms->'exclusions' IS DISTINCT FROM '["On-site visits","Custom development","Integrations","Writing SOP or checklist content from scratch","Hardware or network setup","Languages not listed in the signed scope"]'::jsonb
    OR jsonb_typeof(terms->'clauses') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'The complete signed COF client inputs, exclusions and clauses are required.'; END IF;
  FOREACH k IN ARRAY ARRAY['fee','dependencies','lateSubmissions','exclusions','goLiveReport','changeControl'] LOOP
    clause := terms->'clauses'->>k;
    IF jsonb_typeof(terms->'clauses'->k) IS DISTINCT FROM 'string' OR private.normalize_cof_clause(clause) IS DISTINCT FROM private.normalize_cof_clause(template->>k) THEN RAISE EXCEPTION 'The % clause is missing or differs from the supported signed COF terms.',k; END IF;
  END LOOP;
  IF (SELECT count(*) FROM regexp_split_to_table(replace(COALESCE(excerpt,''),E'\r',''),E'\n') l WHERE btrim(l) ~* '^Start(\t| {2,}| *: *)')<>1 THEN RAISE EXCEPTION 'The signed COF must contain one supported Start condition.'; END IF;
  SELECT regexp_replace(btrim(l),'^Start(\t| {2,}| *: *)','','i') INTO fee_line FROM regexp_split_to_table(replace(excerpt,E'\r',''),E'\n') l WHERE btrim(l) ~* '^Start(\t| {2,}| *: *)';
  IF private.normalize_cof_clause(fee_line)<>private.normalize_cof_clause(template->>'fee') OR array_length(regexp_split_to_array(normalized,'how onboarding works'),1)<>2 THEN RAISE EXCEPTION 'The signed COF start or delivery section requires review.'; END IF;
  section:=btrim(regexp_replace(split_part(normalized,'how onboarding works',2),'[[:space:]]*(?:[0-9]+[.)]?[[:space:]]*)?signatures.*$','','i'));
  section:=regexp_replace(section,'([1-6])\)','\1.','g');
  expected_section:='1. '||(template->>'changeControl')||' 2. '||(template->>'dependencies')||' 3. '||(template->>'lateSubmissions')||' 4. '||(template->>'exclusions')||' 5. '||(template->>'goLiveReport')||' 6. This document records scope only. It does not change the COF, MSA or Terms.';
  IF private.normalize_cof_clause(section)<>private.normalize_cof_clause(expected_section) THEN RAISE EXCEPTION 'Additional, missing or modified onboarding clauses need review before this signed COF workflow can be used.'; END IF;
END $$;

DELETE FROM public.client_dependencies d USING public.client_delivery cd
WHERE d.client_id = cd.client_id AND cd.conditions->>'lateSubmissionPolicy' = 'not_in_cof'
  AND d.dependency_key = 'device-access' AND d.received_on IS NULL AND d.notes = ''
  AND NOT EXISTS (SELECT 1 FROM public.go_live_reports r WHERE r.client_id = d.client_id);

UPDATE public.plan_steps s SET description = replace(s.description, '; Device access.', '.')
FROM public.client_delivery cd
WHERE s.client_id = cd.client_id AND cd.conditions->>'lateSubmissionPolicy' = 'not_in_cof'
  AND s.step_name = 'Collect client inputs' AND s.description LIKE '%; Device access.%';
