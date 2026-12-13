// Pending setup on active trials, no handover without a go-live date, and a search that finds every account.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }
const root = path.resolve(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n')

;(async () => {
  const trials = loadTs('src/lib/trials.ts')
  const keys = (t, n) => trials.trialSetupGaps(t, n).map(g => g.key)
  const active = { status: 'Active', trial_url: 'https://impl3.taqtics.co/', slack_thread_url: 'https://x.slack.com/archives/C0CQY8WLJ23/p1796920450127179' }
  assert.deepEqual(keys(active, 2), [], 'all set up, nothing pending')
  assert.deepEqual(keys({ ...active, slack_thread_url: null }, 0), ['form_ids', 'thread'])
  assert.deepEqual(keys({ ...active, trial_url: null }, 1), ['url'])
  assert.deepEqual(keys({ ...active, trial_url: 'https://h&m.taqtics.co/' }, 1), ['url'], 'an address that is not a Taqtics account counts as missing')
  assert.deepEqual(keys({ ...active, status: 'Converted', trial_url: null, slack_thread_url: null }, 0), [], 'ended trials show nothing')
  const list = read('src/app/(app)/trial/TrialDashboardClient.tsx'), header = read('src/app/(app)/trial/[id]/TrialHeader.tsx')
  assert.match(list, /<SetupTag trial=\{t\} \/>/); assert.match(header, /trialSetupGaps\(trial, formIds\)/)
  pass('active trials show what is still pending: Taqtics URL, Form IDs, Slack thread')

  const { handoverBlockedReason } = loadTs('src/lib/handover.ts')
  const db = (phases, rollout) => ({ from: table => {
    const q = { select: () => q, eq: () => q, order: async () => ({ data: phases, error: null }), maybeSingle: async () => ({ data: rollout, error: null }) }
    return q
  } })
  assert.match(await handoverBlockedReason(db([], null), 'c1'), /^Log the go-live date/)
  assert.equal(await handoverBlockedReason(db([], { confirmed_date: '2026-12-01' }), 'c1'), null)
  assert.equal(await handoverBlockedReason(db([{ name: 'Phase 1', go_live_date: '2026-11-01' }, { name: 'Phase 2', go_live_date: null }], null), 'c1'), 'Log the go-live date of Phase 2 before handing over.')
  assert.equal(await handoverBlockedReason(db([{ name: 'Phase 1', go_live_date: '2026-11-01' }], null), 'c1'), null)
  const marker = read('src/app/(app)/clients/account-actions.ts'), meta = read('src/app/(app)/clients/[id]/actions.ts')
  assert.match(marker, /if \(key === 'handed_over' && !phase\) \{\n\s+const blocked = await handoverBlockedReason/)
  assert.match(meta, /const blocked = await handoverBlockedReason\(session\.supabase, clientId\)\n\s+if \(blocked\) throw/)
  pass('an account cannot be handed over until its go-live date (or every phase\'s) is logged')

  const s = loadTs('src/lib/search.ts')
  const all = [
    { id: 'c1', name: 'Family Food Centre WLL', kind: 'client', label: 'Implementation · Handed over' },
    { id: 't1', name: 'Petromin Auto Care Compa', kind: 'trial', label: 'Free trial · Running' },
    { id: 't2', name: 'Starbucks India', kind: 'trial', label: 'Free trial · Lost' },
  ]
  assert.deepEqual(s.matchAccounts(all, 'auto petromin').map(a => a.id), ['t1'], 'words in any order')
  assert.deepEqual(s.matchAccounts(all, 'starbucks').map(a => a.id), ['t2'], 'a lost trial is found too')
  assert.deepEqual(s.matchAccounts(all, 'family-food').map(a => a.id), ['c1'], 'handed-over accounts too; punctuation ignored')
  assert.equal(s.matchAccounts(all, '').length, 3)
  assert.equal(s.accountHref(all[1]), '/trial/t1'); assert.equal(s.accountHref(all[0]), '/clients/c1')
  const layout = read('src/app/(app)/layout.tsx')
  assert.match(layout, /from\('trial_accounts'\)\.select\('id, name, status/); assert.ok(!/from\('trial_accounts'\)[^\n]*\.eq\('status'/.test(layout), 'every trial, whatever its status')
  pass('Ctrl K finds every implementation account and every free trial, at any stage')

  console.log(`\n${passed} account check regressions passed.`)
})().catch(e => { console.error('FAIL', e.message); process.exit(1) })
