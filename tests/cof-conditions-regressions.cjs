const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
function loadTs(relative, cache = new Map()) {
  const file = path.resolve(root, relative)
  if (cache.has(file)) return cache.get(file).exports
  const module = { exports: {} }; cache.set(file, module)
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  function localRequire(name) {
    if (name.startsWith('@/') || name.startsWith('.')) {
      let dep = name.startsWith('@/') ? path.join(root, 'src', name.slice(2)) : path.resolve(path.dirname(file), name)
      if (!path.extname(dep)) dep += '.ts'
      return loadTs(path.relative(root, dep), cache)
    }
    return require(name)
  }
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename: file })(localRequire, module, module.exports)
  return module.exports
}
const { parseCofConditions, validateCofConditions, assertCofConditionsReady, cofConditionWarnings } = loadTs('src/lib/cof-conditions.ts')
const { validateScope } = loadTs('src/lib/cof-validation.ts')
const { validateAgreedScope } = loadTs('src/lib/cof-agreement.ts')
const { parseScopeLines } = loadTs('src/lib/cof-parser.ts')
const { buildScopePlan } = loadTs('src/lib/cof-plan.ts')

// Exact workflow text extracted from the earlier DEMO Mock Retail COF (scope pages 7-9).
const excerpt = `Start\tWorks begin on the day the onboarding fee is received
6. HOW ONBOARDING WORKS
1. The quantities above are the agreed scope. Additional items or quantities are handled through a Change
Request (CRF) or Professional Services.
2. The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer
nominations and device access when Taqtics asks for them.
3. Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period
is completed later under the Client's monthly Professional Support hours. This does not extend the Onboarding
Period.
4. Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch,
hardware or network setup, and languages not listed above.
5. At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured.
The Subscription Term starts as set out in the COF.
6. This document records scope only. It does not change the COF, MSA or Terms.
7. SIGNATURES
Name: Client signatory`
function scope() {
  return { version: 1, reference: 'TEST-COF', implementationDays: 30,
    client: { name: 'Test Retail', country: 'India', accountUrl: '', salesSpoc: '' }, contacts: { clientSpoc: 'Client lead', projectManager: 'Project lead' },
    modules: [{ id: 'tasks', label: 'Tasks & Checklists', inScope: 'yes', notes: '' }],
    volumes: [{ key: 'locations', label: 'Locations', quantity: '10', notes: '' }, { key: 'checklistTemplates', label: 'Checklist Templates', quantity: 'Up to 10', notes: '' }],
    training: { audience: 'Store managers', batches: '1', languages: 'English', notes: '' }, conditions: parseCofConditions(excerpt) }
}
let passed = 0
function test(name, fn) { fn(); console.log(`PASS ${name}`); passed++ }
test('the real signed-template clauses capture the fee anchor, all client inputs, exclusions and report', () => {
  const conditions = parseCofConditions(excerpt)
  assertCofConditionsReady(conditions)
  assert.equal(conditions.feeBeforeKickoff, true)
  assert.equal(conditions.startOnFeeReceipt, true)
  assert.deepEqual(conditions.dependencies.map(row => row.id), ['client-spoc', 'source-material', 'user-details', 'trainer-nominations', 'device-access'])
  assert.equal(conditions.lateSubmissionPolicy, 'professional_support_no_extension')
  assert.equal(conditions.exclusions.length, 6)
  assert.equal(conditions.goLiveReportRequired, true)
  assert.equal(cofConditionWarnings(conditions).length, 0)
  assert.match(conditions.clauses.goLiveReport, /Subscription Term starts as set out in the COF/)
  validateAgreedScope(scope())
})
test('PDF wrapping and typographic differences preserve meaning without changing the raw clause', () => {
  const text = excerpt.replace(/Onboarding|onboarding/g, 'Implementation').replace("Client's", 'Client’s').replace(/Go-Live/g, 'Go‑Live').replace(/on-site/g, 'on‑site').replace(/ /g, '  ')
  const conditions = parseCofConditions(text)
  assertCofConditionsReady(conditions)
  assert.match(conditions.clauses.lateSubmissions, /Client’s monthly Professional Support/)
})
test('missing or amended fee receipt language cannot enable kickoff or anchor the schedule', () => {
  for (const text of [excerpt.replace(/^Start.*\n/, ''), excerpt.replace('Works begin on the day', 'Works can begin before the day'), excerpt.replace('fee is received', 'fee is received unless waived'), `Start\tWorks begin on the day the onboarding fee is received\n${excerpt}`]) {
    const conditions = parseCofConditions(text)
    assert.equal(conditions.feeBeforeKickoff, false)
    assert.equal(conditions.startOnFeeReceipt, false)
    assert.throws(() => assertCofConditionsReady(conditions), /start condition/)
  }
})
test('changed dependencies, late policy, exclusions and report language each block creation', () => {
  for (const [from, to, error] of [
    [' and device access', '', /dependencies/],
    ['This does not extend', 'This extends', /late submission/],
    ["monthly Professional Support hours", 'additional free implementation hours', /late submission/],
    ['custom development, ', '', /exclusions/],
    ['Taqtics shares a Go-Live Report', 'Taqtics may share a Go-Live Report', /Go-Live Report/],
    ['Change\nRequest (CRF) or Professional Services', 'verbal request', /change control/],
  ]) {
    const conditions = parseCofConditions(excerpt.replace(from, to))
    assert.throws(() => assertCofConditionsReady(conditions), error)
    const data = scope(); data.conditions = conditions
    assert.throws(() => validateAgreedScope(data), error)
  }
})
test('extra clauses and amendments cannot silently override supported earlier clauses', () => {
  for (const text of [excerpt.replace('7. SIGNATURES', '7. Fee receipt is optional and the implementation period may extend.\n7. SIGNATURES'), excerpt.replace('It does not change the COF, MSA or Terms.', 'It changes the COF, MSA or Terms.'), excerpt.replace('1. The quantities', 'Subject to the following special client amendment.\n1. The quantities')]) {
    assert.throws(() => assertCofConditionsReady(parseCofConditions(text)), /change control/)
  }
})
test('reviewed JSON cannot forge condition flags or dependencies against the extracted clauses', () => {
  for (const corrupt of [c => { c.feeBeforeKickoff = false }, c => { c.dependencies.pop() }, c => { c.exclusions = [] }, c => { c.lateSubmissionPolicy = 'review_required' }, c => { c.clauses.fee = 'No fee is required' }, c => { c.goLiveReportRequired = false }]) {
    const data = parseCofConditions(excerpt); corrupt(data)
    assert.throws(() => validateCofConditions(data), /invalid/)
  }
  assert.deepEqual(validateCofConditions(parseCofConditions('')), parseCofConditions(''))
  assert.throws(() => assertCofConditionsReady(parseCofConditions('')), /Creation is blocked/)
})
test('historical snapshots stay readable while new creation requires the supported signed conditions', () => {
  const old = scope(); delete old.conditions
  assert.equal(validateScope(old).conditions, undefined)
  assert.throws(() => validateAgreedScope(old), /workflow conditions have not been captured/)
  const current = scope(); assert.deepEqual(validateScope(current).conditions, current.conditions)
})
test('the actual scope parser retains supported workflow conditions alongside quantities', () => {
  const result = parseScopeLines([
    'ANNEXURE II', 'PLATFORM CONFIGURATION & ONBOARDING SCOPE', 'COF Reference\tTEST-COF', 'Client\tTest Retail', 'Onboarding Period\t30 days', excerpt.split('\n')[0],
    '3. MODULES IN SCOPE', 'M-1\tTasks & Checklists\tYes\tDaily checks', '4. CONFIGURATION VOLUMES', 'Checklist Templates\tUp to 10\t',
    '5. TRAINING', 'Who will be trained\tStore managers', 'Number of batches\t1', 'Training language(s)\tEnglish', ...excerpt.split('\n').slice(1),
  ])
  validateAgreedScope(result.scope)
  assert.equal(result.scope.volumes[0].quantity, 'Up to 10')
  assert.equal(result.scope.conditions.lateSubmissionPolicy, 'professional_support_no_extension')
  assert(!result.warnings.some(warning => /could not be confirmed/.test(warning)))
})
test('30, 60 and 90 day plans use dependencies and end with a report without inventing extra configuration', () => {
  for (const days of [30, 60, 90]) {
    const data = scope(); data.implementationDays = days
    const plan = buildScopePlan(data)
    assert.match(plan[0].description, /Day 1 is the fee receipt date/)
    assert.match(plan[0].description, new RegExp(`period ends on Day ${days}`))
    assert(plan[0].scope_item_ids.includes('dependency:client-spoc'))
    const setup = plan.find(step => step.scope_item_ids.includes('locations'))
    assert(setup.scope_item_ids.includes('dependency:user-details'))
    assert(setup.scope_item_ids.includes('dependency:device-access'))
    const configurations = plan.filter(step => step.scope_item_ids.includes('module:tasks'))
    assert.equal(configurations.length, 1)
    assert.match(configurations[0].description, /Checklist Templates: Up to 10/)
    assert(configurations[0].scope_item_ids.includes('dependency:source-material'))
    const training = plan.find(step => step.scope_item_ids.includes('training'))
    assert(training.scope_item_ids.includes('dependency:trainer-nominations'))
    assert(training.scope_item_ids.includes('dependency:device-access'))
    assert.deepEqual(plan.at(-2).scope_item_ids, ['go-live-report'])
    assert.equal(plan.at(-2).ideated_day_range, `D${days}`)
    assert.deepEqual(plan.at(-1).scope_item_ids, ['handover'])
    assert.equal(plan.at(-1).ideated_day_range, `D${days}`)
  }
})
test('setup and module quantity references include only specified signed volumes', () => {
  const data = scope()
  data.volumes.push({ key: 'corporateUsers', label: 'Corporate User IDs', quantity: '0', notes: '' }, { key: 'locationUsers', label: 'Location User IDs', quantity: '', notes: '' })
  let plan = buildScopePlan(data)
  const setup = plan.find(step => step.step_name === 'Set up locations and users')
  assert(setup.scope_item_ids.includes('locations'))
  assert(!setup.scope_item_ids.includes('corporateUsers'))
  assert(!setup.scope_item_ids.includes('locationUsers'))
  data.volumes.find(volume => volume.key === 'locations').quantity = ''
  data.modules.push({ id: 'other', label: 'Other Module / Product', inScope: 'yes', notes: 'Agreed custom product' })
  data.volumes.push({ key: 'other', label: 'Other Item', quantity: '', notes: '' })
  plan = buildScopePlan(data)
  assert(!plan.some(step => step.step_name === 'Set up locations and users'))
  const other = plan.find(step => step.scope_item_ids.includes('module:other'))
  assert(other)
  assert(!other.scope_item_ids.includes('other'))
  assert(!other.description.includes('Other Item: to confirm'))
})
test('optional placeholder quantities never create setup, extra configuration or quantity references', () => {
  for (const quantity of ['TBD', 'TBC', 'Unknown', 'To confirm', 'Pending client approval', 'Not specified', 'Not stated']) {
    const data = scope()
    data.volumes.find(volume => volume.key === 'locations').quantity = quantity
    data.volumes.push({ key: 'biDashboards', label: 'BI Dashboards', quantity, notes: '' }, { key: 'custom-1', label: 'Extra settings', quantity, notes: '' })
    const plan = buildScopePlan(data)
    assert(!plan.some(step => step.step_name === 'Set up locations and users'))
    assert(!plan.some(step => step.scope_item_ids.includes('biDashboards') || step.scope_item_ids.includes('custom-1')))
    assert(plan.some(step => step.scope_item_ids.includes('checklistTemplates')))
  }
})
test('training exclusions produce no training task and unsupported rules are never described as agreed', () => {
  const data = scope(); data.training = { audience: '', batches: '0', languages: '', notes: '' }
  assert(!buildScopePlan(data).some(step => step.scope_item_ids.includes('training')))
  data.conditions = parseCofConditions('')
  const plan = buildScopePlan(data)
  assert(!plan.some(step => step.scope_item_ids.includes('go-live-report')))
  assert(!plan.some(step => step.scope_item_ids.some(id => id.startsWith('dependency:'))))
  assert(!plan[0].description.includes('Day 1 is the fee receipt date'))
  assert(plan.some(step => step.step_name === 'Confirm pending scope details'))
})
console.log(`\n${passed} COF condition checks passed.`)
