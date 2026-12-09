// Converting a free trial never needs a COF: "Create without COF" makes the account and marks the trial converted.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

// A tiny stand-in for the Supabase query builder: records each call and answers from `reply`.
function client(log, reply) {
  return {
    from(table) {
      const q = { table, calls: [] }
      const chain = new Proxy({}, {
        get(_t, prop) {
          if (prop === 'then') return (ok, bad) => Promise.resolve(reply(q)).then(ok, bad)
          return (...args) => { q.calls.push([prop, ...args]); if (prop === 'insert' || prop === 'update') log.push(q); return chain }
        },
      })
      return chain
    },
  }
}

;(async () => {
  const writes = [], adminWrites = [], logged = []
  const TRIAL = 't-1', CLIENT = 'c-1'
  let converted = null
  const user = client(writes, q => {
    if (q.table === 'trial_accounts') return { data: { converted_client_id: converted }, error: null }
    if (q.table === 'clients') return { data: { id: CLIENT }, error: null }
    return { data: null, error: null }
  })
  const admin = client(adminWrites, () => ({ data: [{ id: TRIAL }], error: null }))
  const { createAccountAction } = loadTs('src/app/(app)/clients/account-actions.ts', {
    'next/cache': { revalidatePath: () => {} },
    '@/lib/mutations': {
      requireMutation: async () => ({ supabase: user, user: { id: 'u-1' }, role: 'member' }),
      requireClientOwner: async () => {}, requireEligibleOwner: async () => {},
      requireSaved: r => { if (r.error) throw new Error(r.error.message); return r.data },
      actionError: e => ({ error: e.message }), logAction: async (_s, _c, action) => { logged.push(action) },
    },
    '@/lib/supabase/admin': { createAdminClient: () => admin },
    '@/lib/email': { sendEmail: async () => true, FINANCE_EMAIL: 'f@x', APP_URL: 'https://x' },
    './[id]/actions': { setRolloutDateAction: async () => ({}) },
  })

  const made = await createAccountAction({ name: 'Acme Retail', fromTrial: TRIAL })
  assert.deepEqual(made, { id: CLIENT })
  assert.equal(writes.filter(w => w.table === 'clients').length, 1, 'the account is created with no COF')
  const link = adminWrites.find(w => w.table === 'trial_accounts')
  assert.ok(link, 'the trial is updated')
  assert.deepEqual(link.calls.find(c => c[0] === 'update')[1], { status: 'Converted', converted_client_id: CLIENT })
  assert.ok(link.calls.some(c => c[0] === 'eq' && c[1] === 'id' && c[2] === TRIAL))
  assert.ok(link.calls.some(c => c[0] === 'is' && c[1] === 'converted_client_id' && c[2] === null), 'never relinks a converted trial')
  assert.ok(logged.includes('converted from the free trial'))
  pass('Create without COF from a trial creates the account and marks the trial converted')

  converted = 'c-existing'; writes.length = 0; adminWrites.length = 0
  assert.deepEqual(await createAccountAction({ name: 'Acme Retail', fromTrial: TRIAL }), { id: 'c-existing' })
  assert.equal(writes.length + adminWrites.length, 0, 'no second client for an already converted trial')
  pass('a trial converted already opens its client instead of making a duplicate')

  converted = null; writes.length = 0; adminWrites.length = 0
  assert.deepEqual(await createAccountAction({ name: 'Walk-in Co' }), { id: CLIENT })
  assert.equal(adminWrites.length, 0, 'no trial, nothing linked')
  pass('without a trial it is the plain no-COF account, as before')

  const root = path.resolve(__dirname, '..')
  const form = fs.readFileSync(path.join(root, 'src/app/(app)/clients/new/ClientCreateForm.tsx'), 'utf8')
  assert.match(form, />Create without COF</)
  assert.match(form, /<AddAccountPanel standalone[^\n]*fromTrial=\{fromTrial\}/)
  const panel = fs.readFileSync(path.join(root, 'src/app/(app)/dashboard/AddAccountPanel.tsx'), 'utf8')
  assert.match(panel, /fromTrial: fromTrial \|\| null/)
  pass('the New client page offers Create without COF, carrying the trial')

  console.log(`\n${passed} trial conversion checks passed.`)
})().catch(e => { console.error('FAIL', e.message); process.exit(1) })
