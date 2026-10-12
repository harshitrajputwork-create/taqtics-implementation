const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')
const { getImplementationEnd, dependencyState, getScopeDeliverables, validateReportDeliveries, stepBlockedReason } = loadTs('src/lib/cof-workflow.ts')
let passed = 0
function test(name, fn) { fn(); console.log(`PASS ${name}`); passed++ }
function dependency(changes = {}) { return { id: 'dependency-1', client_id: 'client-1', dependency_key: 'source-material', label: 'Source material', requested_on: null, due_on: null, received_on: null, reference: null, notes: null, ...changes } }
function scope() {
  return { version: 1, reference: 'COF-001', implementationDays: 30,
    client: { name: 'Client', country: 'India', accountUrl: '', salesSpoc: '' }, contacts: { clientSpoc: '', projectManager: '' },
    modules: [{ id: 'tasks', label: 'Tasks & Checklists', inScope: 'yes', notes: 'Opening checks' }, { id: 'audits', label: 'Operational Audit', inScope: 'no', notes: '' }],
    volumes: [{ key: 'locations', label: 'Locations', quantity: '10', notes: '' }, { key: 'checklistTemplates', label: 'Checklist Templates', quantity: 'Up to 10', notes: '' }, { key: 'auditTemplates', label: 'Audit Templates', quantity: '0', notes: '' }],
    training: { audience: 'Store managers', batches: '3', languages: 'English', notes: '' },
  }
}
function deliveries(data = scope()) { return getScopeDeliverables(data).map(item => ({ ...item, delivered: item.key.startsWith('module:') ? 'Configured' : item.agreed.replace(/^Up to /, ''), notes: '' })) }

test('the inclusive signed cutoff is stable for 1, 30, 60 and 90 calendar days', () => {
  for (const [days, expected] of [[1, '2026-10-12'], [30, '2026-11-10'], [60, '2026-12-10'], [90, '2027-01-09']]) assert.equal(getImplementationEnd('2026-10-12', days), expected)
  assert.equal(getImplementationEnd(null, 30), null)
  assert.equal(getImplementationEnd('2026-10-12', null), null)
  for (const days of [0, -1, 1.5, NaN]) assert.equal(getImplementationEnd('2026-10-12', days), null)
})
test('cutoffs handle leap days, year changes and DST without changing the calendar day', () => {
  assert.equal(getImplementationEnd('2024-02-01', 30), '2024-03-01')
  assert.equal(getImplementationEnd('2024-02-28', 2), '2024-02-29')
  assert.equal(getImplementationEnd('2026-02-28', 2), '2026-03-01')
  assert.equal(getImplementationEnd('2026-12-31', 2), '2027-01-01')
  assert.equal(getImplementationEnd('2026-03-07', 3), '2026-03-09')
  for (const bad of ['2026-02-29', '2026-02-30', '2026-13-01', '12-10-2026', '2026-10-12T00:00:00Z']) assert.throws(() => getImplementationEnd(bad, 30), /valid date/)
})
test('dependencies become overdue after their due date and move to support only after the signed cutoff', () => {
  const cutoff = '2026-11-10'
  assert.equal(dependencyState(dependency(), cutoff, '2026-10-12'), 'not_requested')
  const requested = dependency({ requested_on: '2026-10-12', due_on: '2026-10-15' })
  assert.equal(dependencyState(requested, cutoff, '2026-10-15'), 'waiting')
  assert.equal(dependencyState(requested, cutoff, '2026-10-16'), 'overdue')
  assert.equal(dependencyState(requested, cutoff, '2026-11-10'), 'overdue')
  assert.equal(dependencyState(requested, cutoff, '2026-11-11'), 'support')
  assert.equal(dependencyState(dependency(), cutoff, '2026-11-11'), 'support')
  assert.equal(dependencyState(requested, null, '2027-01-01'), 'overdue')
})
test('receipt on the cutoff remains in scope and late receipt remains late after it is recorded', () => {
  const cutoff = '2026-11-10'
  assert.equal(dependencyState(dependency({ received_on: cutoff }), cutoff, '2026-12-01'), 'received')
  assert.equal(dependencyState(dependency({ received_on: '2026-11-11' }), cutoff, '2026-12-01'), 'late')
  assert.equal(dependencyState(dependency({ received_on: '2026-10-12' }), null, '2026-10-12'), 'received')
})
test('report deliverables include only agreed products, specified volumes and included training', () => {
  const data = scope()
  assert.deepEqual(getScopeDeliverables(data).map(item => item.key), ['module:tasks', 'volume:locations', 'volume:checklistTemplates', 'training'])
  for (const batches of ['0', 'none', 'not included']) {
    data.training.batches = batches
    assert(!getScopeDeliverables(data).some(item => item.key === 'training'))
  }
})
test('every agreed report item must be recorded exactly once without adding excluded work', () => {
  const data = scope(), complete = deliveries(data)
  assert.equal(validateReportDeliveries(complete, data).length, 4)
  for (const rows of [null, {}, complete.slice(1), [...complete, { key: 'module:audits', delivered: '2', notes: '' }], [complete[0], complete[0], ...complete.slice(2)], complete.map((row, index) => index ? row : { ...row, key: 'excluded' })]) assert.throws(() => validateReportDeliveries(rows, data))
})
test('numeric delivery caps reject extra scope, negative counts and ambiguous quantities', () => {
  const data = scope()
  for (const key of ['volume:locations', 'volume:checklistTemplates', 'training']) {
    for (const delivered of ['11', '-1', 'ten', 'Up to 10', '1e1', 'Infinity', 'NaN']) {
      const rows = deliveries(data); rows.find(row => row.key === key).delivered = delivered
      assert.throws(() => validateReportDeliveries(rows, data), /delivered quantity/)
    }
  }
})
test('partial delivery needs a reason and returned labels and agreed limits come from signed scope', () => {
  const data = scope(), rows = deliveries(data)
  const checklists = rows.find(row => row.key === 'volume:checklistTemplates')
  checklists.delivered = ' 2 '; checklists.label = 'Forged label'; checklists.agreed = '999'
  assert.throws(() => validateReportDeliveries(rows, data), /Explain the remaining checklist templates/)
  checklists.notes = '  Eight templates pending client material; moved to Professional Support.  '
  const validated = validateReportDeliveries(rows, data).find(row => row.key === 'volume:checklistTemplates')
  assert.equal(validated.delivered, '2')
  assert.equal(validated.agreed, 'Up to 10')
  assert.equal(validated.label, 'Checklist Templates')
  assert.equal(validated.notes, 'Eight templates pending client material; moved to Professional Support.')
  checklists.delivered = '0'; assert.doesNotThrow(() => validateReportDeliveries(rows, data))
})
test('delivery evidence is required and bounded; qualified source limits stay intact for review', () => {
  const data = scope()
  for (const corrupt of [row => { row.delivered = '' }, row => { row.delivered = ' '.repeat(3) }, row => { row.delivered = 10 }, row => { row.delivered = 'x'.repeat(1001) }, row => { row.notes = 'x'.repeat(2001) }]) {
    const rows = deliveries(data); corrupt(rows[0]); assert.throws(() => validateReportDeliveries(rows, data), /Record what was delivered/)
  }
  data.volumes[1].quantity = 'Up to 2 per region'
  const rows = deliveries(data); rows.find(row => row.key === 'volume:checklistTemplates').delivered = '2 in North, 1 in South'
  assert.throws(() => validateReportDeliveries(rows, data), /Explain the delivered result against the agreed terms/)
  rows.find(row => row.key === 'volume:checklistTemplates').notes = 'Two regional groups; each stays within its agreed limit.'
  assert.equal(validateReportDeliveries(rows, data).find(row => row.key === 'volume:checklistTemplates').agreed, 'Up to 2 per region')
})
test('report module results use explicit configuration states and explain undelivered modules', () => {
  const data = scope(), rows = deliveries(data)
  for (const value of ['2', 'Configured and checked', 'Pending', 'Complete']) { rows[0].delivered = value; assert.throws(() => validateReportDeliveries(rows, data), /Configured or Not configured/) }
  rows[0].delivered = 'Not configured'; assert.throws(() => validateReportDeliveries(rows, data), /Explain why/)
  rows[0].notes = 'Client source material arrived after the agreed cutoff.'
  assert.doesNotThrow(() => validateReportDeliveries(rows, data))
  rows[0].delivered = 'CONFIGURED'; rows[0].notes = ''; assert.doesNotThrow(() => validateReportDeliveries(rows, data))
})
test('task gating distinguishes fee receipt, missing client inputs, late materials and report closure', () => {
  const data = scope(), step = { scope_item_ids: ['module:tasks', 'dependency:source-material'] }
  const delivery = { fee_received_on: '2099-01-01' }
  assert.match(stepBlockedReason(step, null, [], null, data), /Review the signed COF/)
  assert.match(stepBlockedReason(step, { fee_received_on: null }, [], null, data), /Record fee receipt/)
  assert.match(stepBlockedReason(step, delivery, [], null, data), /required client dependency could not be loaded/)
  assert.match(stepBlockedReason(step, delivery, [dependency()], null, data), /Waiting for source material/)
  assert.match(stepBlockedReason(step, delivery, [dependency({ received_on: '2099-01-31' })], null, data), /Professional Support/)
  assert.equal(stepBlockedReason(step, delivery, [dependency({ received_on: '2099-01-30' })], null, data), null)
  assert.match(stepBlockedReason({ scope_item_ids: ['go-live-report'] }, delivery, [], null, data), /Save the Go-Live Report/)
  assert.equal(stepBlockedReason({ scope_item_ids: ['handover'] }, delivery, [], {}, data), null)
  assert.match(stepBlockedReason(step, delivery, [], {}, data), /saved Go-Live Report/)
})
console.log(`\n${passed} COF workflow helper checks passed.`)
