const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')
const { phaseStage, phaseAsPlan, accountStatus, accountStage, accountTodos, lateMarkers, allPhasesOnboarded, PHASE_MARKERS } = loadTs('src/lib/implementations.ts')
let passed = 0
function test(name, fn) { fn(); console.log(`PASS ${name}`); passed++ }

const today = new Date('2026-11-17T12:00:00')
const phase = (id, position, fields = {}) => ({ id, client_id: 'c1', position, name: fields.name ?? `Phase ${position}`, adds: 'stores', scope_label: null, additional_stores: null, modules: [], mrr_usd: null, owner_id: null, tentative_start: null, actual_start: null, onboarding_period_days: 30, go_live_date: null, created_at: '', ...fields })
const mark = (marker, phase_id, done_on = '2026-11-01') => ({ client_id: 'c1', phase_id, marker, done_on })
const account = (fields = {}) => ({ id: 'c1', name: 'Acme', kickoff_date: null, tentative_start: null, onboarding_period_days: 30, hold_status: null, is_handed_over: false, markers: [], phases: [], phaseMarkers: {}, ...fields })

test('an unpaid phase is scheduled until 7 days before its start, then payment due', () => {
  assert.equal(phaseStage(phase('p2', 2, { tentative_start: '2026-11-25' }), [], today), 'scheduled')
  assert.equal(phaseStage(phase('p2', 2, { tentative_start: '2026-11-24' }), [], today), 'payment_due')
  assert.equal(phaseStage(phase('p2', 2, { tentative_start: '2026-10-01' }), [], today), 'payment_due')
  assert.equal(phaseStage(phase('p2', 2, {}), [], today), 'not_scheduled')
})
test('a paid phase runs on its own dates and stops at onboarded', () => {
  const paid = [mark('paid', 'p1')]
  assert.equal(phaseStage(phase('p1', 1, { actual_start: '2026-12-01' }), paid, today), 'scheduled')
  assert.equal(phaseStage(phase('p1', 1, { actual_start: '2026-11-01' }), paid, today), 'in_progress')
  assert.equal(phaseStage(phase('p1', 1, { actual_start: '2026-10-01' }), paid, today), 'overdue')
  assert.equal(phaseStage(phase('p1', 1, { actual_start: '2026-10-01' }), [...paid, mark('onboarded', 'p1', '2026-11-10')], today), 'onboarded')
})
test('phases end at onboarding complete', () => {
  assert.equal(PHASE_MARKERS.some(m => m.key === 'handed_over'), false)
  assert.equal(PHASE_MARKERS.at(-1).key, 'onboarded')
})
test('the account Paid tick no longer pays its phases', () => {
  const plan = phaseAsPlan(phase('p1', 1, { actual_start: '2026-11-01' }), [])
  assert.equal(plan.markers.some(m => m.marker === 'paid'), false)
  const c = account({ markers: [mark('paid', null)], phases: [phase('p1', 1, { actual_start: '2026-11-15' })] })
  assert.equal(accountStage(c, today), 'payment_due')
})
test('a phased account follows its current phase and surfaces later payments', () => {
  const c = account({ phases: [phase('p1', 1, { actual_start: '2026-11-01' }), phase('p2', 2, { tentative_start: '2026-11-20' })], phaseMarkers: { p1: [mark('paid', 'p1', '2026-10-30')] } })
  const s = accountStatus(c, today)
  assert.equal(s.stage, 'in_progress'); assert.equal(s.phase.id, 'p1')
  assert.deepEqual(s.duePhases.map(p => p.id), ['p2'])
  assert.equal(s.plan.kickoff_date, '2026-11-01')
})
test('Phase 1 onboarded, Phase 2 unpaid ten days out: scheduled, then payment due at seven days', () => {
  const phases = [phase('p1', 1, { actual_start: '2026-10-01' }), phase('p2', 2, { tentative_start: '2026-11-27' })]
  const phaseMarkers = { p1: [mark('paid', 'p1', '2026-09-30'), mark('onboarded', 'p1', '2026-10-30')] }
  const s = accountStatus(account({ phases, phaseMarkers }), today)
  assert.equal(s.stage, 'scheduled'); assert.equal(s.phase.id, 'p2'); assert.deepEqual(s.duePhases, [])
  const later = accountStatus(account({ phases, phaseMarkers }), new Date('2026-11-20T12:00:00'))
  assert.equal(later.stage, 'payment_due'); assert.deepEqual(later.duePhases.map(p => p.id), ['p2'])
})
test('handover due once every phase is onboarded; handed over always wins', () => {
  const done = id => [mark('paid', id, '2026-10-01'), mark('onboarded', id)]
  const phases = [phase('p1', 1, { actual_start: '2026-10-01' }), phase('p2', 2, { actual_start: '2026-10-05' })]
  assert.equal(accountStage(account({ phases, phaseMarkers: { p1: done('p1'), p2: done('p2') } }), today), 'handover_due')
  assert.equal(allPhasesOnboarded(phases, { p1: done('p1'), p2: done('p2') }), true)
  assert.equal(allPhasesOnboarded(phases, { p1: done('p1') }), false)
  assert.equal(accountStage(account({ phases, phaseMarkers: {}, is_handed_over: true }), today), 'handed_over')
  assert.equal(accountStage(account({ phases, phaseMarkers: {}, markers: [mark('handed_over', null)] }), today), 'handed_over')
  assert.equal(accountStage(account({ phases, phaseMarkers: {}, hold_status: 'on_hold' }), today), 'on_hold')
})
test('a phased account with no phases is a single go-live account', () => {
  assert.equal(accountStage(account({ rollout: 'phased', phases: [], kickoff_date: '2026-11-01', markers: [mark('paid', null, '2026-10-30')] }), today), 'in_progress')
})
test('late markers of a phased account come from its running current phase', () => {
  const phases = [phase('p1', 1, { actual_start: '2026-10-20' })]
  assert.deepEqual(lateMarkers(account({ phases, phaseMarkers: { p1: [mark('paid', 'p1', '2026-10-19')] } }), today).includes('requested'), true)
  assert.deepEqual(lateMarkers(account({ phases: [phase('p1', 1, { tentative_start: '2026-12-20' })] }), today), [])
})
test('collect-payment to-do for every due phase', () => {
  const todos = accountTodos({ client: account({}), documents: [], goLive: null, hasSignedScope: true, phases: [phase('p2', 2, { tentative_start: '2026-11-20', name: 'Phase 2' })], phaseMarkers: {}, today })
  assert.ok(todos.some(t => t.text === 'Collect payment for Phase 2'))
  const none = accountTodos({ client: account({}), documents: [], goLive: null, hasSignedScope: true, phases: [phase('p2', 2, { tentative_start: '2026-12-20', name: 'Phase 2' })], phaseMarkers: {}, today })
  assert.ok(!none.some(t => t.text.startsWith('Collect payment')))
})

const fs = require('node:fs')
const actions = fs.readFileSync('src/app/(app)/clients/account-actions.ts', 'utf8')
const fnBody = name => { const i = actions.indexOf(`export async function ${name}(`); return actions.slice(i, actions.indexOf('\nexport ', i + 10)) }
test('the go-live message escapes values and states when phase billing starts', () => {
  const { goLiveMessage } = loadTs('src/lib/go-live-email.ts')
  const m = goLiveMessage({ intro: 'Subscription billing for Phase 2 starts on 1 Dec 2026.', rows: [['Phase', '<script>x</script>']], link: 'https://example.test/c', linkLabel: 'Open Acme' })
  assert.ok(m.text.includes('Subscription billing for Phase 2 starts on'))
  assert.ok(!m.html.includes('<script>')); assert.ok(m.html.includes('&lt;script&gt;'))
})
test('markers follow the phase rules on save', () => {
  const body = fnBody('setMarkerAction')
  assert.ok(body.includes('Phases end at Onboarding complete; hand the account over once every phase is done.'))
  assert.ok(body.includes('Tick Paid on the phase the payment is for.'))
  assert.ok(body.includes('phases are still onboarding.'))
  assert.ok(body.indexOf('if (done) {') < body.indexOf('still onboarding'), 'only ticking is checked; unticking stays allowed')
})
test('a phase go-live emails finance only when the date is set or changed', () => {
  const body = fnBody('setPhaseGoLiveAction')
  const early = body.indexOf('if (current.go_live_date === next) return')
  assert.ok(early > 0 && body.indexOf('emailPhaseGoLive(') > early)
  assert.ok(body.includes('if (next) emailed = await emailPhaseGoLive('))
})


test('the migration moves the account Paid to Phase 1 without clobbering its own, and leaves the account handover', () => {
  const sql = fs.readFileSync('supabase/migrations/20261117120000_phase_payment.sql', 'utf8')
  assert.ok(/UPDATE public\.client_markers m\s+SET phase_id = first\.id/.test(sql))
  assert.ok(/AND m\.marker = 'paid'\s+AND NOT EXISTS \(SELECT 1 FROM public\.client_markers own WHERE own\.client_id = m\.client_id AND own\.phase_id = first\.id AND own\.marker = 'paid'\)/.test(sql))
  for (const stmt of sql.split(';').filter(s => /handed_over/.test(s))) assert.ok(/phase_id IS NOT NULL/.test(stmt), 'only phase-level handovers are touched')
})

console.log(`\n${passed} phase billing checks passed.`)
