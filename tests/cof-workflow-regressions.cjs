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
const excerpt=`Start\t${clauses.fee}\n6 HOW ONBOARDING WORKS\n1. ${clauses.changeControl}\n2. ${clauses.dependencies}\n3. ${clauses.lateSubmissions}\n4. ${clauses.exclusions}\n5. ${clauses.goLiveReport}\n6. This document records scope only. It does not change the COF, MSA or Terms.\n7 SIGNATURES`
let fileNumber=0
function fixture() {
  const scope={version:1,reference:`COF-WORKFLOW-${++fileNumber}`,client:{name:'Workflow client',country:'India',accountUrl:'',salesSpoc:''},implementationDays:30,contacts:{clientSpoc:'Lead',projectManager:'PM'},modules:[{id:'tasks',label:'Tasks & Checklists',inScope:'yes',notes:''},{id:'audits',label:'Operational Audit',inScope:'no',notes:''}],volumes:[{key:'locations',label:'Locations',quantity:'10',notes:''},{key:'checklistTemplates',label:'Checklist Templates',quantity:'Up to 2',notes:''}],training:{audience:'Managers',batches:'1',languages:'English',notes:''},conditions:structuredClone(conditions)}
  const refs=[['contacts','dependency:client-spoc'],['locations','dependency:user-details','dependency:device-access'],['module:tasks','checklistTemplates','dependency:source-material','dependency:device-access'],['scope-review'],['training','dependency:trainer-nominations','dependency:device-access'],['rollout'],['go-live-report'],['handover']]
  return {name:scope.client.name,owner_id:ids.owner,kickoff_date:date(4),cof_scope:{scope,source:{kind:'upload',fileName:'signed.pdf',mimeType:'application/pdf',sha256:fileNumber.toString(16).padStart(64,'0'),annexure:'Annexure II',excerpt,agreement:{status:'signed',signedOn:date(-90),signerName:'Client signer',documentUrl:'https://example.com/signed.pdf',confirmedBy:ids.owner,confirmedAt:new Date().toISOString(),method:'internal_review'}},warnings:[]},scoped_steps:refs.map((scope_item_ids,index)=>({step_name:scope_item_ids[0],description:'Signed scope task',ideated_day_range:`D${Math.min(index+1,30)}`,step_order:index+1,scope_item_ids}))}
}
const assessments=()=>[{key:'module:tasks',delivered:'configured',notes:''},{key:'volume:locations',delivered:'10',notes:''},{key:'volume:checklistTemplates',delivered:'2',notes:''},{key:'training',delivered:'1',notes:''}]
let passed=0
async function main(){
  const db=new PGlite()
  const scalar=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0]
  const test=async(name,fn)=>{await fn();passed++;console.log(`PASS ${name}`)}
  const as=async who=>{await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[ids[who]||'']);await db.exec(who==='anon'?'SET ROLE anon':'SET ROLE authenticated')}
  const create=async fields=>scalar('SELECT public.create_implementation_with_cof_workflow($1::jsonb,NULL,$2::jsonb)',[JSON.stringify(fields),'[]'])
  const receipt=async(id,offset=-10)=>db.query('SELECT public.record_implementation_fee($1,$2,$3)',[id,date(offset),'Receipt FIN-001'])
  const input=async(id,key,requested=-10,due=-8,received=-9)=>db.query('SELECT public.save_client_dependency($1,$2,$3,$4,$5,$6,$7)',[id,key,date(requested),date(due),received===null?null:date(received),'Internal input folder','Reviewed internally'])
  const report=async(id,values=assessments(),outstanding='')=>scalar('SELECT public.publish_go_live_report($1,$2,$3::jsonb,$4)',[id,'Configured the signed scope.',JSON.stringify(values),outstanding])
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
    await test('workflow creation seeds signed dependencies and waits for fee instead of guessed kickoff',async()=>{
      assert.equal(await scalar('SELECT kickoff_date FROM public.clients WHERE id=$1',[client]),null)
      assert.deepEqual(await scalar('SELECT conditions FROM public.client_delivery WHERE client_id=$1',[client]),conditions)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_dependencies WHERE client_id=$1',[client])),5)
    })
    await test('unsupported or missing clauses and omitted mandatory tasks fail creation atomically',async()=>{
      const before=await scalar('SELECT count(*) FROM public.clients')
      for(const mutate of [f=>delete f.cof_scope.scope.conditions,f=>f.cof_scope.scope.conditions.lateSubmissionPolicy='review_required',f=>f.cof_scope.scope.conditions.clauses.fee='Invented payment terms',f=>f.cof_scope.scope.conditions.dependencies.pop(),f=>f.cof_scope.scope.conditions.exclusions.pop(),f=>f.cof_scope.source.excerpt=f.cof_scope.source.excerpt.replace('7 SIGNATURES','7. Payment may be waived.\n8 SIGNATURES'),f=>f.scoped_steps.pop(),f=>f.scoped_steps[2].scope_item_ids=['module:audits'],f=>f.scoped_steps[2].scope_item_ids=['module:tasks'],f=>f.scoped_steps[1].scope_item_ids=['scope-review'],f=>f.cof_scope.scope.volumes.push({key:'biDashboards',label:'BI Dashboards',quantity:'2',notes:''})]){const f=fixture();mutate(f);await assert.rejects(create(f))}
      assert.equal(await scalar('SELECT count(*) FROM public.clients'),before)
    })
    await test('real generated plans pass the database for 30, 60 and 90 day signed scopes',async()=>{
      for(const days of [30,60,90]){
        const f=fixture();f.cof_scope.scope.implementationDays=days;f.cof_scope.scope.volumes.push({key:'biDashboards',label:'BI Dashboards',quantity:'2',notes:''});f.scoped_steps=buildScopePlan(f.cof_scope.scope)
        const target=await create(f);assert.equal(Number(await scalar('SELECT count(*) FROM public.plan_steps WHERE client_id=$1',[target])),f.scoped_steps.length)
      }
    })
    await test('direct task progress, handover and kickoff cannot bypass fee receipt',async()=>{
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
    await test('another member, visitor and anonymous callers cannot alter the receipt',async()=>{
      for(const actor of ['other','visitor','anon']){await as(actor);await assert.rejects(receipt(client),/owner|permission denied/)}
      await as('owner')
    })
    await receipt(client,-29)
    await test('receipt anchors immutable kickoff and records the real internal reviewer',async()=>{
      assert.equal(await scalar('SELECT kickoff_date::text FROM public.clients WHERE id=$1',[client]),date(-29))
      assert.equal(await scalar('SELECT fee_recorded_by FROM public.client_delivery WHERE client_id=$1',[client]),ids.owner)
      await assert.rejects(receipt(client,-9),/cannot be changed/)
      await assert.rejects(db.query('UPDATE public.client_delivery SET fee_recorded_by=$1 WHERE client_id=$2',[ids.other,client]),/permission denied/)
      await assert.rejects(db.query('UPDATE public.clients SET kickoff_date=$1 WHERE id=$2',[date(-9),client]),/fixed/)
      await assert.rejects(db.query("UPDATE public.clients SET modules=ARRAY['Operational Audit'] WHERE id=$1",[client]),/immutable signed COF/)
    })
    await test('dependency receipt, evidence and fixed-period deadlines are enforced',async()=>{
      await assert.rejects(db.query("UPDATE public.plan_steps SET status='in_progress' WHERE client_id=$1 AND step_order=1",[client]),/Receive/)
      await assert.rejects(input(client,'client-spoc',-10,25,-9),/agreed implementation period/)
      await assert.rejects(input(client,'client-spoc',-10,-8,1),/valid past dates/)
      await assert.rejects(input(client,'not-in-scope'),/not in the signed COF/)
      await assert.rejects(db.query('SELECT public.save_client_dependency($1,$2,$3,$4,$5,$6,$7)',[client,'client-spoc',date(-10),date(-8),date(-9),'','']),/reference/)
      await input(client,'client-spoc')
      await assert.rejects(input(client,'client-spoc',-10,-8,-8),/immutable/)
      await db.query("UPDATE public.plan_steps SET status='in_progress' WHERE client_id=$1 AND step_order=1",[client])
    })
    await test('task edits cannot extend period, remove dependencies, delete scope, or add exclusions',async()=>{
      await assert.rejects(db.query("UPDATE public.plan_steps SET ideated_day_range='D31' WHERE client_id=$1",[client]),/signed COF implementation period/)
      await assert.rejects(db.query("UPDATE public.plan_steps SET scope_item_ids=ARRAY['kickoff'] WHERE client_id=$1 AND step_order=1",[client]),/cannot be removed/)
      await assert.rejects(db.query('DELETE FROM public.plan_steps WHERE client_id=$1',[client]),/cannot be deleted/)
      await assert.rejects(db.query("INSERT INTO public.plan_steps(client_id,step_name,ideated_day_range,step_order,scope_item_ids) VALUES($1,'Excluded audit','D3',20,ARRAY['module:audits'])",[client]),/not included in the signed COF/)
      const legacy=await scalar('SELECT public.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify({name:'Legacy destination',owner_id:ids.owner,modules:[]}), '[]'])
      await assert.rejects(db.query('UPDATE public.plan_steps SET client_id=$1 WHERE client_id=$2',[legacy,client]),/cannot be moved/)
    })
    await test('Go-Live Report is required for close, handover and all completion aliases',async()=>{
      const early=await create(fixture());await receipt(early);await assert.rejects(report(early),/at the end/)
      await assert.rejects(report(client),/Explain unfinished/)
      await assert.rejects(db.query("UPDATE public.plan_steps SET status='done',real_date_completed=$1 WHERE client_id=$2 AND step_order=8",[date(),client]),/Go-Live Report/)
      for(const sql of ["status='handed_over'","status_override='handed_over'","is_handed_over=true",`handover_date='${date()}'`])await assert.rejects(db.query(`UPDATE public.clients SET ${sql} WHERE id=$1`,[client]),/Go-Live Report/)
    })
    for(const {id} of dependencies.slice(1))await input(client,id)
    await db.query("UPDATE public.plan_steps SET status='done',real_date_completed=$1 WHERE client_id=$2 AND step_order<=6",[date(),client])
    await test('report requires exact signed items, limits and explanations of shortfalls',async()=>{
      for(const change of [a=>a.pop(),a=>a.push(a[0]),a=>a[0].key='module:audits',a=>a[2].delivered='3',a=>a[2].delivered='-1',a=>a[2].delivered='1',a=>a[0].delivered='not configured']){const a=assessments();change(a);await assert.rejects(report(client,a))}
      const a=assessments();a[2].delivered='1';a[2].notes='Client approved one template; remaining template not requested.'
      await report(client,a)
    })
    await test('report snapshots real source, cutoff and state and remains immutable',async()=>{
      const saved=await scalar('SELECT report FROM public.go_live_reports WHERE client_id=$1',[client]);assert.deepEqual(saved.scope,first.cof_scope.scope);assert.deepEqual(saved.source,first.cof_scope.source);assert.equal(saved.period_end,date());assert.equal(saved.fee_received_on,date(-29));assert.equal(saved.delivery_status,'internal_ready');assert.equal(saved.dependencies.length,5);assert.equal(saved.steps.length,8)
      await assert.rejects(db.query("UPDATE public.go_live_reports SET report='{}' WHERE client_id=$1",[client]),/permission denied/)
      await assert.rejects(db.query('DELETE FROM public.go_live_reports WHERE client_id=$1',[client]),/permission denied/)
      await assert.rejects(db.query("UPDATE public.plan_steps SET status='not_started' WHERE client_id=$1 AND step_order=1",[client]),/finalized/)
      await assert.rejects(db.query("UPDATE public.client_dependencies SET received_on=$1 WHERE client_id=$2",[date(),client]),/immutable/)
      await db.query("UPDATE public.plan_steps SET status='done',real_date_completed=$1 WHERE client_id=$2 AND step_order>=7",[date(),client])
      await db.query('UPDATE public.clients SET is_handed_over=true,handover_date=$1 WHERE id=$2',[date(),client])
    })
    const late=await create(fixture());await receipt(late,-40)
    await input(late,'source-material',-40,-30,-5)
    await input(late,'device-access',-40,-30,-35)
    await test('post-period client material stays in Professional Support without extending kickoff',async()=>{
      await assert.rejects(db.query("UPDATE public.plan_steps SET status='in_progress' WHERE client_id=$1 AND step_order=3",[late]),/Professional Support/)
      await assert.rejects(report(late),/Explain unfinished work/)
      const a=assessments();a[0].delivered='not configured';a[0].notes='Source material arrived after cutoff.';a[2].delivered='0';a[2].notes='Routed to Professional Support.'
      await report(late,a,'Late materials and unreceived inputs remain for Professional Support; no extension.')
      const saved=await scalar('SELECT report FROM public.go_live_reports WHERE client_id=$1',[late]);assert.equal(saved.period_end,date(-11));assert.equal(saved.dependencies.find(d=>d.dependency_key==='source-material').route,'professional_support');assert.equal(saved.dependencies.find(d=>d.dependency_key==='user-details').route,'professional_support');assert.equal(saved.steps.find(s=>s.step_name==='module:tasks').status,'not_started')
      await db.query('UPDATE public.clients SET is_handed_over=true WHERE id=$1',[late])
      await input(late,'user-details',-2,2,0)
      assert.equal(await scalar("SELECT received_on::text FROM public.client_dependencies WHERE client_id=$1 AND dependency_key='user-details'",[late]),date())
      const frozen=await scalar('SELECT report FROM public.go_live_reports WHERE client_id=$1',[late]);assert.equal(frozen.dependencies.find(d=>d.dependency_key==='user-details').received_on,null)
      await assert.rejects(db.query("UPDATE public.plan_steps SET status='in_progress' WHERE client_id=$1 AND step_order=2",[late]),/finalized/)
    })
    await test('report insert rebuilds trusted fields rather than accepting a forged snapshot',async()=>{
      const target=await create(fixture());await receipt(target,-40)
      await db.query('INSERT INTO public.go_live_reports(client_id,report) VALUES($1,$2)',[target,JSON.stringify({summary:'End-of-period record',deliveries:assessments(),outstanding:'Outstanding inputs are listed for support.',scope:{reference:'FORGED'},fee_received_on:'1999-01-01',delivery_status:'sent_to_client'})])
      const saved=await scalar('SELECT report FROM public.go_live_reports WHERE client_id=$1',[target]);assert.notEqual(saved.scope.reference,'FORGED');assert.equal(saved.fee_received_on,date(-40));assert.equal(saved.delivery_status,'internal_ready')
    })
    await test('members may read delivery records, while visitors and anonymous callers cannot',async()=>{
      await as('other');assert.equal(Number(await scalar('SELECT count(*) FROM public.go_live_reports WHERE client_id=$1',[client])),1)
      await as('visitor');assert.equal(Number(await scalar('SELECT count(*) FROM public.client_delivery')),0)
      await as('anon');await assert.rejects(db.query('SELECT * FROM public.go_live_reports'),/permission denied/)
      await as('owner')
    })
    await test('historical scope requires clause review and no-COF legacy plans remain supported',async()=>{
      const old=fixture();delete old.cof_scope.scope.conditions;old.kickoff_date=date(-29);old.scoped_steps=old.scoped_steps.filter(s=>!s.scope_item_ids.includes('go-live-report')).map((s,index)=>({...s,step_order:index+1,scope_item_ids:s.scope_item_ids.filter(r=>!r.startsWith('dependency:'))}))
      const target=await scalar('SELECT public.create_implementation_from_signed_cof($1::jsonb,NULL,$2::jsonb)',[JSON.stringify(old),'[]'])
      await assert.rejects(db.query("UPDATE public.plan_steps SET status='in_progress' WHERE client_id=$1",[target]),/Review the signed COF/)
      await assert.rejects(db.query("INSERT INTO public.plan_steps(client_id,step_name,ideated_day_range,step_order,scope_item_ids,status) VALUES($1,'Skipped review','D3',30,ARRAY['contacts'],'done')",[target]),/Review the signed COF/)
      await db.query('SELECT public.activate_cof_workflow($1,$2)',[target,JSON.stringify(conditions)])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_dependencies WHERE client_id=$1',[target])),5)
      assert.equal(await scalar('SELECT kickoff_date::text FROM public.clients WHERE id=$1',[target]),date(-29))
      assert.equal(Number(await scalar("SELECT count(*) FROM public.plan_steps WHERE client_id=$1 AND 'go-live-report'=ANY(scope_item_ids)",[target])),1)
      await assert.rejects(receipt(target,-28),/reconcile/)
      await receipt(target,-29)
      for(const {id} of dependencies)await input(target,id)
      await db.query("UPDATE public.plan_steps SET status='done',real_date_completed=$1 WHERE client_id=$2 AND NOT scope_item_ids && ARRAY['go-live-report','handover']",[date(),target])
      await report(target)
      await db.query('UPDATE public.clients SET is_handed_over=true WHERE id=$1',[target])
      await assert.rejects(db.query('SELECT public.activate_cof_workflow($1,$2)',[target,JSON.stringify(conditions)]),/duplicate key/)
      const legacy=await scalar('SELECT public.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify({name:'Legacy',owner_id:ids.owner,modules:[]}), '[]'])
      await db.query("UPDATE public.plan_steps SET status='done' WHERE client_id=$1",[legacy])
    })
    console.log(`\n${passed} signed COF workflow checks passed against ${migrations.length} migrations.`)
  }finally{await db.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
