const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { PGlite } = require('@electric-sql/pglite')
const root = path.resolve(__dirname,'..')
function loadTs(relative,cache=new Map()){
  const file=path.resolve(root,relative);if(cache.has(file))return cache.get(file).exports
  const module={exports:{}};cache.set(file,module)
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
  const localRequire=name=>name.startsWith('.')?loadTs(path.relative(root,path.resolve(path.dirname(file),`${name}.ts`)),cache):require(name)
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`,{filename:file})(localRequire,module,module.exports)
  return module.exports
}
const {buildScopePlan}=loadTs('src/lib/cof-plan.ts')
const ids = { owner:'20000000-0000-4000-8000-000000000001', other:'20000000-0000-4000-8000-000000000002', admin:'20000000-0000-4000-8000-000000000003', visitor:'20000000-0000-4000-8000-000000000004' }
const date = (offset=0) => new Date(Date.now()+offset*86400000).toISOString().slice(0,10)
const dependencies = [{id:'client-spoc',label:'Client SPOC'},{id:'source-material',label:'Source material (SOPs, checklists and audit formats)'},{id:'user-details',label:'User details'},{id:'trainer-nominations',label:'Trainer nominations'},{id:'device-access',label:'Device access'}]
const clauses = {
  fee:'Works begin on the day the onboarding fee is received',
  dependencies:'The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer nominations and device access when Taqtics asks for them.',
  lateSubmissions:"Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period is completed later under the Client's monthly Professional Support hours. This does not extend the Onboarding Period.",
  exclusions:'Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch, hardware or network setup, and languages not listed above.',
  goLiveReport:'At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured. The Subscription Term starts as set out in the COF.',
  changeControl:'The quantities above are the agreed scope. Additional items or quantities are handled through a Change Request (CRF) or Professional Services.',
}
const conditions={version:1,feeBeforeKickoff:true,startOnFeeReceipt:true,dependencies,lateSubmissionPolicy:'professional_support_no_extension',exclusions:['On-site visits','Custom development','Integrations','Writing SOP or checklist content from scratch','Hardware or network setup','Languages not listed in the signed scope'],goLiveReportRequired:true,clauses}
const excerpt=`Start\t${clauses.fee}\n4. How Onboarding Works\n1. ${clauses.changeControl}\n2. ${clauses.dependencies}\n3. ${clauses.lateSubmissions}\n4. ${clauses.exclusions}\n5. ${clauses.goLiveReport}\n6. This document records scope only. It does not change the COF, MSA or Terms.\n5. Signatures`
let fileNumber=0
function fixture(days=30) {
  const scope={version:2,reference:`COF-WORKFLOW-${++fileNumber}`,client:{name:'Workflow client',country:'India',accountUrl:'',salesSpoc:''},implementationDays:days,contacts:{clientSpoc:'Lead',projectManager:'PM'},
    items:[{id:'locations',group:'general',label:'Locations',included:true,quantity:'10'},{id:'tasks-and-checklists',group:'modules',label:'Tasks & Checklists',included:true,quantity:'Up to 2'},{id:'operational-audit',group:'modules',label:'Operational Audit',included:false,quantity:''}],
    conditions:structuredClone(conditions)}
  return {name:scope.client.name,owner_id:ids.owner,kickoff_date:date(4),cof_scope:{scope,source:{kind:'upload',fileName:'signed.pdf',mimeType:'application/pdf',sha256:fileNumber.toString(16).padStart(64,'0'),annexure:'Annexure II',excerpt,agreement:{status:'signed',signedOn:date(-90),signerName:'Client signer',documentUrl:'https://example.com/signed.pdf',confirmedBy:ids.owner,confirmedAt:new Date().toISOString(),method:'internal_review'}},warnings:[]},scoped_steps:buildScopePlan(scope)}
}
const results=()=>[{key:'item:locations',status:'configured',delivered:'10',notes:''},{key:'item:tasks-and-checklists',status:'configured',delivered:'2',notes:''}]
let passed=0
async function main(){
  const db=new PGlite()
  const scalar=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0]
  const test=async(name,fn)=>{await fn();passed++;console.log(`PASS ${name}`)}
  const as=async who=>{await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[ids[who]||'']);await db.exec(who==='anon'?'SET ROLE anon':'SET ROLE authenticated')}
  const create=async fields=>scalar('SELECT public.create_implementation_with_cof_workflow($1::jsonb,NULL,$2::jsonb)',[JSON.stringify(fields),'[]'])
  const receipt=async(id,offset=-10)=>db.query('SELECT public.record_implementation_fee($1,$2,$3)',[id,date(offset),'Receipt FIN-001'])
  const input=async(id,key,received=-9,notes='Shared by the client')=>db.query('SELECT public.record_client_input($1,$2,$3,$4)',[id,key,received===null?null:date(received),notes])
  const report=async(id,values=results(),outstanding='')=>scalar('SELECT public.publish_go_live_report($1,$2,$3::jsonb,$4)',[id,'Configured the signed scope.',JSON.stringify(values),outstanding])
  const finishWork=async id=>db.query("UPDATE public.plan_steps SET status='done',real_date_completed=$1 WHERE client_id=$2 AND NOT scope_item_ids && ARRAY['go-live-report','handover']",[date(),id])
  try{
    await db.exec(`CREATE ROLE authenticated;CREATE ROLE anon;CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}',raw_app_meta_data jsonb DEFAULT '{"provider":"google"}',email_confirmed_at timestamptz DEFAULT now(),created_at timestamptz DEFAULT now(),last_sign_in_at timestamptz);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('sub',auth.uid()) $$;
      GRANT USAGE ON SCHEMA auth TO authenticated,anon;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO authenticated;`)
    const migrations=fs.readdirSync(path.join(root,'supabase/migrations')).filter(n=>n.endsWith('.sql')).sort()
    for(const file of migrations)await db.exec(fs.readFileSync(path.join(root,'supabase/migrations',file),'utf8'))
    await db.exec('GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated')
    for(const [name,id] of Object.entries(ids)){await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[id,`${name}@taqtics.co`]);await db.query('UPDATE public.profiles SET role=$1 WHERE id=$2',[name==='owner'||name==='other'?'member':name,id])}
    await as('owner')
    const first=fixture();const client=await create(first)
    await test('creation seeds the five client inputs, keeps the signed terms and waits for fee receipt',async()=>{
      assert.equal(await scalar('SELECT kickoff_date FROM public.clients WHERE id=$1',[client]),null)
      assert.deepEqual(await scalar('SELECT modules FROM public.clients WHERE id=$1',[client]),['Tasks & Checklists'])
      assert.deepEqual(await scalar('SELECT conditions FROM public.client_delivery WHERE client_id=$1',[client]),conditions)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_dependencies WHERE client_id=$1',[client])),5)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.plan_steps WHERE client_id=$1',[client])),first.scoped_steps.length)
    })
    await test('a COF on the November 2026 template creates a client with five inputs; an edited one is refused',async()=>{
      const {parseCofConditions}=loadTs('src/lib/cof-conditions.ts')
      const sections=[...fs.readFileSync(path.join(root,'src/lib/cof-conditions.ts'),'utf8').matchAll(/\['(changeControl|exclusions|dependencies|goLiveReport)', '([^']+)', '([^']+)'\]/g)]
      const v2Excerpt=['Start\tWorks begin on the day the onboarding fee is received',...sections.flatMap((s,i)=>[`${i+4}. ${s[2]}`,s[3]]),'No signature by the Client is required for acceptance of this Scope Sheet.'].join('\n')
      const v2=excerptText=>{const f=fixture();f.cof_scope.scope.conditions=parseCofConditions(excerptText);f.cof_scope.source.excerpt=excerptText;f.scoped_steps=buildScopePlan(f.cof_scope.scope);return f}
      const good=v2(v2Excerpt)
      assert.equal(good.cof_scope.scope.conditions.lateSubmissionPolicy,'not_in_cof')
      const id=await create(good)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_dependencies WHERE client_id=$1',[id])),5)
      // The app reads an edited clause as the older template (review required); the database refuses it either way.
      const edited=v2(v2Excerpt)
      edited.cof_scope.source.excerpt=v2Excerpt.replace('(a) on-site visits or travel;','(a) on-site visits;')
      await assert.rejects(create(edited),/modified onboarding clauses/)
    })
    await test('unsupported clauses, old or empty scopes and missing tasks fail creation atomically',async()=>{
      const before=await scalar('SELECT count(*) FROM public.clients')
      for(const mutate of [
        f=>delete f.cof_scope.scope.conditions,
        f=>f.cof_scope.scope.conditions.lateSubmissionPolicy='review_required',
        f=>f.cof_scope.scope.conditions.clauses.fee='Invented payment terms',
        f=>f.cof_scope.scope.conditions.dependencies.pop(),
        f=>f.cof_scope.scope.conditions.exclusions.pop(),
        f=>f.cof_scope.source.excerpt=f.cof_scope.source.excerpt.replace('5. Signatures','7. Payment may be waived.\n5. Signatures'),
        f=>f.cof_scope.scope.version=1,
        f=>f.cof_scope.scope.items.forEach(item=>{item.included=false}),
        f=>f.cof_scope.scope.items[0].group='training',
        f=>{f.scoped_steps=f.scoped_steps.filter(s=>!s.scope_item_ids.includes('item:tasks-and-checklists')).map((s,i)=>({...s,step_order:i+1}))},
        f=>{f.scoped_steps=f.scoped_steps.filter(s=>!s.scope_item_ids.includes('training')).map((s,i)=>({...s,step_order:i+1}))},
        f=>f.scoped_steps.find(s=>s.scope_item_ids.includes('item:tasks-and-checklists')).scope_item_ids=['item:operational-audit'],
      ]){const f=fixture();mutate(f);await assert.rejects(create(f))}
      assert.equal(await scalar('SELECT count(*) FROM public.clients'),before)
    })
    await test('generated plans pass the database for 30, 45, 60 and 90 day periods',async()=>{
      for(const days of [30,45,60,90]){const f=fixture(days);const target=await create(f);assert.equal(Number(await scalar('SELECT count(*) FROM public.plan_steps WHERE client_id=$1',[target])),f.scoped_steps.length)}
    })
    await test('task progress, kickoff, rollout, handover and the report all wait for fee receipt',async()=>{
      await assert.rejects(db.query("UPDATE public.plan_steps SET status='in_progress' WHERE client_id=$1 AND step_order=1",[client]),/fee receipt/)
      await assert.rejects(db.query('UPDATE public.clients SET kickoff_date=$1 WHERE id=$2',[date(),client]),/fee receipt/)
      await assert.rejects(db.query('UPDATE public.clients SET is_handed_over=true WHERE id=$1',[client]),/fee receipt/)
      await assert.rejects(db.query('INSERT INTO public.rollout_confirmations(client_id,confirmed_date,set_by) VALUES($1,$2,$3)',[client,date(),ids.owner]),/fee receipt/)
      await assert.rejects(report(client),/fee receipt/)
    })
    await test('future or pre-signing fee dates and missing payment references are rejected',async()=>{
      await assert.rejects(receipt(client,1),/future/);await assert.rejects(receipt(client,-91),/after signing/)
      await assert.rejects(db.query('SELECT public.record_implementation_fee($1,$2,$3)',[client,date(-10),'']),/reference/)
    })
    await test('another member, visitor and anonymous callers cannot record the fee or client inputs',async()=>{
      for(const actor of ['other','visitor','anon']){await as(actor);await assert.rejects(receipt(client),/owner|permission denied/);await assert.rejects(input(client,'client-spoc'),/owner|permission denied/)}
      await as('owner')
    })
    await receipt(client,-29)
    await test('fee receipt fixes kickoff and the reviewer; client products must match the Modules rows',async()=>{
      assert.equal(await scalar('SELECT kickoff_date::text FROM public.clients WHERE id=$1',[client]),date(-29))
      assert.equal(await scalar('SELECT fee_recorded_by FROM public.client_delivery WHERE client_id=$1',[client]),ids.owner)
      await assert.rejects(receipt(client,-9),/cannot be changed/)
      await assert.rejects(db.query('UPDATE public.client_delivery SET fee_recorded_by=$1 WHERE client_id=$2',[ids.other,client]),/permission denied/)
      await assert.rejects(db.query('UPDATE public.clients SET kickoff_date=$1 WHERE id=$2',[date(-9),client]),/fixed/)
      await assert.rejects(db.query("UPDATE public.clients SET modules=ARRAY['Operational Audit'] WHERE id=$1",[client]),/must match the signed COF/)
    })
    await test('client inputs are a simple checklist and never block tasks',async()=>{
      await db.query("UPDATE public.plan_steps SET status='in_progress' WHERE client_id=$1 AND 'item:tasks-and-checklists'=ANY(scope_item_ids)",[client])
      await assert.rejects(input(client,'client-spoc',1),/future/)
      await assert.rejects(input(client,'not-in-scope'),/not in the signed COF/)
      await assert.rejects(db.query("UPDATE public.client_dependencies SET label='Renamed' WHERE client_id=$1",[client]),/permission denied|must match/)
      await input(client,'client-spoc',-28,'Ops lead named')
      await input(client,'client-spoc',-27,'Ops lead confirmed')
      assert.deepEqual((await db.query("SELECT received_on::text,notes FROM public.client_dependencies WHERE client_id=$1 AND dependency_key='client-spoc'",[client])).rows[0],{received_on:date(-27),notes:'Ops lead confirmed'})
      await input(client,'client-spoc',null,'')
      assert.equal(await scalar("SELECT received_on FROM public.client_dependencies WHERE client_id=$1 AND dependency_key='client-spoc'",[client]),null)
    })
    await test('signed tasks keep their references and cannot be deleted; extra internal tasks are allowed',async()=>{
      await assert.rejects(db.query("UPDATE public.plan_steps SET scope_item_ids=ARRAY['kickoff'] WHERE client_id=$1 AND step_order=2",[client]),/cannot change/)
      await assert.rejects(db.query("DELETE FROM public.plan_steps WHERE client_id=$1 AND step_order=1",[client]),/cannot be deleted/)
      await assert.rejects(db.query("INSERT INTO public.plan_steps(client_id,step_name,ideated_day_range,step_order,scope_item_ids) VALUES($1,'Excluded audit','D3',40,ARRAY['item:operational-audit'])",[client]),/not in the signed COF/)
      await db.query("INSERT INTO public.plan_steps(client_id,step_name,ideated_day_range,step_order) VALUES($1,'Internal check-in','D3',40)",[client])
      await db.query("DELETE FROM public.plan_steps WHERE client_id=$1 AND step_name='Internal check-in'",[client])
      const legacy=await db.transaction(async tx=>{await tx.query("SELECT set_config('app.cof_workflow_create','on',true)");return (await tx.query('SELECT private.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify({name:'Legacy destination',owner_id:ids.owner,modules:[]}), '[]'])).rows[0].create_implementation})
      await assert.rejects(db.query('UPDATE public.plan_steps SET client_id=$1 WHERE client_id=$2',[legacy,client]),/cannot be moved/)
    })
    await test('the report waits for finished tasks or the end of the period, and handover waits for the report',async()=>{
      const early=await create(fixture());await receipt(early)
      await assert.rejects(report(early),/Finish the onboarding tasks/)
      await finishWork(early);await report(early)
      await assert.rejects(report(client),/Explain the unfinished work/)
      await assert.rejects(db.query("UPDATE public.plan_steps SET status='done',real_date_completed=$1 WHERE client_id=$2 AND 'go-live-report'=ANY(scope_item_ids)",[date(),client]),/Go-Live Report/)
      for(const sql of ["status='handed_over'","status_override='handed_over'","is_handed_over=true",`handover_date='${date()}'`])await assert.rejects(db.query(`UPDATE public.clients SET ${sql} WHERE id=$1`,[client]),/Go-Live Report/)
    })
    await finishWork(client)
    await test('the report needs one valid result per in-scope row and a note for every gap',async()=>{
      for(const change of [a=>a.pop(),a=>a.push(a[0]),a=>{a[0].key='item:operational-audit'},a=>{a[0].status='done'},a=>{delete a[0].status},a=>{a[1].status='partial'},a=>{a[1].delivered='x'.repeat(201)}]){const a=results();change(a);await assert.rejects(report(client,a))}
      const a=results();a[1].status='partial';a[1].delivered='1';a[1].notes='One template waits for the client.'
      await report(client,a)
    })
    await test('the saved report snapshots trusted records and stays fixed',async()=>{
      const saved=await scalar('SELECT report FROM public.go_live_reports WHERE client_id=$1',[client])
      assert.equal(saved.version,2);assert.deepEqual(saved.scope,first.cof_scope.scope);assert.deepEqual(saved.source,first.cof_scope.source);assert.equal(saved.period_end,date());assert.equal(saved.fee_received_on,date(-29))
      assert.deepEqual(saved.deliveries.map(d=>[d.key,d.agreed,d.status]),[['item:locations','10','configured'],['item:tasks-and-checklists','Up to 2','partial']])
      assert.equal(saved.dependencies.length,5);assert.equal(saved.steps.length,first.scoped_steps.length)
      await assert.rejects(db.query("UPDATE public.go_live_reports SET report='{}' WHERE client_id=$1",[client]),/permission denied/)
      await assert.rejects(db.query('DELETE FROM public.go_live_reports WHERE client_id=$1',[client]),/permission denied/)
      await assert.rejects(db.query("UPDATE public.plan_steps SET status='not_started' WHERE client_id=$1 AND step_order=1",[client]),/finalized/)
      await input(client,'device-access',0,'Shared after the report')
      assert.equal((await scalar('SELECT report FROM public.go_live_reports WHERE client_id=$1',[client])).dependencies.find(d=>d.dependency_key==='device-access').received_on,null)
      await db.query("UPDATE public.plan_steps SET status='done',real_date_completed=$1 WHERE client_id=$2 AND scope_item_ids && ARRAY['go-live-report','handover']",[date(),client])
      await db.query('UPDATE public.clients SET is_handed_over=true,handover_date=$1 WHERE id=$2',[date(),client])
    })
    await test('inputs missing or received after the period are routed to Professional Support without extending it',async()=>{
      const late=await create(fixture());await receipt(late,-40)
      await input(late,'source-material',-5);await input(late,'device-access',-35)
      await db.query("UPDATE public.plan_steps SET status='in_progress' WHERE client_id=$1 AND 'item:tasks-and-checklists'=ANY(scope_item_ids)",[late])
      await assert.rejects(report(late),/Explain the unfinished work/)
      const a=results();a[1].status='not_configured';a[1].notes='Source material arrived after the period.'
      await report(late,a,'Checklists move to Professional Support; no extension.')
      const saved=await scalar('SELECT report FROM public.go_live_reports WHERE client_id=$1',[late])
      assert.equal(saved.period_end,date(-11))
      assert.equal(saved.dependencies.find(d=>d.dependency_key==='source-material').route,'professional_support')
      assert.equal(saved.dependencies.find(d=>d.dependency_key==='user-details').route,'professional_support')
      assert.equal(saved.dependencies.find(d=>d.dependency_key==='device-access').route,'onboarding')
    })
    await test('a direct report insert is rebuilt from trusted records rather than accepted as sent',async()=>{
      const target=await create(fixture());await receipt(target,-40)
      await db.query('INSERT INTO public.go_live_reports(client_id,report) VALUES($1,$2)',[target,JSON.stringify({summary:'End-of-period record',deliveries:results(),outstanding:'Open tasks move to support.',scope:{reference:'FORGED'},fee_received_on:'1999-01-01'})])
      const saved=await scalar('SELECT report FROM public.go_live_reports WHERE client_id=$1',[target]);assert.notEqual(saved.scope.reference,'FORGED');assert.equal(saved.fee_received_on,date(-40))
    })
    await test('members may read onboarding records, while visitors and anonymous callers cannot',async()=>{
      await as('other');assert.equal(Number(await scalar('SELECT count(*) FROM public.go_live_reports WHERE client_id=$1',[client])),1)
      await as('visitor');assert.equal(Number(await scalar('SELECT count(*) FROM public.client_delivery')),0)
      await as('anon');await assert.rejects(db.query('SELECT * FROM public.go_live_reports'),/permission denied/)
      await as('owner')
    })
    await test('sending the Go-Live Report is recorded by the owner after the report exists, with sane dates',async()=>{
      await as('owner')
      const pending=await create(fixture())
      await assert.rejects(db.query("INSERT INTO public.go_live_report_shares(client_id,sent_on,sent_to) VALUES ($1,$2,'ops@client.example')",[pending,date()]),/row-level security/)
      await db.query("INSERT INTO public.go_live_report_shares(client_id,sent_on,sent_to) VALUES ($1,$2,' ops@client.example ')",[client,date(-1)])
      assert.equal(await scalar('SELECT sent_to FROM public.go_live_report_shares WHERE client_id=$1',[client]),'ops@client.example')
      assert.equal(await scalar('SELECT recorded_by FROM public.go_live_report_shares WHERE client_id=$1',[client]),ids.owner)
      await assert.rejects(db.query('UPDATE public.go_live_report_shares SET acknowledged_on=$1 WHERE client_id=$2',[date(-3),client]),/check/i)
      await assert.rejects(db.query('UPDATE public.go_live_report_shares SET acknowledged_on=$1 WHERE client_id=$2',[date(2),client]),/future/)
      await db.query('UPDATE public.go_live_report_shares SET acknowledged_on=$1 WHERE client_id=$2',[date(),client])
      await as('other'); assert.equal((await db.query("UPDATE public.go_live_report_shares SET sent_to='x@y.z' WHERE client_id=$1 RETURNING client_id",[client])).rows.length,0)
      await as('visitor'); assert.equal(Number(await scalar('SELECT count(*) FROM public.go_live_report_shares')),0)
      await as('owner')
    })
    await test('daily reminders reach the owner once per kind; signed-in users cannot send them',async()=>{
      await as('owner')
      const waiting=await create(fixture()), running=await create(fixture()); await receipt(running,-10)
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      await db.query("UPDATE public.clients SET created_at=now()-interval '5 days' WHERE id=$1",[waiting])
      const kinds=async id=>(await db.query("SELECT context,recipient_id,link_path FROM public.notifications WHERE client_id=$1 AND type='reminder' ORDER BY context",[id])).rows
      await scalar('SELECT private.send_onboarding_reminders()')
      assert.deepEqual((await kinds(waiting)).map(r=>[r.context,r.recipient_id,r.link_path]),[['reminder:fee',ids.owner,`/clients/${waiting}`]])
      assert.deepEqual((await kinds(running)).map(r=>r.context),['reminder:inputs'])
      await scalar('SELECT private.send_onboarding_reminders()')
      assert.equal((await kinds(waiting)).length+(await kinds(running)).length,2,'a second run the same day sends nothing new')
      const end=await scalar("SELECT fee_received_on + (SELECT (scope->>'implementationDays')::int FROM public.client_scope WHERE client_id=$1) - 1 FROM public.client_delivery WHERE client_id=$1",[running])
      await scalar('SELECT private.send_onboarding_reminders($1::date - 3)',[end])
      assert.ok((await kinds(running)).some(r=>r.context==='reminder:period'),'the last week of the period is flagged')
      await scalar('SELECT private.send_onboarding_reminders($1::date + 1)',[end])
      assert.ok((await kinds(running)).some(r=>r.context==='reminder:report'),'an ended period without a report is flagged')
      await as('owner')
      await db.query("INSERT INTO public.notifications(recipient_id,actor_id,type,client_id,link_path) VALUES ($1,$2,'reminder',$3,$4)",[ids.other,ids.owner,running,`/clients/${running}`])
      await assert.rejects(db.query('SELECT private.send_onboarding_reminders()'),/permission denied/)
      await db.exec('RESET ROLE')
      assert.equal(await scalar("SELECT type FROM public.notifications WHERE actor_id=$1 AND client_id=$2",[ids.owner,running]),'mention','a person can only send mentions')
      await as('owner')
    })
    await test('an admin can delete a signed client with fee, report and tasks; single signed tasks stay protected',async()=>{
      await as('admin')
      const signedTask=await scalar("SELECT id FROM public.plan_steps WHERE client_id=$1 AND cardinality(scope_item_ids)>0 LIMIT 1",[client])
      await assert.rejects(db.query('DELETE FROM public.plan_steps WHERE id=$1',[signedTask]),/finalized|cannot be deleted/)
      assert.equal((await db.query('DELETE FROM public.clients WHERE id=$1 RETURNING id',[client])).rows.length,1)
      for (const table of ['plan_steps','client_scope','client_delivery','client_dependencies','go_live_reports']) assert.equal(Number(await scalar(`SELECT count(*) FROM public.${table} WHERE client_id=$1`,[client])),0,table)
      await as('owner')
    })
    console.log(`\n${passed} signed COF workflow checks passed against ${migrations.length} migrations.`)
  }finally{await db.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
