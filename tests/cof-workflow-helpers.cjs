const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')
const { getImplementationEnd, dependencyState, getScopeDeliverables, validateReportDeliveries, stepBlockedReason } = loadTs('src/lib/cof-workflow.ts')
let passed = 0
function test(name, fn) { fn(); console.log(`PASS ${name}`); passed++ }
function scope() {
  return { version: 2, reference: 'COF-001', implementationDays: 30,
    client: { name: 'Client', country: 'India', accountUrl: '', salesSpoc: '' }, contacts: { clientSpoc: '', projectManager: '' },
    items: [
      { id: 'locations', group: 'general', label: 'Locations', included: true, quantity: '10' },
      { id: 'tasks-and-checklists', group: 'modules', label: 'Tasks & Checklists', included: true, quantity: 'Up to 10' },
      { id: 'noticeboard', group: 'modules', label: 'Noticeboard', included: true, quantity: '' },
      { id: 'operational-audit', group: 'modules', label: 'Operational Audit', included: false, quantity: 'Up to 5' },
    ],
  }
}
function deliveries(data = scope()) { return getScopeDeliverables(data).map(item => ({ ...item, status: 'configured', delivered: '', notes: '' })) }

test('the inclusive cutoff is stable for 1, 30, 45, 60 and 90 calendar days', () => {
  for (const [days, expected] of [[1, '2026-10-12'], [30, '2026-11-10'], [45, '2026-11-25'], [60, '2026-12-10'], [90, '2027-01-09']]) assert.equal(getImplementationEnd('2026-10-12', days), expected)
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
test('client inputs are received, missing, late or moved to Professional Support around the cutoff', () => {
  const cutoff = '2026-11-10'
  assert.equal(dependencyState({ received_on: null }, cutoff, '2026-10-12'), 'missing')
  assert.equal(dependencyState({ received_on: null }, cutoff, '2026-11-10'), 'missing')
  assert.equal(dependencyState({ received_on: null }, cutoff, '2026-11-11'), 'support')
  assert.equal(dependencyState({ received_on: cutoff }, cutoff, '2026-12-01'), 'received')
  assert.equal(dependencyState({ received_on: '2026-11-11' }, cutoff, '2026-12-01'), 'late')
  assert.equal(dependencyState({ received_on: null }, null, '2027-01-01'), 'missing')
})
test('report rows are the in-scope rows, with their quantity or "Included"', () => {
  assert.deepEqual(getScopeDeliverables(scope()).map(item => [item.key, item.agreed]), [['item:locations', '10'], ['item:tasks-and-checklists', 'Up to 10'], ['item:noticeboard', 'Included']])
})
test('every in-scope row needs exactly one result and nothing extra', () => {
  const data = scope(), complete = deliveries(data)
  assert.equal(validateReportDeliveries(complete, data).length, 3)
  for (const rows of [null, {}, complete.slice(1), [...complete, { key: 'item:operational-audit', status: 'configured', delivered: '', notes: '' }], [complete[0], complete[0], complete[2]], complete.map((row, index) => index ? row : { ...row, key: 'excluded' })]) assert.throws(() => validateReportDeliveries(rows, data))
})
test('results must be Configured, Partly configured or Not configured, and gaps need a note', () => {
  const data = scope(), rows = deliveries(data)
  for (const status of ['', 'done', 'Configured', undefined]) { rows[0].status = status; assert.throws(() => validateReportDeliveries(rows, data), /Choose a result/) }
  for (const status of ['partial', 'not_configured']) {
    rows[0].status = status; rows[0].notes = '  '
    assert.throws(() => validateReportDeliveries(rows, data), /what is outstanding/)
    rows[0].notes = 'Two stores open next month.'
    assert.doesNotThrow(() => validateReportDeliveries(rows, data))
  }
})
test('labels and agreed values come from the signed scope, and text is trimmed and bounded', () => {
  const data = scope(), rows = deliveries(data)
  Object.assign(rows[1], { status: 'partial', delivered: ' 8 ', notes: '  Two formats not supplied.  ', label: 'Forged label', agreed: '999' })
  const validated = validateReportDeliveries(rows, data)[1]
  assert.deepEqual([validated.label, validated.agreed, validated.delivered, validated.notes], ['Tasks & Checklists', 'Up to 10', '8', 'Two formats not supplied.'])
  for (const corrupt of [row => { row.delivered = 'x'.repeat(201) }, row => { row.notes = 'x'.repeat(2001) }, row => { row.delivered = 10 }]) {
    const copy = deliveries(data); corrupt(copy[0]); assert.throws(() => validateReportDeliveries(copy, data), /too long/)
  }
})
test('tasks only wait for fee receipt and the Go-Live Report; client inputs never block them', () => {
  const step = { scope_item_ids: ['item:tasks-and-checklists'] }, delivery = { fee_received_on: '2099-01-01' }
  assert.match(stepBlockedReason(step, null, null), /COF terms are missing/)
  assert.match(stepBlockedReason(step, { fee_received_on: null }, null), /fee receipt/)
  assert.equal(stepBlockedReason(step, delivery, null), null)
  assert.equal(stepBlockedReason({ scope_item_ids: [] }, delivery, null), null)
  assert.match(stepBlockedReason({ scope_item_ids: ['go-live-report'] }, delivery, null), /Save the Go-Live Report/)
  assert.equal(stepBlockedReason({ scope_item_ids: ['handover'] }, delivery, {}), null)
  assert.match(stepBlockedReason(step, delivery, {}), /Go-Live Report is saved/)
})
test('ticket size follows the location count bands', () => {
  const { ticketSizeFor, locationCount, scopeLocationCount } = loadTs('src/lib/ticket-size.ts')
  for (const [count, size] of [[1, 'Small'], [20, 'Small'], [21, 'Medium'], [100, 'Medium'], [101, 'Large'], [200, 'Large'], [201, 'Enterprise'], [0, null], [null, null]]) assert.equal(ticketSizeFor(count), size, String(count))
  assert.equal(locationCount('1,200 stores'), 1200)
  assert.equal(locationCount('Up to 50'), 50)
  assert.equal(locationCount('Unlimited'), null)
  assert.equal(scopeLocationCount(scope()), 10)
  assert.equal(scopeLocationCount({ items: [{ label: 'Locations', included: false, quantity: '300' }] }), null)
})
test('the country shows its UTC offset and local time, including DST and multi-zone countries', () => {
  const { countryClock } = loadTs('src/lib/timezones.ts')
  const july = new Date('2026-07-01T12:00:00Z'), january = new Date('2026-01-15T12:00:00Z')
  assert.equal(countryClock('India', july), 'UTC+05:30 · 5:30 PM local time')
  assert.equal(countryClock('UAE', july), 'UTC+04:00 · 4:00 PM local time')
  assert.equal(countryClock('uk', july), 'UTC+01:00 · 1:00 PM local time')
  assert.equal(countryClock('UK', january), 'UTC · 12:00 PM local time')
  assert.equal(countryClock('US', january), 'UTC−08:00 to UTC−05:00 · 4:00 AM–7:00 AM local time')
  assert.equal(countryClock('Nepal', july), 'UTC+05:45 · 5:45 PM local time')
  assert.equal(countryClock('Global', july), null)
  assert.equal(countryClock('', july), null)
})
test('client actions put the most pressing step first and track the onboarding stage', () => {
  const { clientActions } = loadTs('src/lib/client-actions.ts')
  const step = (order, range, status = 'not_started', refs = []) => ({ id: `s${order}`, step_name: `Task ${order}`, ideated_day_range: range, step_order: order, status, scope_item_ids: refs })
  const steps = [step(1, 'D1', 'done', ['kickoff']), step(2, 'D2–D5'), step(3, 'D10–D20'), step(9, 'D30', 'not_started', ['go-live-report'])]
  const input = { received_on: null, label: 'Source material' }
  const signed = extra => ({ days: 30, delivery: { fee_received_on: null }, dependencies: [input], report: null, fileStored: true, ...extra })
  let result = clientActions({ steps, kickoff: null, isHandedOver: false, signed: signed(), today: '2026-10-15' })
  assert.deepEqual(result.actions.map(a => a.key), ['fee'])
  assert.equal(result.progress.stages.findIndex(s => !s.done), 1)
  result = clientActions({ steps, kickoff: '2026-10-01', isHandedOver: false, signed: signed({ delivery: { fee_received_on: '2026-10-01' }, fileStored: false }), today: '2026-10-08' })
  assert.deepEqual(result.actions.map(a => a.key), ['overdue', 'next', 'inputs', 'file'])
  assert.equal(result.progress.day, 8)
  assert.match(result.actions.find(a => a.key === 'next').detail, /Days 10–20/)
  result = clientActions({ steps, kickoff: '2026-10-01', isHandedOver: false, signed: signed({ delivery: { fee_received_on: '2026-10-01' } }), today: '2026-11-05' })
  assert.equal(result.actions[0].key, 'report', 'after the period ends the report comes first')
  assert(result.actions.find(a => a.key === 'inputs').urgent)
  result = clientActions({ steps, kickoff: '2026-10-01', isHandedOver: false, signed: signed({ delivery: { fee_received_on: '2026-10-01' }, report: {} }), today: '2026-11-05' })
  assert.deepEqual(result.actions.map(a => a.key), ['handover'])
  result = clientActions({ steps, kickoff: '2026-10-01', isHandedOver: true, signed: signed({ delivery: { fee_received_on: '2026-10-01' }, report: {} }), today: '2026-11-05' })
  assert.deepEqual(result.actions, []); assert(result.progress.stages.every(s => s.done))
  assert.equal(clientActions({ steps, kickoff: null, isHandedOver: false, today: '2026-10-15' }).progress, null, 'clients without a signed COF have no stage tracker')
})
test('scope rows know whether all their plan tasks are done', () => {
  const { scopeTaskDone } = loadTs('src/lib/cof-workflow.ts')
  const done = scopeTaskDone([
    { status: 'done', scope_item_ids: ['item:locations', 'item:users'] },
    { status: 'in_progress', scope_item_ids: ['item:users'] },
    { status: 'done', scope_item_ids: ['item:noticeboard'] },
    { status: 'not_started', scope_item_ids: ['kickoff'] },
  ])
  assert.deepEqual(done, { 'item:locations': true, 'item:users': false, 'item:noticeboard': true })
})
test('client update shows planned dates against the actual finish', () => {
  const { plannedVsActual } = loadTs('src/app/(app)/clients/[id]/plan-dates.ts')
  assert.deepEqual(plannedVsActual('2026-10-08', 'D9–D29', 'done', '2026-11-04', '2026-11-10'), { planned: 'Planned 16 Oct – 5 Nov', outcome: 'Done 4 Nov · 1 day early', late: false })
  assert.deepEqual(plannedVsActual('2026-10-08', 'D1', 'done', '2026-10-09', '2026-11-10'), { planned: 'Planned 8 Oct', outcome: 'Done 9 Oct · 1 day late', late: true })
  assert.deepEqual(plannedVsActual('2026-10-08', 'D1-D5', 'in_progress', null, '2026-10-15'), { planned: 'Planned 8 Oct – 12 Oct', outcome: '3 days overdue', late: true })
  assert.deepEqual(plannedVsActual('2026-10-08', 'D1-D5', 'not_started', null, '2026-10-10'), { planned: 'Planned 8 Oct – 12 Oct', outcome: null, late: false })
  assert.equal(plannedVsActual(null, 'D1', 'done', '2026-10-09'), null)
})
test('every listed country is sorted, unique and has a timezone; old short names map to it', () => {
  const { COUNTRIES, canonicalCountry } = loadTs('src/lib/countries.ts')
  const { countryClock } = loadTs('src/lib/timezones.ts')
  assert.ok(COUNTRIES.length >= 195)
  assert.equal(new Set(COUNTRIES).size, COUNTRIES.length)
  assert.deepEqual([...COUNTRIES].sort((a, b) => a.localeCompare(b, 'en')), COUNTRIES)
  for (const country of COUNTRIES) assert.ok(countryClock(country), country)
  for (const [saved, listed] of [['UAE', 'United Arab Emirates'], ['us', 'United States'], ['U.K.', 'United Kingdom'], ['Saudi', 'Saudi Arabia'], ['india', 'India']]) assert.equal(canonicalCountry(saved), listed)
  assert.equal(canonicalCountry('Global'), null)
})
console.log(`\n${passed} COF workflow helper checks passed.`)
