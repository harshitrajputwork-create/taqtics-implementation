// Store counts read each account with its tenant API key: key -> 15-minute token -> store CSV.
const assert = require('node:assert/strict')
const { parseApiKeys, fetchCounts, countStores, financeSummary } = require('../scripts/store-counts.cjs')

let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

;(async () => {
  assert.deepEqual(parseApiKeys(''), {})
  assert.deepEqual(parseApiKeys('{"Besta":"k1","mjbhr":{"key":"k2"},"bad sub":"x","empty":""}'), { besta: 'k1', mjbhr: 'k2' })
  assert.throws(() => parseApiKeys('not json'), /not valid JSON/)
  assert.throws(() => parseApiKeys('["a"]'), /JSON object/)
  pass('TAQTICS_API_KEYS takes plain keys or {key} objects, by subdomain')

  const calls = []
  const csv = '"storeName","Store-Status"\n"besta- Head Office","Functional"\n"Mall","Functional"\n"Street","Non-Functional"\n'
  global.fetch = async (url, init = {}) => {
    calls.push({ url, init })
    if (url.endsWith('/auth/api-key/token')) {
      return init.headers['X-API-Key'] === 'good'
        ? new Response(JSON.stringify({ token: 'tok', expiresIn: 900 }), { status: 200 })
        : new Response(JSON.stringify({ message: 'Invalid API Key' }), { status: 401 })
    }
    return new Response(csv, { status: 200 })
  }
  assert.deepEqual(await fetchCounts('besta', 'good'), { total: 2, functional: 1, nonFunctional: 1 })
  const [token, list] = calls
  assert.equal(token.url, 'https://besta.taqtics.co/api/v1/internal/auth/api-key/token')
  assert.equal(token.init.method, 'POST')
  assert.equal(token.init.headers.subdomain, 'besta')
  assert.equal(list.url, 'https://besta.taqtics.co/api/v1/internal/stores/csv/download')
  assert.equal(list.init.headers['access-token'], 'tok')
  assert.equal(list.init.headers.subdomain, 'besta')
  assert.ok(!calls.some(c => c.url.endsWith('/auth/login')), 'the retired password sign-in is never called')
  pass('the key is swapped for a token, which reads the store list; Head Office is not counted')

  await assert.rejects(fetchCounts('besta', 'old'), /API key rejected/)
  await assert.rejects(fetchCounts('besta', undefined), /no API key/)
  pass('a missing or rejected key says so in plain words')

  const mail = financeSummary([
    { name: 'Besta', is_handed_over: true, go_live: null, functional: 1, non_functional: 1, total: 2 },
    { name: 'Du Jour', is_handed_over: true, go_live: null, functional: null, non_functional: null, total: null },
  ], '2026-12-15', { 'Du Jour': 'dujour: no API key' })
  assert.match(mail.subject, /1 accounts, 1 functional stores/)
  assert.match(mail.text, /Not recorded: Du Jour \(dujour: no API key\)/)
  assert.doesNotMatch(mail.text, /Operations group/)
  pass('the finance email says why each account was not recorded')

  assert.deepEqual(countStores(csv, 'besta'), { total: 2, functional: 1, nonFunctional: 1 })

  // ---------------------------------------------------------------- operations portal
  const ops = require('../scripts/store-counts.cjs')
  assert.deepEqual(ops.opsClusters({}), ['operation1', 'operation2', 'operation5'])
  assert.deepEqual(ops.opsClusters({ OPS_PORTAL_CLUSTERS: 'Operation2' }), ['operation2'])
  assert.throws(() => ops.opsClusters({ OPS_PORTAL_CLUSTERS: 'evil.example.com' }), /OPS_PORTAL_CLUSTERS/)
  assert.equal(ops.opsCredentials({ OPS_PORTAL_EMAIL: 'a@taqtics.co' }), null, 'both email and password are needed')
  pass('the portal sign-in comes from two settings; clusters are only operation1, 2 or 5')

  const day = '2026-12-15'
  const status = [
    { storeName: 'Mall', storeStatus: [{ date: '2026-12-14T00:00:00.000Z', status: 'Functional' }, { date: '2026-12-15T00:00:00.000Z', status: 'Functional' }] },
    { storeName: 'Street', storeStatus: [{ date: '2026-12-15T00:00:00.000Z', status: 'Non-Functional' }] },
    { storeName: 'Closed', storeStatus: [{ date: '2026-12-14T00:00:00.000Z', status: 'Functional' }] },
    { storeName: 'besta- Head Office', storeStatus: [{ date: '2026-12-15T00:00:00.000Z', status: 'Functional' }] },
  ]
  assert.deepEqual(ops.countStoreStatus(status, 'besta', day), { total: 2, functional: 1, nonFunctional: 1 })
  assert.equal(ops.countStoreStatus(status, 'besta', '2026-12-16'), null, 'a day the portal has not filled yet is not counted as zero')
  pass('counts are for that exact day; a store with no status was not there; Head Office is left out')

  const at = (d, s) => ({ date: `${d}T00:00:00.000Z`, status: s })
  const history = [
    { storeName: 'Mall', storeStatus: [at('2026-12-01', 'Functional'), at('2026-12-02', 'Functional'), at('2026-12-03', 'Non-Functional')] },
    { storeName: 'New', storeStatus: [at('2026-12-03', 'Functional')] },
    { storeName: 'Gone', storeStatus: [at('2026-12-01', 'Functional')] },
    { storeName: 'Twin', storeStatus: [at('2026-12-01', 'Functional'), at('2026-12-02', 'Functional'), at('2026-12-03', 'Functional')] },
    { storeName: 'Twin', storeStatus: [at('2026-12-03', 'Non-Functional')] },
    { storeName: ' ', storeStatus: [at('2026-12-02', 'Functional'), at('2026-12-03', 'Functional')] },
    { storeName: 'besta- Head Office', storeStatus: [at('2026-12-01', 'Functional'), at('2026-12-02', 'Functional'), at('2026-12-03', 'Functional')] },
  ]
  assert.deepEqual(ops.storeChanges(history, 'besta'), [
    { date: '2026-12-02', name: 'Gone', change: 'removed', stores: 1 },
    { date: '2026-12-02', name: 'Store with no name', change: 'added_functional', stores: 1 },
    { date: '2026-12-03', name: 'Mall', change: 'to_non_functional', stores: 1 },
    { date: '2026-12-03', name: 'New', change: 'added_functional', stores: 1 },
    { date: '2026-12-03', name: 'Twin', change: 'added_non_functional', stores: 1 },
  ])
  assert.deepEqual(ops.storeList(history, 'besta', '2026-12-03').map(s => `${s.name}:${s.status}`), ['Mall:non_functional', 'New:functional', 'Store with no name:functional', 'Twin:functional', 'Twin:non_functional'])
  // A day the portal skipped is not read as every store deleted: the change is dated the next day it has.
  const gap = [{ storeName: 'A', storeStatus: [at('2026-12-01', 'Functional'), at('2026-12-04', 'Functional')] }, { storeName: 'B', storeStatus: [at('2026-12-04', 'Functional')] }]
  assert.deepEqual(ops.storeChanges(gap, 'x'), [{ date: '2026-12-04', name: 'B', change: 'added_functional', stores: 1 }])
  // Two stores with one name: one deleted and the other switched.
  const pair = [{ storeName: 'Kiosk', storeStatus: [at('2026-12-01', 'Functional'), at('2026-12-02', 'Non-Functional')] }, { storeName: 'Kiosk', storeStatus: [at('2026-12-01', 'Functional')] }]
  assert.deepEqual(ops.storeChanges(pair, 'x'), [{ date: '2026-12-02', name: 'Kiosk', change: 'removed', stores: 1 }, { date: '2026-12-02', name: 'Kiosk', change: 'to_non_functional', stores: 1 }])
  // The portal can list a store twice on one day (seen live on ~50 tenants): read once, like the counts, so a day
  // with one entry is not read as half the stores deleted.
  const doubled = [{ storeName: 'A', storeStatus: [at('2026-12-01', 'Functional'), at('2026-12-01', 'Functional'), at('2026-12-02', 'Functional'), at('2026-12-03', 'Functional'), at('2026-12-03', 'Functional')] }]
  assert.deepEqual(ops.storeChanges(doubled, 'x'), [], 'one store listed twice some days is no change')
  assert.deepEqual(ops.storeList(doubled, 'x', '2026-12-03'), [{ name: 'A', status: 'functional' }])
  assert.deepEqual(ops.countStoreStatus(doubled, 'x', '2026-12-03'), { total: 1, functional: 1, nonFunctional: 0 }, 'the list and the count agree')
  // Every store deleted is still a change: the Head Office keeps the day.
  const emptied = [{ storeName: 'A', storeStatus: [at('2026-12-01', 'Functional')] }, { storeName: 'x- Head Office', storeStatus: [at('2026-12-01', 'Functional'), at('2026-12-02', 'Functional')] }]
  assert.deepEqual(ops.storeChanges(emptied, 'x'), [{ date: '2026-12-02', name: 'A', change: 'removed', stores: 1 }])
  pass('store changes: added, deleted and switched by name and day; skipped days and shared names are handled; Head Office is left out')

  const seen = []
  let signIns = 0
  global.fetch = async (url, init = {}) => {
    const u = new URL(url)
    seen.push({ url: u, init })
    if (u.pathname.endsWith('/operations/login')) {
      signIns++
      const body = JSON.parse(init.body)
      return body.password === 'right' ? new Response(JSON.stringify({ token: `t-${u.hostname}`, user: { _id: 'u1', userName: 'Ops' } }), { status: 200 }) : new Response('{}', { status: 401 })
    }
    assert.equal(init.headers['access-token'], `t-${u.hostname}`, 'each cluster uses its own token')
    if (u.pathname.endsWith('/tenant-stats')) return new Response(JSON.stringify({ data: u.hostname.startsWith('operation2') ? [{ companyId: 'besta' }] : [{ companyId: 'other' }] }), { status: 200 })
    if (u.pathname.endsWith('/tenant-store-status')) {
      assert.equal(u.searchParams.get('companyId'), 'besta'); assert.equal(u.searchParams.get('endDate'), day); assert.equal(u.searchParams.get('startDate'), '2026-11-11', '35 days up to the day, so the changes since the last count are all there')
      return new Response(JSON.stringify({ data: status }), { status: 200 })
    }
    return new Response('{}', { status: 404 })
  }
  const dir = ops.opsDirectory({ email: 'ops@taqtics.co', password: 'right' }, day)
  const n = await ops.readCounts(dir, { operations_group: 'Operation 2' }, 'besta', undefined, day)
  assert.deepEqual(n, { total: 2, functional: 1, nonFunctional: 1, source: 'operation2' })
  assert.equal(signIns, 1, 'the operations group points straight at the right cluster')
  await ops.readCounts(dir, { operations_group: null }, 'besta', undefined, day)
  assert.equal(signIns, 2, 'without a group the clusters are searched in order (operation1, then the already-open operation2), stopping at the tenant')
  assert.ok(seen.every(c => c.url.hostname.endsWith('.taqtics.co') && c.url.protocol === 'https:'), 'only taqtics.co over https')
  assert.ok(!seen.some(c => String(c.url).includes('right')), 'the password is never in an address')
  pass('one sign-in per cluster finds the tenant and reads its stores; the group is tried first')

  await assert.rejects(ops.readCounts(dir, { operations_group: null }, 'nobody', undefined, day), /not found on the operations portal, and no API key/)
  const wrong = ops.opsDirectory({ email: 'ops@taqtics.co', password: 'wrong' }, day, ['operation2'])
  await assert.rejects(ops.readCounts(wrong, { operations_group: 'Operation 2' }, 'besta', undefined, day), /operation2 sign-in rejected/)
  pass('a tenant that is nowhere, or a wrong password, says so in plain words')

  // Every tenant is recorded for the CSM workspace; already-recorded ones are skipped; nothing is emailed.
  const queries = []
  let changesTable = false
  const db = { query: async (sql, params) => { queries.push({ sql, params }); return { rows: sql.includes('FROM public.ops_tenant_counts') ? [{ cluster: 'operation1', tenant: 'other' }] : sql.includes('to_regclass') ? [{ ok: changesTable }] : [] } } }
  process.env.OPS_PORTAL_CLUSTERS = 'operation1,operation2'
  global.fetch = async (url, init = {}) => {
    const u = new URL(url)
    if (u.pathname.endsWith('/operations/login')) return new Response(JSON.stringify({ token: `t-${u.hostname}`, user: { _id: 'u1' } }), { status: 200 })
    if (u.pathname.endsWith('/tenant-stats')) return new Response(JSON.stringify({ data: u.hostname.startsWith('operation2') ? [{ companyId: 'besta' }, { companyId: 'gone' }] : [{ companyId: 'other' }] }), { status: 200 })
    if (u.searchParams.get('companyId') === 'gone') return new Response('{}', { status: 400 })
    return new Response(JSON.stringify({ data: status }), { status: 200 })
  }
  await ops.recordAllTenants(db, ops.opsDirectory({ email: 'ops@taqtics.co', password: 'right' }, day, ['operation1', 'operation2']), day)
  const inserts = queries.filter(q => q.sql.includes('INSERT INTO public.ops_tenant_counts'))
  assert.deepEqual(inserts.map(q => q.params), [['operation2', 'besta', day, 1, 1, 2]], 'only the tenant not yet recorded, with its counts (no store names before the store-changes SQL)')
  assert.ok(!queries.some(q => q.sql.includes('ops_store_changes (')), 'no store changes before the store-changes SQL')
  queries.length = 0; changesTable = true
  await ops.recordAllTenants(db, ops.opsDirectory({ email: 'ops@taqtics.co', password: 'right' }, day, ['operation1', 'operation2']), day)
  const withNames = queries.find(q => q.sql.includes('INSERT INTO public.ops_tenant_counts'))
  assert.deepEqual(JSON.parse(withNames.params[6]), [{ name: 'Mall', status: 'functional' }, { name: 'Street', status: 'non_functional' }], 'the day\'s stores by name go with the count')
  const saved = queries.find(q => q.sql.includes('INSERT INTO public.ops_store_changes'))
  assert.match(saved.sql, /ON CONFLICT \(cluster, tenant, change_date, store_name, change\) DO NOTHING/, 'a change read again is saved once')
  assert.deepEqual(saved.params.slice(0, 5), ['operation2', 'besta', [day, day], ['Closed', 'Street'], ['removed', 'added_non_functional']])
  const run = queries.find(q => q.sql.includes('system_runs'))
  assert.equal(run.params[0], 'ops-tenant-counts'); assert.match(run.params[2], /2 of 3 portal tenants recorded/)
  assert.ok(!process.exitCode, 'one tenant the portal refuses does not fail the job')
  delete process.env.OPS_PORTAL_CLUSTERS
  assert.match(require('node:fs').readFileSync('.github/workflows/store-counts.yml', 'utf8'), /SEND_FINANCE_EMAIL: \$\{\{ github\.event\.schedule == '30 6 1,15 \* \*' \|\| inputs\.send_finance_email \}\}/, 'the Implementation finance email still goes at noon on the 1st and 15th')
  pass('every portal tenant is recorded for the workspace; the Implementation finance email is unchanged')

  const env = {}
  const tmp = require('node:path').join(require('node:os').tmpdir(), `ops-${process.pid}.env`)
  require('node:fs').writeFileSync(tmp, '# comment\nOPS_PORTAL_EMAIL = "x@taqtics.co"\nOPS_PORTAL_PASSWORD=\nOPS_PORTAL_CLUSTERS=operation2\n')
  ops.loadLocalEnv(tmp, env); require('node:fs').unlinkSync(tmp)
  assert.deepEqual(env, { OPS_PORTAL_EMAIL: 'x@taqtics.co', OPS_PORTAL_CLUSTERS: 'operation2' }, 'blank values are not set')
  const fs = require('node:fs')
  assert.match(fs.readFileSync('.gitignore', 'utf8'), /^ops-portal\.local\.env$/m, 'the local sign-in file is never committed')
  assert.doesNotMatch(fs.readFileSync('ops-portal.local.env.example', 'utf8'), /^OPS_PORTAL_PASSWORD=\S/m, 'the example has no password')
  const wf = fs.readFileSync('.github/workflows/store-counts.yml', 'utf8')
  assert.match(wf, /OPS_PORTAL_PASSWORD: \$\{\{ secrets\.OPS_PORTAL_PASSWORD \}\}/)
  assert.match(wf, /cron: '30 0 2,16 \* \*'/)
  pass('the sign-in lives in a git-ignored local file or GitHub secrets only')

  const fills = []
  await ops.fillMonthlyCounts({ query: async (sql, params) => { fills.push({ sql, params }); return { rows: [{ n: 3 }] } } }, '2027-01-15')
  assert.equal(fills.length, 1); assert.match(fills[0].sql, /csm_fill_counts_from_portal/); assert.deepEqual(fills[0].params, ['2027-01-01'], 'fills the snapshot day\'s month')
  await ops.fillMonthlyCounts({ query: async () => { throw new Error('function does not exist') } }, '2027-01-15')
  assert.ok(!process.exitCode, 'a missing fill function never fails the job')
  assert.match(fs.readFileSync('scripts/store-counts.cjs', 'utf8'), /await recordAllTenants\(db, dir, date\); await fillMonthlyCounts\(db, date\)/, 'fills right after recording every tenant')
  assert.match(wf, /send_finance_email:[\s\S]*?default: false/, 'Fetch now (a run with no inputs) never emails finance')
  pass('monthly counts are filled from the portal after each fetch; Fetch now sends no email')
  console.log(`\n${passed} store count checks passed.`)
})().catch(e => { console.error('FAIL', e.message); process.exit(1) })
