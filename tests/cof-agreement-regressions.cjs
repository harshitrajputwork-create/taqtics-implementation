const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
function loadTs(relative, cache = new Map()) {
  const file = path.resolve(root, relative)
  if (cache.has(file)) return cache.get(file).exports
  const module = { exports:{} }; cache.set(file,module)
  const js = ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
  function localRequire(name) {
    if (name.startsWith('@/') || name.startsWith('.')) {
      let dep = name.startsWith('@/') ? path.join(root,'src',name.slice(2)) : path.resolve(path.dirname(file),name)
      if (!path.extname(dep)) dep += '.ts'
      return loadTs(path.relative(root,dep),cache)
    }
    return require(name)
  }
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`,{filename:file})(localRequire,module,module.exports)
  return module.exports
}
const { validateAgreedScope, validateSignedCofAgreement } = loadTs('src/lib/cof-agreement.ts')
const { buildScopePlan, scopeWarnings } = loadTs('src/lib/cof-plan.ts')
const { parseCofConditions } = loadTs('src/lib/cof-conditions.ts')
const { workflowFixture } = require('./cof-regressions.cjs')
let passed=0
function test(name,fn) { fn(); passed++; console.log(`PASS ${name}`) }
const now = new Date('2026-10-10T12:00:00.000Z')
function form() {
  const result = new FormData()
  for (const [key,value] of Object.entries({cof_origin:'upload',cof_signed_confirmed:'true',confirmedBy:'forged-user',confirmedAt:'2000-01-01'})) result.set(key,value)
  return result
}
function scope() { return { version:2,reference:'COF-001',client:{name:'Client',country:'India',accountUrl:'',salesSpoc:''},implementationDays:30,contacts:{clientSpoc:'Client lead',projectManager:'Project lead'},items:[{id:'locations',group:'general',label:'Locations',included:true,quantity:'12'},{id:'tasks-and-checklists',group:'modules',label:'Tasks & Checklists',included:true,quantity:'Up to 2'},{id:'operational-audit',group:'modules',label:'Operational Audit',included:false,quantity:''}],conditions:parseCofConditions(workflowFixture.map(row => row.join('\t')).join('\n')) } }
test('signed agreement derives reviewer and confirmation time from the server',()=>{
  assert.deepEqual(validateSignedCofAgreement(form(),'actual-user',now),{status:'signed',confirmedBy:'actual-user',confirmedAt:now.toISOString(),method:'internal_review'})
})
test('Proposal draft and missing confirmation cannot pass signed review',()=>{
  const draft=form(); draft.set('cof_origin','proposal'); assert.throws(()=>validateSignedCofAgreement(draft,'user',now),/Upload the signed COF/)
  const unsigned=form(); unsigned.delete('cof_signed_confirmed'); assert.throws(()=>validateSignedCofAgreement(unsigned,'user',now),/Confirm/)
})
test('the upload is the signed record: browser-sent signer, date and link are not stored',()=>{
  const data=form(); data.set('cof_signer_name','Typed name'); data.set('cof_signed_on','2026-10-01'); data.set('cof_signed_document_url','https://example.com/x.pdf')
  const agreement=validateSignedCofAgreement(data,'user',now)
  for (const key of ['signerName','signedOn','documentUrl']) assert.equal(agreement[key],undefined,key)
})
test('agreed scope requires a reference, the onboarding period and at least one in-scope row',()=>{
  assert.doesNotThrow(()=>validateAgreedScope(scope()))
  for (const [corrupt, message] of [[s=>{s.reference=''},/reference/],[s=>{s.implementationDays=null},/onboarding period/],[s=>{s.items.forEach(item=>{item.included=false})},/In scope/]]) {const data=scope();corrupt(data);assert.throws(()=>validateAgreedScope(data),message)}
})
test('rows shown with a dash need no quantity, and quantities are kept exactly as written',()=>{
  for (const quantity of ['', '2', 'Up to 2', 'Unlimited', 'Up to 2 per region']) {const data=scope();data.items[1].quantity=quantity;validateAgreedScope(data);assert.equal(data.items[1].quantity,quantity)}
})
test('the plan always has one training task and no warnings for a complete scope',()=>{
  const plan=buildScopePlan(scope())
  assert.equal(plan.filter(step=>step.scope_item_ids.includes('training')).length,1)
  assert.deepEqual(scopeWarnings(scope()),[])
})
test('rows with no setup get no task of their own; kickoff covers them',()=>{
  const data=scope(); data.items.push({id:'noticeboard',group:'modules',label:'Noticeboard',included:true,quantity:''},{id:'soc2-compliant-environment',group:'platform_addons',label:'SOC2 Compliant Environment',included:true,quantity:'1'},{id:'add-on-data-storage-100-gb-mo',group:'platform_addons',label:'Add-on Data Storage (100 GB /mo)',included:true,quantity:''})
  const plan=buildScopePlan(data), { planScopeProblem } = loadTs('src/lib/cof-plan.ts')
  assert.deepEqual(plan[0].scope_item_ids,['kickoff','item:noticeboard','item:soc2-compliant-environment','item:add-on-data-storage-100-gb-mo'])
  assert.match(plan[0].description,/Included with no setup: Noticeboard, SOC2 Compliant Environment \(1\), Add-on Data Storage \(100 GB \/mo\)\./)
  assert.ok(!plan.some(step=>/Noticeboard|SOC2|Data Storage/.test(step.step_name)))
  assert.ok(plan.some(step=>step.step_name==='Configure Tasks & Checklists (Up to 2)'))
  assert.equal(planScopeProblem(plan,data),null)
  const { needsNoSetup } = loadTs('src/lib/cof-plan.ts')
  assert.ok(needsNoSetup({ label:'Enterprise Security & Data Protection' }))
})
test('trial days stop at the end date once a trial is completed, converted or lost',()=>{
  const { trialDays } = loadTs('src/lib/trials.ts')
  const today = new Date('2026-10-28T12:00:00')
  assert.equal(trialDays({ status:'Active', trial_start_date:'2026-10-05', trial_end_date:'2026-10-12' }, today), 23)
  assert.equal(trialDays({ status:'Completed', trial_start_date:'2026-10-05', trial_end_date:'2026-10-12' }, today), 7)
  assert.equal(trialDays({ status:'Lost', trial_start_date:'2026-10-05', trial_end_date:null }, today), null)
  assert.equal(trialDays({ status:'Active', trial_start_date:null, trial_end_date:null }, today), null)
})
test('trials run 5 days unless set, and their stage comes from the start date and period',()=>{
  const { trialNextStep, trialLength, trialStage, trialDaysLeft, ticketForMrr, isRunning, isPlanning } = loadTs('src/lib/trials.ts')
  const today = new Date('2026-10-28T12:00:00')
  const trial = (start, period, extra = {}) => ({ status:'Active', trial_start_date:start, trial_end_date:null, trial_period_days:period, ...extra })
  assert.equal(trialLength({ trial_period_days:null }), 5)
  assert.equal(trialLength({ trial_period_days:14 }), 14)
  assert.equal(trialStage(trial(null, 5), today), 'not_scheduled')
  assert.equal(trialStage(trial('2026-11-02', 5), today), 'planned', 'a future start date is still planning')
  assert.equal(isPlanning(trial('2026-11-02', 5), today), true); assert.equal(isRunning(trial('2026-11-02', 5), today), false)
  assert.equal(trialStage(trial('2026-10-28', 5), today), 'running', 'Day 1 is today')
  assert.equal(trialDaysLeft(trial('2026-10-24', 5), today), 1)
  assert.equal(trialStage(trial('2026-10-24', 5), today), 'ending_soon', '2 days or fewer left')
  assert.equal(trialStage(trial('2026-10-20', 5), today), 'overdue')
  assert.equal(trialStage(trial('2026-10-20', 5, { status:'Completed', trial_end_date:'2026-10-25' }), today), 'completed')
  assert.equal(trialNextStep(trial(null, 5), today).action, 'start')
  assert.equal(trialNextStep(trial('2026-10-27', 10), today).action, undefined)
  assert.equal(trialNextStep(trial('2026-10-20', 5), today).action, 'complete')
  assert.equal(trialNextStep(trial('2026-10-05', 5, { status:'Completed', trial_end_date:'2026-10-12' }), today).action, 'convert')
  // The ticket size follows the monthly value.
  assert.deepEqual([210, 300, 540, 750, 1100, 1500, 1850, 0, null].map(ticketForMrr), ['Small','Medium','Medium','Large','Large','Large','Enterprise',null,null])
})
test('analytics: conversion counts closed trials, lateness follows the period, themes and pivots group correctly',()=>{
  const a = loadTs('src/lib/analytics.ts')
  const today = new Date('2026-11-13T12:00:00')
  const t = (id, status, extra = {}) => ({ id, name: id, status, sales_spoc: 'Riti', company_size: 'Medium', mrr_usd: 500, country: 'India, UAE', industry: 'QSR', modules: ['Checklists & Forms'], use_cases: [], milestones: [], created_at: '2026-11-01T00:00:00Z', trial_start_date: null, trial_end_date: null, trial_period_days: 5, owner: { full_name: 'Lakshmi Sharma', email: 'l@x' }, ...extra })
  const trials = [
    t('won', 'Converted', { trial_start_date: '2026-10-01', trial_end_date: '2026-10-09', company_size: 'Large', mrr_usd: 900 }),
    t('lost', 'Lost', { trial_start_date: '2026-10-01', trial_end_date: '2026-10-05' }),
    t('stalled', 'Stalled', { trial_start_date: '2026-11-01' }),
    t('running', 'Active', { trial_start_date: '2026-11-11', milestones: [{ milestone: 'configured', done_on: '2026-11-11' }], use_cases: [{ module: 'Operational Audit', status: 'in_use' }] }),
    t('new', 'Active'),
  ]
  const k = a.trialKpis(trials, today)
  assert.equal(k.closed, 3); assert.equal(k.won, 1); assert.equal(Math.round(k.conversion * 100), 33)
  assert.equal(k.wonMrr, 900); assert.equal(k.lostMrr, 1000); assert.equal(k.pipeline, 1000)
  assert.equal(a.trialDaysLate(trials[0], today), 3, 'an 8-day run of a 5-day trial is 3 days late')
  assert.equal(a.trialDaysLate(trials[1], today), 0)
  assert.equal(a.trialDaysLate(trials[2], today), 7, 'a stalled trial keeps counting')
  assert.equal(a.trialDaysLate(trials[4], today), null)
  assert.deepEqual(a.trialFunnel(trials, today).slice(0, 3).map(s => s.count), [5, 4, 1])
  assert.deepEqual(a.trialProducts(trials[3]), ['Checklists & Forms', 'Operational Audit'])
  const byCountry = a.conversionBy(trials, x => x.country.split(',').map(c => c.trim()))
  assert.deepEqual(byCountry.map(r => [r.key, r.total, r.won, r.closed]), [['India', 5, 1, 3], ['UAE', 5, 1, 3]])
  assert.equal(a.filterTrials(trials, { ...a.EMPTY_FILTERS, products: ['Operational Audit'] }, today).length, 1)
  assert.equal(a.filterTrials(trials, { ...a.EMPTY_FILTERS, outcome: 'lost_stalled' }, today).length, 2)
  assert.equal(a.blockerTheme('Client IT is blocking SSO'), 'IT, SSO or integration')
  assert.equal(a.blockerTheme('Waiting on the store list from the client'), 'Client data or inputs pending')
  assert.equal(a.blockerTheme('Kickoff on hold until the client approves the quote'), 'Commercial / budget')
  assert.equal(a.blockerTheme('drgergsfgs'), 'Other')
  const p = a.pivot(trials, x => [x.sales_spoc], x => [x.company_size], 'mrr')
  assert.deepEqual(p.cols, ['Medium', 'Large'])
  assert.equal(p.value(p.cell('Riti', 'Medium')), 2000)
})
test('Closed - Won and Closed - Lost end a trial, count as won and lost, and only a won one is still to convert',()=>{
  const { trialDays, trialNextStep, trialStage, isRunning, STAGE_LABEL } = loadTs('src/lib/trials.ts')
  const a = loadTs('src/lib/analytics.ts')
  const today = new Date('2026-11-13T12:00:00')
  const t = (status, mrr_usd) => ({ id: status, name: status, status, mrr_usd, company_size: 'Medium', country: 'India', modules: [], milestones: [], created_at: '2026-11-01T00:00:00Z', trial_start_date: '2026-10-01', trial_end_date: '2026-10-06', trial_period_days: 5 })
  const won = t('Closed - Won', 900), lost = t('Closed - Lost', 400), deciding = t('Completed', 100)
  for (const trial of [won, lost]) {
    assert.equal(STAGE_LABEL[trialStage(trial, today)], trial.status)
    assert.equal(isRunning(trial, today), false)
    assert.equal(trialDays(trial, today), 5, 'the day count stops at the end date')
  }
  assert.equal(trialNextStep(won, today).action, 'convert')
  assert.equal(trialNextStep(lost, today).action, undefined)
  const trials = [won, lost, deciding], k = a.trialKpis(trials, today)
  assert.deepEqual([k.won, k.closed, k.lost, k.wonMrr, k.lostMrr, k.pipeline], [1, 2, 1, 900, 400, 100])
  assert.deepEqual(a.conversionBy(trials, x => [x.country]).map(r => [r.won, r.closed]), [[1, 2]])
  assert.deepEqual(a.mrrBySize(trials)[1], { size: 'Medium', won: 900, open: 100, lost: 400 })
  assert.equal(a.startedPerMonth(trials)[0].converted, 1)
  assert.equal(a.trialFunnel(trials, today).at(-1).count, 1)
})
test('a catch-up meeting sits between Use and the closure call, due halfway through the trial',()=>{
  const { TRIAL_MILESTONES, trialNextStep } = loadTs('src/lib/trials.ts')
  const a = loadTs('src/lib/analytics.ts')
  assert.deepEqual(TRIAL_MILESTONES.map(m => m.key), ['configured','trained','used','catch_up','closure_call','ended'])
  assert.equal(TRIAL_MILESTONES.at(-1).label, 'Trial ended and IDs deactivated')
  const t = (days, ...done) => ({ status: 'Active', trial_start_date: '2026-11-01', trial_end_date: null, trial_period_days: days, modules: [], milestones: done.map(milestone => ({ milestone, done_on: '2026-11-01' })) })
  const today = new Date('2026-11-05T12:00:00')
  assert.match(trialNextStep(t(30,'configured','trained','used'), today).text, /catch-up meeting/i)
  assert.doesNotMatch(trialNextStep(t(30,'configured','trained','used','catch_up'), today).text, /catch-up meeting/i)
  assert.equal(a.milestoneDue(t(30), 'catch_up'), '2026-11-16')
  assert.equal(a.milestoneDue(t(5), 'catch_up'), '2026-11-04', 'after Use on Day 2, before or on the closure call')
  assert.equal(a.trialFunnel([t(30,'catch_up')], today).find(s => /catch-up/i.test(s.label)).count, 1)
})
test('several countries are kept in one country value and each is matched for time zones',()=>{
  const { countryList, joinCountries, countryZones } = loadTs('src/lib/countries.ts')
  assert.deepEqual(countryList('India, United Arab Emirates'), ['India','United Arab Emirates'])
  assert.equal(joinCountries(['India',' India ','Bahrain']), 'India, Bahrain')
  assert.equal(joinCountries([]), null)
  assert.deepEqual(countryZones('India, United Arab Emirates'), ['Asia/Kolkata','Asia/Dubai'])
})
test('plans may add tasks and drop optional ones, but keep every required task and its scope links',()=>{
  const { planScopeProblem, isRemovableStep } = loadTs('src/lib/cof-plan.ts')
  const data=scope(), plan=buildScopePlan(data)
  assert.equal(planScopeProblem(plan,data),null)
  const optional=plan.filter(step=>isRemovableStep(step,data)).map(step=>step.scope_item_ids.join())
  assert.deepEqual(optional,['validation','rollout'])
  const edited=[...plan.filter(step=>isRemovableStep(step,data)===false),{step_name:'Extra internal review',description:'',ideated_day_range:'D3–D9',step_order:99,scope_item_ids:[]}]
  assert.equal(planScopeProblem(edited,data),null)
  for (const ref of ['kickoff','training','handover','item:tasks-and-checklists']) assert.match(planScopeProblem(plan.filter(step=>!step.scope_item_ids.includes(ref)),data),/Keep a task/,ref)
  assert.match(planScopeProblem([...plan,plan[0]],data),/cannot be changed/)
  assert.match(planScopeProblem(plan.map((step,i)=>i===0?{...step,scope_item_ids:['item:operational-audit']}:step),data),/cannot be changed/)
})
test('column filters keep rows showing any picked value and order options by date, text or a fixed list',()=>{
  const { filterOptions, matchesColumns, anySelected } = loadTs('src/lib/column-filters.ts')
  const rows=[{country:'India, Bahrain',start:'Nov 2026'},{country:'Kenya',start:'Not set'},{country:'India',start:'Sep 2026'}]
  const filters={ country:{label:'Country',values:r=>r.country.split(', ')}, start:{label:'Start',values:r=>[r.start]}, size:{label:'Size',values:()=>['Large'],order:['Small','Large']} }
  assert.deepEqual(filterOptions(rows,filters.country),['Bahrain','India','Kenya'])
  assert.deepEqual(filterOptions(rows,filters.start),['Sep 2026','Nov 2026','Not set'])
  assert.deepEqual(filterOptions(rows,filters.size),['Large'])
  assert.deepEqual(rows.filter(r=>matchesColumns(r,filters,{country:['Bahrain','Kenya']})).length,2)
  assert.equal(rows.filter(r=>matchesColumns(r,filters,{country:['India'],start:['Sep 2026']})).length,1)
  assert.equal(rows.filter(r=>matchesColumns(r,filters,{country:[]})).length,3)
  assert.equal(anySelected({country:[]}),false)
  assert.equal(anySelected({country:['India']}),true)
})
test('missing or changed onboarding clauses block signoff',()=>{
  const data=scope();data.conditions=parseCofConditions('');assert.throws(()=>validateAgreedScope(data),/Creation is blocked/)
})
console.log(`\n${passed} signed COF agreement checks passed.`)
