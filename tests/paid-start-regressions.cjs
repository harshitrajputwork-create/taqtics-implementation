// Ticking Paid starts the onboarding: the payment date becomes the start date when none is set.
const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')

let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

// A few in-memory tables behind the Supabase query calls these actions make.
function memory(db) {
  return { from(table) {
    const rows = (db[table] ??= []), where = []
    let op = 'select', value, single = false
    const run = () => {
      if (op === 'insert') { const row = { id: `${table}-${rows.length + 1}`, phase_id: null, kickoff_date: null, tentative_start: null, actual_start: null, ...value }; rows.push(row); return { data: single ? row : [row], error: null } }
      const hit = rows.filter(r => where.every(f => f(r)))
      if (op === 'update') hit.forEach(r => Object.assign(r, value))
      if (op === 'delete') db[table] = rows.filter(r => !hit.includes(r))
      const out = hit.map(r => ({ ...r }))
      return { data: single ? out[0] ?? null : out, error: null }
    }
    const q = {
      select: () => q, order: () => q, limit: () => q,
      insert: v => { op = 'insert'; value = v; return q }, update: v => { op = 'update'; value = v; return q }, delete: () => { op = 'delete'; return q },
      eq: (c, v) => { where.push(r => r[c] === v); return q }, is: (c, v) => { where.push(r => (r[c] ?? null) === v); return q }, not: (c, _o, v) => { where.push(r => (r[c] ?? null) !== v); return q },
      single: () => { single = true; return q }, maybeSingle: () => { single = true; return q },
      then: (ok, bad) => Promise.resolve().then(run).then(ok, bad),
    }
    return q
  } }
}
function actions(db) {
  return loadTs('src/app/(app)/clients/account-actions.ts', {
    'next/cache': { revalidatePath: () => {} },
    '@/lib/mutations': {
      requireMutation: async () => ({ supabase: memory(db), user: { id: 'u-1' }, role: 'member' }),
      requireClientOwner: async () => {}, requireEligibleOwner: async () => {},
      requireSaved: r => { if (r.error) throw new Error(r.error.message); return r.data },
      actionError: e => ({ error: e.message }), logAction: async () => {},
    },
    '@/lib/supabase/admin': { createAdminClient: () => memory(db) },
    '@/lib/email': { sendEmail: async () => true, FINANCE_EMAIL: 'f@x', APP_URL: 'https://x' },
    './[id]/actions': { setRolloutDateAction: async () => ({}) },
  })
}
const account = (extra = {}) => ({ id: 'c', kickoff_date: null, tentative_start: null, ...extra })
const phase = (id, extra = {}) => ({ id, client_id: 'c', position: 1, actual_start: null, tentative_start: null, ...extra })

;(async () => {
  let db = { clients: [account(), account({ id: 'other' })] }
  assert.deepEqual(await actions(db).setMarkerAction('c', 'paid', true, '2026-12-02'), {})
  assert.equal(db.clients[0].kickoff_date, '2026-12-02')
  assert.equal(db.clients[1].kickoff_date, null, 'only the account that was paid')
  await actions(db).setMarkerAction('c', 'paid', true, '2026-12-05')
  assert.equal(db.clients[0].kickoff_date, '2026-12-05', 'the list ticks with today; correcting the date moves the start it set')
  db.clients[0].kickoff_date = '2026-12-10'
  await actions(db).setMarkerAction('c', 'paid', true, '2026-12-04')
  assert.equal(db.clients[0].kickoff_date, '2026-12-10', 'a start changed since then stays')
  pass('ticking Paid sets the start date to the payment date, and follows a correction')

  db = { clients: [account({ kickoff_date: '2026-11-20' })] }
  await actions(db).setMarkerAction('c', 'paid', true, '2026-12-02')
  assert.equal(db.clients[0].kickoff_date, '2026-11-20')
  db = { clients: [account({ tentative_start: '2026-12-20' })] }
  await actions(db).setMarkerAction('c', 'paid', true, '2026-12-02')
  assert.equal(db.clients[0].kickoff_date, null, 'a planned later start still stands')
  db = { clients: [account()] }
  await actions(db).setMarkerAction('c', 'requested', true, '2026-12-02')
  assert.equal(db.clients[0].kickoff_date, null, 'no other box sets it')
  pass('a start date already set, actual or tentative, is never replaced')

  db = { clients: [account({ kickoff_date: '2026-09-01' })], client_phases: [phase('p1', { actual_start: '2026-08-03' }), phase('p2', { position: 2 })] }
  await actions(db).setMarkerAction('c', 'paid', true, '2026-12-03', 'p2')
  assert.deepEqual(db.client_phases.map(p => p.actual_start), ['2026-08-03', '2026-12-03'])
  assert.equal(db.clients[0].kickoff_date, '2026-09-01')
  await actions(db).setMarkerAction('c', 'paid', true, '2026-12-01', 'p2')
  assert.deepEqual(db.client_phases.map(p => p.actual_start), ['2026-08-03', '2026-12-01'])
  pass('on a phased account Paid starts the phase it is for')

  db = {}
  const made = await actions(db).createAccountAction({ name: 'Acme', paidOn: '2026-12-02' })
  assert.equal(made.error, undefined); assert.equal(db.clients[0].kickoff_date, '2026-12-02')
  db = {}
  await actions(db).createAccountAction({ name: 'Acme', paidOn: '2026-12-02', tentativeStart: '2026-12-20' })
  assert.equal(db.clients[0].kickoff_date ?? null, null)
  pass('adding an account that has already paid sets it too')

  for (const [start, expected] of [[{ kickoff_date: '2026-12-10' }, ['2026-12-10', null]], [{ tentative_start: '2026-12-20' }, [null, '2026-12-20']], [{}, ['2026-12-02', null]]]) {
    db = { clients: [account(start)], client_phases: [], client_markers: [{ id: 'm', client_id: 'c', phase_id: null, marker: 'paid', done_on: '2026-12-02' }] }
    assert.equal((await actions(db).addPhaseAction('c')).error, undefined)
    assert.deepEqual([db.client_phases[0].actual_start, db.client_phases[0].tentative_start], expected)
  }
  pass('splitting a paid account into phases gives the first phase its start date')

  {
    const { MARKERS, plannedOn } = loadTs('src/lib/implementations.ts')
    const days = period => Object.fromEntries(MARKERS.map(m => [m.key, m.at(period) + 1]))
    assert.deepEqual(days(30), { paid: 1, requested: 1, received: 5, configured: 11, approved: 12, trained: 15, adopted: 29, onboarded: 30, handed_over: 30 })
    for (const period of [7, 10, 15, 21, 45, 60, 90, 120]) {
      const d = days(period), order = MARKERS.map(m => d[m.key])
      assert.ok(order.every((day, i) => day >= 1 && day <= period && (!i || day >= order[i - 1])), `${period} days: every marker inside the period, in order`)
      assert.equal(d.onboarded, period); assert.equal(d.handed_over, period); assert.equal(d.adopted, period - 1)
    }
    assert.equal(plannedOn({ tentative_start: '2026-12-01', kickoff_date: null, onboarding_period_days: 30 }, 'configured'), '2026-12-11', 'Day 1 is the start date')
    assert.equal(plannedOn({ tentative_start: '2026-12-01', kickoff_date: null, onboarding_period_days: 30 }, 'handed_over'), '2026-12-30')
  }
  pass('markers are due on Day 1, 1, 5, 11, 12, 15, 29, 30 and 30 of a 30-day onboarding, scaled for other periods')

  console.log(`\n${passed} paid start checks passed.`)
})().catch(e => { console.error(e); process.exit(1) })
