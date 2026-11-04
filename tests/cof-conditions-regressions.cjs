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

// Section 4 of the current scope sheet, wrapped as the PDF export wraps it.
const excerpt = `Start\tWorks begin on the day the onboarding fee is received
4. How Onboarding Works
1. The quantities above are the agreed scope. Additional items or quantities are handled through a Change
Request (CRF) or Professional Services.
2. The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer
nominations and device access when Taqtics asks for them.
3. Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding
Period is completed later under the Client's monthly Professional Support hours. This does not extend the
Onboarding Period.
4. Not included: on-site visits, custom development, integrations, writing SOP or checklist content from
scratch, hardware or network setup, and languages not listed above.
5. At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured.
The Subscription Term starts as set out in the COF.
6. This document records scope only. It does not change the COF, MSA or Terms.
5. Signatures
Name: Client signatory`
function scope() {
  return { version: 2, reference: 'TEST-COF', implementationDays: 30,
    client: { name: 'Test Retail', country: 'India', accountUrl: '', salesSpoc: '' }, contacts: { clientSpoc: 'Client lead', projectManager: 'Project lead' },
    items: [{ id: 'locations', group: 'general', label: 'Locations', included: true, quantity: '10' }, { id: 'tasks-and-checklists', group: 'modules', label: 'Tasks & Checklists', included: true, quantity: 'Up to 10' }],
    conditions: parseCofConditions(excerpt) }
}
let passed = 0
function test(name, fn) { fn(); console.log(`PASS ${name}`); passed++ }
test('the signed-template clauses capture the fee anchor, all client inputs, exclusions and report', () => {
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
test('the section can be numbered differently without changing the clauses', () => {
  assertCofConditionsReady(parseCofConditions(excerpt.replace('4. How Onboarding Works', '6. HOW ONBOARDING WORKS').replace('5. Signatures', '7. SIGNATURES')))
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
test('changed client inputs, late policy, exclusions and report language each block creation', () => {
  for (const [from, to, error] of [
    [' and device access', '', /dependencies/],
    ['This does not extend', 'This extends', /late submission/],
    ['monthly Professional Support hours', 'additional free onboarding hours', /late submission/],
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
  for (const text of [excerpt.replace('5. Signatures', '7. Fee receipt is optional and the onboarding period may extend.\n5. Signatures'), excerpt.replace('It does not change the COF, MSA or Terms.', 'It changes the COF, MSA or Terms.'), excerpt.replace('1. The quantities', 'Subject to the following special client amendment.\n1. The quantities')]) {
    assert.throws(() => assertCofConditionsReady(parseCofConditions(text)), /change control/)
  }
})
test('reviewed JSON cannot forge condition flags or client inputs against the extracted clauses', () => {
  for (const corrupt of [c => { c.feeBeforeKickoff = false }, c => { c.dependencies.pop() }, c => { c.exclusions = [] }, c => { c.lateSubmissionPolicy = 'review_required' }, c => { c.clauses.fee = 'No fee is required' }, c => { c.goLiveReportRequired = false }]) {
    const data = parseCofConditions(excerpt); corrupt(data)
    assert.throws(() => validateCofConditions(data), /invalid/)
  }
  assert.deepEqual(validateCofConditions(parseCofConditions('')), parseCofConditions(''))
  assert.throws(() => assertCofConditionsReady(parseCofConditions('')), /Creation is blocked/)
})
test('a saved scope must carry its conditions', () => {
  const missing = scope(); delete missing.conditions
  assert.throws(() => validateScope(missing), /invalid/)
  const current = scope(); assert.deepEqual(validateScope(current).conditions, current.conditions)
})
test('the scope parser keeps the conditions alongside the scope rows', () => {
  const result = parseScopeLines([
    'ANNEXURE II', 'PLATFORM CONFIGURATION & ONBOARDING SCOPE', 'COF Reference\tTEST-COF', 'Client\tTest Retail', 'Onboarding Period\t30 days', excerpt.split('\n')[0],
    '3. Modules, Features & Add-ons in Scope', '#\tModule / feature / add-ons\tIn Scope\tQuantity', 'Modules', '1\tTasks & Checklists\tYes\tUp to 10', ...excerpt.split('\n').slice(1),
  ])
  validateAgreedScope(result.scope)
  assert.equal(result.scope.items[0].quantity, 'Up to 10')
  assert.equal(result.scope.conditions.lateSubmissionPolicy, 'professional_support_no_extension')
  assert(!result.warnings.some(warning => /could not be confirmed/.test(warning)))
})
test('30, 45, 60 and 90 day plans start on fee receipt, list the client inputs and end with the report and handover', () => {
  for (const days of [30, 45, 60, 90]) {
    const data = scope(); data.implementationDays = days
    const plan = buildScopePlan(data)
    assert.match(plan[0].description, /Day 1 is the receipt date/)
    const inputs = plan.find(step => step.scope_item_ids.includes('client-inputs'))
    for (const label of ['Client SPOC', 'Source material', 'User details', 'Trainer nominations', 'Device access']) assert.match(inputs.description, new RegExp(label))
    assert.match(inputs.description, new RegExp(`Day ${days}`))
    assert(!plan.some(step => step.scope_item_ids.some(id => id.startsWith('dependency:'))))
    assert.deepEqual(plan.at(-2).scope_item_ids, ['go-live-report'])
    assert.equal(plan.at(-2).ideated_day_range, `D${days}`)
    assert.deepEqual(plan.at(-1).scope_item_ids, ['handover'])
    assert.equal(plan.at(-1).ideated_day_range, `D${days}`)
  }
})
test('the November 2026 template reads Sections 4-7, five inputs (no Device access) and no late-inputs rule; older COFs are unchanged', () => {
  const sections = [...fs.readFileSync(path.join(root, 'src/lib/cof-conditions.ts'), 'utf8').matchAll(/\['(changeControl|exclusions|dependencies|goLiveReport)', '([^']+)', '([^']+)'\]/g)]
  // PDF lines wrap mid-sentence; the reader joins them.
  const wrap = text => text.replace(/(.{90}\S*) /g, '$1\n')
  const v2 = ['Start\tWorks begin on the day the onboarding fee is received', ...sections.flatMap((s, i) => [`${i + 4}. ${s[2]}`, wrap(s[3])]), 'No signature by the Client is required for acceptance of this Scope Sheet.'].join('\n')
  const conditions = parseCofConditions(v2)
  assert.equal(conditions.lateSubmissionPolicy, 'not_in_cof')
  assert.deepEqual(conditions.dependencies.map(row => row.id), ['configuration-data', 'client-spoc', 'source-material', 'user-details', 'trainer-nominations'])
  assert.equal(conditions.exclusions.length, 10)
  assert.equal(conditions.goLiveReportRequired, true)
  assert.deepEqual(cofConditionWarnings(conditions), [])
  assert.doesNotThrow(() => validateCofConditions(conditions))
  // An edited clause is not the template: it needs review.
  const edited = v2.replace(/on-site\s+visits\s+or\s+travel/, 'on-site visits')
  assert.notEqual(edited, v2)
  assert.notEqual(parseCofConditions(edited).lateSubmissionPolicy, 'not_in_cof')
  assert.equal(parseCofConditions(excerpt).lateSubmissionPolicy, 'professional_support_no_extension')
  const { dependencyState } = loadTs('src/lib/cof-workflow.ts')
  assert.equal(dependencyState({ received_on: null }, '2026-10-01', '2026-11-01'), 'support')
  assert.equal(dependencyState({ received_on: null }, '2026-10-01', '2026-11-01', false), 'missing')
  assert.equal(dependencyState({ received_on: '2026-10-20' }, '2026-10-01', '2026-11-01', false), 'received')
})
console.log(`\n${passed} COF condition checks passed.`)
