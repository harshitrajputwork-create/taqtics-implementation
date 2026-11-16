const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
let passed = 0
let failed = 0
const queue = []
function test(name, fn) { queue.push([name, fn]) }
function loadTs(relative, overrides = {}, cache = new Map()) {
  const file = path.resolve(root, relative)
  if (cache.has(file)) return cache.get(file).exports
  const module = { exports: {} }; cache.set(file, module)
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const localRequire = (name) => {
    if (name in overrides) return overrides[name]
    if (name === 'server-only') return {}
    if (name.startsWith('@/') || name.startsWith('.')) {
      let dep = name.startsWith('@/') ? path.join(root, 'src', name.slice(2)) : path.resolve(path.dirname(file), name)
      if (!path.extname(dep)) dep += '.ts'
      return loadTs(path.relative(root, dep), overrides, cache)
    }
    return require(name)
  }
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename: file })(localRequire, module, module.exports)
  return module.exports
}

const f = loadTs('src/lib/hubspot-format.ts')
test('names normalise company suffixes and punctuation', () => {
  assert.equal(f.normalizeCompanyName('Sahrudya Hospitality Pvt. Ltd.'), 'sahrudya hospitality')
  assert.equal(f.normalizeCompanyName('Family Food Centre W.L.L'), 'family food centre')
  assert.equal(f.normalizeCompanyName('Barns & Co'), 'barns and')
})
test('auto-match links only one clear deal', () => {
  const deals = [{ id: '1', name: 'Sahrudya Hospitality Pvt Ltd' }, { id: '2', name: 'FnF Kerala' }, { id: '3', name: 'FnF Expansion' }, { id: '4', name: 'Quickmart Kenya - Renewal' }]
  assert.equal(f.autoMatchDeal('Sahrudya Hospitality', deals, []), '1')
  assert.equal(f.autoMatchDeal('FnF', deals, []), null)
  assert.equal(f.autoMatchDeal('Quickmart Kenya', deals, []), '4')
  assert.equal(f.autoMatchDeal('Sahrudya Hospitality', deals, ['1']), null)
  assert.equal(f.autoMatchDeal('Sahrudya', deals, []), '1')
})
test('note body names team, kind and author and escapes the text', () => {
  const base = { content: 'Store list <pending>\nCall Tue', note_team: 'impl', note_kind: 'call', is_blocker: true, spoke_with: 'Ravi', deadline: '2026-11-20', author_name: 'Lakshmi Sharma' }
  assert.equal(f.hubspotNoteBody(base), 'IMPL · Call · by Lakshmi Sharma<br>Blocker<br>Store list &lt;pending&gt;<br>Call Tue<br>Spoke with: Ravi<br>Follow up: 20 Nov 2026')
  assert.equal(f.hubspotNoteBody({ ...base, note_team: null, note_kind: null, is_blocker: false, spoke_with: null, deadline: null, author_name: null, content: 'x' }), 'Note · by Someone<br>x')
})
test('HubSpot HTML becomes inert plain text', () => {
  assert.equal(f.htmlToText('<p>Hi&nbsp;<b>Ravi</b> &amp; team</p><script>alert(1)</script><img src=x onerror=alert(2)>'), 'Hi Ravi & team')
  assert.equal(f.htmlToText('a'.repeat(305)).length, 301)
  assert.equal(f.htmlToText('a&#99999999;b&#x110000;c&#9999999999999999999999;d'), 'a b c d')
})
test('activities merge without duplicates or our own notes, newest first, capped', () => {
  const a = (id, at) => ({ id, type: 'note', at, ownerId: null, title: '', preview: '', full: '' })
  const r = f.mergeActivities([[a('1', '2026-11-01'), a('2', '2026-11-03')], [a('2', '2026-11-03'), a('3', '2026-11-02')]], ['3'], 1)
  assert.deepEqual(r.items.map(x => x.id), ['2']); assert.equal(r.more, true)
  const lists = [[a('1', '2026-11-01'), a('2', '2026-11-03')], [a('2', '2026-11-03'), a('3', '2026-11-02')]]
  assert.deepEqual(f.mergeActivities(lists, [], 3).items.map(x => x.id), ['2', '3', '1'])
  assert.deepEqual(f.mergeActivities(lists, ['3'], 3).items.map(x => x.id), ['2', '1'])
  assert.equal(f.mergeActivities(lists, [], 3).more, false)
  assert.equal(f.mergeActivities(lists, [], 2).more, true)
})

test('column sort orders numbers, dates and text either way and keeps blanks last', () => {
  const { compareSortValues: cmp } = loadTs('src/lib/column-filters.ts')
  const sortBy = (vals, dir) => [...vals].sort((a, b) => cmp(a, b, dir))
  assert.deepEqual(sortBy([20, null, 2, 6], 1), [2, 6, 20, null])
  assert.deepEqual(sortBy([20, null, 2, 6], -1), [20, 6, 2, null])
  assert.deepEqual(sortBy(['2026-11-04', '2026-09-01', null, '2026-10-27'], 1), ['2026-09-01', '2026-10-27', '2026-11-04', null])
  assert.deepEqual(sortBy(['falahaar', 'Besta', 'adidas VN', undefined], 1), ['adidas VN', 'Besta', 'falahaar', undefined])
  assert.deepEqual(sortBy(['Store 10', 'Store 9'], 1), ['Store 9', 'Store 10'])
})

test('a note being sent says so; only an old unsent note says not sent', () => {
  const now = new Date('2026-11-16T08:30:00Z')
  assert.equal(f.hubspotNoteLabel({ hubspot_note_id: '545', created_at: '2026-11-16T08:00:00Z' }, now), 'In HubSpot')
  assert.equal(f.hubspotNoteLabel({ hubspot_note_id: null, created_at: '2026-11-16T08:29:10Z' }, now), 'Sending to HubSpot…')
  assert.equal(f.hubspotNoteLabel({ hubspot_note_id: null, created_at: '2026-11-16T08:27:00Z' }, now), 'Not sent to HubSpot')
})

const loadHs = () => loadTs('src/lib/hubspot.ts', { react: { cache: fn => fn } })
test('without a token HubSpot reports not connected and sends nothing', async () => {
  delete process.env.HUBSPOT_ACCESS_TOKEN; let called = 0; globalThis.fetch = async () => { called++ }
  const hs = loadHs()
  assert.equal(hs.hubspotConfigured(), false)
  await assert.rejects(hs.searchDeals('FnF'), /not connected/); assert.equal(called, 0)
})
test('a pushed note goes to the deal and its company with the original time', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; let sent
  globalThis.fetch = async (url, init) => { sent = { url, init }; return new Response(JSON.stringify({ id: '991' }), { status: 201 }) }
  const hs = loadHs()
  assert.equal(await hs.createNote({ dealId: '55', companyIds: ['77'], body: 'x', at: '2026-11-16T05:00:00.000Z' }), '991')
  const body = JSON.parse(sent.init.body)
  assert.equal(sent.url, 'https://api.hubapi.com/crm/v3/objects/notes'); assert.equal(sent.init.headers.Authorization, 'Bearer test')
  assert.equal(body.properties.hs_timestamp, '2026-11-16T05:00:00.000Z')
  assert.deepEqual(body.associations.map(a => [a.to.id, a.types[0].associationTypeId]), [['55', 214], ['77', 190]])
})
test('deleting a HubSpot note that is already gone counts as deleted', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; globalThis.fetch = async () => new Response('', { status: 404 })
  await loadHs().deleteNote('991')
})
test('a failing HubSpot call throws an error carrying the status', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; globalThis.fetch = async () => new Response('{}', { status: 429 })
  await assert.rejects(loadHs().listOwners(), e => e.status === 429)
})
test('activities batch filter groups by five and map to ISO time and plain text', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; const bodies = []
  globalThis.fetch = async (url, init) => {
    const b = JSON.parse(init.body); bodies.push([url, b])
    const results = url.endsWith('/notes/search') && bodies.length === 1
      ? [{ id: '9', properties: { hs_note_body: '<p>Hi &amp; bye</p>', hs_timestamp: '2026-11-01T10:00:00Z', hubspot_owner_id: '4' } }] : []
    return new Response(JSON.stringify({ results }), { status: 200 })
  }
  const { items } = await loadHs().listActivities('1', ['2', '3', '4'], ['5', '6'])
  const notes = bodies.filter(([u]) => u.endsWith('/notes/search'))
  assert.deepEqual(notes.map(([, b]) => b.filterGroups.length), [5, 1]); assert.equal(bodies.length, 10)
  assert.deepEqual(notes[0][1].filterGroups[0].filters[0], { propertyName: 'associations.deal', operator: 'EQ', value: '1' })
  assert.deepEqual(items.map(i => [i.id, i.type, i.at, i.ownerId, i.preview]), [['9', 'note', '2026-11-01T10:00:00.000Z', '4', 'Hi & bye']])
})

test('a network failure or timeout surfaces as HubspotError status 0 without the token', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'secret-token'
  for (const err of [new TypeError('fetch failed'), Object.assign(new Error('t'), { name: 'AbortError' })]) {
    globalThis.fetch = async () => { throw err }
    await assert.rejects(loadHs().listOwners(), e => e.status === 0 && e.message === 'Could not reach HubSpot.' && !e.message.includes('secret'))
  }
})
test('a deal is created with its company as primary (5) and contacts as 3', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; let body
  globalThis.fetch = async (url, init) => { body = JSON.parse(init.body); return new Response(JSON.stringify({ id: '8' }), { status: 201 }) }
  assert.equal(await loadHs().createDeal({ name: 'D', pipelineId: 'p', stageId: 's', amount: null, ownerId: null, companyId: '7', contactIds: ['1', '2'] }), '8')
  assert.deepEqual(body.associations.map(a => [a.to.id, a.types[0].associationTypeId]), [['7', 5], ['1', 3], ['2', 3]])
})
test('activity reads are bounded, sequential and survive one failing kind', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; const seen = []; let active = 0, overlap = false
  globalThis.fetch = async (url, init) => {
    active++; if (active > 1) overlap = true; await new Promise(r => setTimeout(r, 1)); active--
    const b = JSON.parse(init.body); seen.push([url, b.filterGroups.length])
    if (url.includes('/emails/')) return new Response('{}', { status: 429 })
    return new Response(JSON.stringify({ results: url.includes('/notes/') ? [{ id: '1', properties: { hs_timestamp: '2026-11-01T00:00:00Z' } }] : [] }), { status: 200 })
  }
  const ids = n => Array.from({ length: n }, (_, i) => String(i))
  const { items, failedKinds } = await loadHs().listActivities('d', ids(10), ids(30))
  assert.deepEqual(failedKinds, ['emails'])
  assert.equal(overlap, false); assert.deepEqual([...new Set(items.map(i => i.id))], ['1']); assert.ok(items.every(i => i.type === 'note'))
  for (const kind of ['notes', 'calls']) assert.equal(seen.filter(([u]) => u.includes('/' + kind + '/')).reduce((n, [, g]) => n + g, 0), 24)
  globalThis.fetch = async () => new Response('{}', { status: 429 })
  await assert.rejects(loadHs().listActivities('d', [], []), e => e.status === 429)
})
test('deal searches fetch the pipelines once for all results', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; let calls = 0
  globalThis.fetch = async url => {
    calls++
    if (url.includes('/pipelines/')) return new Response(JSON.stringify({ results: [{ id: 'p', label: 'Sales', stages: [{ id: 's', label: 'Won' }] }] }), { status: 200 })
    const o = id => ({ id, properties: { dealname: 'D' + id, pipeline: 'p', dealstage: 's' } })
    return new Response(JSON.stringify({ results: [o('1'), o('2'), o('3')] }), { status: 200 })
  }
  const r = await loadHs().searchDeals('x')
  assert.equal(calls, 2); assert.deepEqual(r.map(d => d.stageLabel), ['Won', 'Won', 'Won'])
})

test('own pushed notes cannot hide others: notes follow next pages until 100 are not ours, and more is set', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; const afters = []
  const note = id => ({ id, properties: { hs_timestamp: '2026-11-01T00:00:00Z' } })
  const own = Array.from({ length: 100 }, (_, i) => 'own' + i)
  globalThis.fetch = async (url, init) => {
    const b = JSON.parse(init.body)
    if (!url.includes('/notes/')) return new Response(JSON.stringify({ results: [] }), { status: 200 })
    afters.push(b.after ?? null)
    if (!b.after) return new Response(JSON.stringify({ results: own.map(note), paging: { next: { after: 'p2' } } }), { status: 200 })
    return new Response(JSON.stringify({ results: Array.from({ length: 100 }, (_, i) => note('theirs' + i)), paging: { next: { after: 'p3' } } }), { status: 200 })
  }
  const r = await loadHs().listActivities('d', [], [], own)
  assert.deepEqual(afters, [null, 'p2']); assert.ok(r.items.some(i => i.id === 'theirs0')); assert.equal(r.more, true)
  afters.length = 0 // never more than 3 extra pages
  globalThis.fetch = async (url, init) => { const b = JSON.parse(init.body); const n = url.includes('/notes/'); if (n) afters.push(b.after ?? null); return new Response(JSON.stringify({ results: n ? [note('own0')] : [], paging: n ? { next: { after: 'x' } } : undefined }), { status: 200 }) }
  assert.equal((await loadHs().listActivities('d', [], [], ['own0'])).more, true); assert.equal(afters.length, 4)
})
test('a notes search with no next page leaves more false and untitled notes get no title', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'
  globalThis.fetch = async url => new Response(JSON.stringify({ results: url.includes('/notes/') ? [{ id: '1', properties: { hs_note_body: 'x', hs_timestamp: '2026-11-01T00:00:00Z' } }] : [] }), { status: 200 })
  const r = await loadHs().listActivities('d', [], [])
  assert.equal(r.more, false); assert.deepEqual(r.failedKinds, []); assert.equal(r.items[0].title, '')
})
test('pipelines failing does not break getDeal or searchDeals', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'
  globalThis.fetch = async url => {
    if (url.includes('/pipelines/')) return new Response('{}', { status: 403 })
    if (url.includes('/associations/')) return new Response(JSON.stringify({ results: [{ toObjectId: 77 }] }), { status: 200 })
    if (url.includes('/search')) return new Response(JSON.stringify({ results: [{ id: '1', properties: { dealname: 'D', pipeline: 'p', dealstage: 's' } }] }), { status: 200 })
    return new Response(JSON.stringify({ id: '1', properties: { dealname: 'D', pipeline: 'p', dealstage: 's' } }), { status: 200 })
  }
  const d = await loadHs().getDeal('1'); assert.deepEqual(d.companyIds, ['77']); assert.equal(d.stageLabel, null)
  assert.equal((await loadHs().searchDeals('x'))[0].pipelineLabel, null)
})

// ── Note sync ──
let seq = 0, createNoteIds = false, ats = [], rows, created, hubspotFails, configured, dealId, afterCreate, deletedInHs = []
const ago = ms => new Date(Date.now() - ms).toISOString()
function fakeAdmin() {
  const builder = (table) => {
    const f = []; let patch = null; let max = Infinity
    const b = {
      select() { return b }, update(p) { patch = p; return b },
      eq(k, v) { f.push(r => r[k] === v); return b }, is(k, v) { f.push(r => r[k] === v); return b },
      or(expr) { const ts = expr.split('.lt.')[1]; f.push(r => r.hubspot_sending_at == null || r.hubspot_sending_at < ts); return b },
      order() { return b }, limit(n) { max = n; return b }, maybeSingle() { return b },
      then(res, rej) {
        let out
        if (table !== 'client_notes') out = { data: { hubspot_deal_id: dealId }, error: null }
        else {
          const hit = Object.values(rows).filter(r => f.every(fn => fn(r)))
          if (patch) { hit.forEach(r => Object.assign(r, patch)); out = { data: hit.map(r => ({ id: r.id })), error: null } }
          else out = { data: hit.slice(0, max).map(r => ({ ...r })), error: null }
        }
        return Promise.resolve(out).then(res, rej)
      },
    }
    return b
  }
  return { from: builder }
}
const syncMod = () => loadTs('src/lib/hubspot-sync.ts', {
  '@/lib/supabase/admin': { createAdminClient: fakeAdmin },
  '@/lib/hubspot': {
    hubspotConfigured: () => configured,
    getDeal: async () => ({ companyIds: ['c1'], contactIds: [] }),
    createNote: async ({ body, at }) => { created.push(body); ats.push(at); if (hubspotFails && body.includes('n4')) throw new Error('boom'); const id = createNoteIds ? 'hs-' + ++seq : 'hs-' + body.match(/n\d/)[0]; if (afterCreate) afterCreate(); return id },
    deleteNote: async id => { deletedInHs.push(id); if (id === 'bad') throw new Error('x') },
  },
})
const mkNote = (id, over = {}) => ({ id, content: id, note_team: 'sales', note_kind: 'note', is_blocker: false, spoke_with: null, deadline: null, author_name: 'A', created_at: '2026-11-01T00:00:00Z', is_personal: false, trial_account_id: 't1', hubspot_note_id: null, hubspot_sending_at: null, ...over })
const resetSync = () => {
  rows = { n1: mkNote('n1'), n2: mkNote('n2', { is_personal: true }), n3: mkNote('n3', { hubspot_sending_at: ago(30_000) }), n4: mkNote('n4') }
  created = []; ats = []; deletedInHs = []; afterCreate = null; hubspotFails = true; configured = true; dealId = '555'
}
test('push sends unsent team notes once, skips private and claimed ones, and survives failures', async () => {
  resetSync()
  const r = await syncMod().pushPendingNotes({ kind: 'trial', id: 't1' })
  assert.deepEqual(r, { sent: 1, failed: 1 })
  assert.equal(rows.n1.hubspot_note_id, 'hs-n1'); assert.equal(rows.n2.hubspot_note_id, null); assert.equal(rows.n3.hubspot_note_id, null)
  assert.equal(rows.n4.hubspot_note_id, null); assert.ok(rows.n4.hubspot_sending_at)
  assert.equal(created.length, 2)
})
test('a failed note is retried once its claim is two minutes old', async () => {
  rows.n4.hubspot_sending_at = ago(3 * 60_000); hubspotFails = false
  assert.deepEqual(await syncMod().pushPendingNotes({ kind: 'trial', id: 't1' }), { sent: 1, failed: 0 })
  assert.equal(rows.n4.hubspot_note_id, 'hs-n4'); assert.equal(rows.n4.hubspot_sending_at, null)
})
test('nothing is pushed while HubSpot is not connected or the account has no deal', async () => {
  resetSync(); configured = false
  assert.deepEqual(await syncMod().pushPendingNotes({ kind: 'trial', id: 't1' }), { sent: 0, failed: 0 })
  configured = true; dealId = null
  assert.deepEqual(await syncMod().pushPendingNotes({ kind: 'trial', id: 't1' }), { sent: 0, failed: 0 })
  assert.equal(created.length, 0)
})
test('a note with an unusable deadline fails alone and the rest still go', async () => {
  resetSync(); hubspotFails = false; rows.n1.deadline = 'not-a-date'
  assert.deepEqual(await syncMod().pushPendingNotes({ kind: 'trial', id: 't1' }), { sent: 1, failed: 1 })
})
test('a note deleted while it is being pushed has its new HubSpot copy removed and is not counted as sent', async () => {
  resetSync(); hubspotFails = false; rows = { n1: rows.n1 }; afterCreate = () => { delete rows.n1 }
  assert.deepEqual(await syncMod().pushPendingNotes({ kind: 'trial', id: 't1' }), { sent: 0, failed: 0 })
  assert.deepEqual(deletedInHs, ['hs-n1'])
})
test('push sends at most 20 notes per run and the next run continues', async () => {
  resetSync(); hubspotFails = false
  rows = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`n${i}`, mkNote(`n${i}`)]))
  createNoteIds = true
  assert.deepEqual(await syncMod().pushPendingNotes({ kind: 'trial', id: 't1' }), { sent: 20, failed: 0 })
  assert.equal(Object.values(rows).filter(r => !r.hubspot_note_id).length, 5)
  assert.deepEqual(await syncMod().pushPendingNotes({ kind: 'trial', id: 't1' }), { sent: 5, failed: 0 })
  createNoteIds = false
})
test('the HubSpot time is ISO Z even when Postgres gives +00:00 text', async () => {
  resetSync(); hubspotFails = false; rows = { n1: mkNote('n1', { created_at: '2026-11-01T05:06:07.123456+00:00' }) }
  await syncMod().pushPendingNotes({ kind: 'trial', id: 't1' })
  assert.deepEqual(ats, ['2026-11-01T05:06:07.123Z'])
})
test('a converted client inherits its trial deal through the rpc; no deal means no rpc', async () => {
  const calls = []; let trials = [{ id: 't1', hubspot_deal_id: null }, { id: 't2', hubspot_deal_id: '9' }]
  const sb = { from: () => { const q = { select: () => q, eq: () => q, then: (res, rej) => Promise.resolve({ data: trials }).then(res, rej) }; return q }, rpc: async (n, a) => (calls.push([n, a]), { error: null }) }
  const s = syncMod()
  assert.deepEqual(await s.inheritTrialDeal(sb, 'c1'), { trialId: 't1', dealId: '9' })
  assert.deepEqual(calls, [['set_hubspot_deal', { p_kind: 'client', p_id: 'c1', p_deal_id: '9' }]])
  trials = [{ id: 't1', hubspot_deal_id: null }]; calls.length = 0
  assert.deepEqual(await s.inheritTrialDeal(sb, 'c1'), { trialId: 't1', dealId: null }); assert.equal(calls.length, 0)
  trials = []; assert.deepEqual(await s.inheritTrialDeal(sb, 'c1'), { trialId: null, dealId: null })
})
test('deleting a copy: no id is fine, a failure or missing token reports false', async () => {
  resetSync(); const s = syncMod()
  assert.equal(await s.deleteHubspotNoteCopy(null), true)
  assert.equal(await s.deleteHubspotNoteCopy('ok'), true)
  assert.equal(await s.deleteHubspotNoteCopy('bad'), false)
  configured = false; assert.equal(await s.deleteHubspotNoteCopy('ok'), false)
})

// ---- server actions ----
{
let listArgs, actMore = false, actFailed = [], role, configured, db, rpcCalls, afterCalls, searchHits, dealFails, companiesCreated, hubspotDown, pushed, takenFails, contactsCreated, dealsCreated
function resetActions() {
  actMore = false; actFailed = []; listArgs = null;
  contactsCreated = 0; dealsCreated = []; takenFails = false; role = 'member'; configured = true; rpcCalls = []; afterCalls = []; dealFails = false; companiesCreated = 0; hubspotDown = false; pushed = []
  searchHits = [{ id: '4', name: 'Quickmart Kenya - Renewal', ownerId: 'o1' }]
  db = {
    clients: [{ id: 'c1', name: 'Quickmart Kenya', hubspot_deal_id: null, hubspot_auto_match: true, sales_spoc: 'Asha', mrr_usd: 500, country: 'Kenya' }],
    trial_accounts: [{ id: 't1', name: 'Quickmart Kenya', hubspot_deal_id: null, hubspot_auto_match: true, sales_spoc: 'Asha', mrr_usd: 500, country: 'Kenya', converted_client_id: null }],
    client_notes: [{ trial_account_id: 't1', hubspot_note_id: 'own1' }, { client_id: 'c1', hubspot_note_id: 'twin' }],
    client_spocs: [{ client_id: 'c1', name: 'Ravi', email: 'ravi@x.com', phone: null, sort_order: 1 }],
    config_options: [{ config_key: 'sales_spoc', label: 'Asha', hubspot_owner_id: 'o1' }],
  }
}
function query(table) {
  const filters = []; let failed = false; const q = {
    select: () => q, order: () => q,
    in: (col, vals) => (failed = takenFails, filters.push(r => vals.includes(r[col])), q),
    eq: (col, val) => (filters.push(r => r[col] === val), q),
    not: (col) => (filters.push(r => r[col] != null), q),
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then: (res, rej) => Promise.resolve(failed ? { data: null, error: { message: 'read failed' } } : { data: run(), error: null }).then(res, rej),
  }
  const run = () => db[table].filter(r => filters.every(f => f(r)))
  return q
}
const supabase = {
  from: query,
  rpc: async (name, args) => { rpcCalls.push(args); const row = db[args.p_kind === 'client' ? 'clients' : 'trial_accounts'].find(r => r.id === args.p_id); if (row) row.hubspot_deal_id = args.p_deal_id; return { error: null } },
}
const down = () => {
  if (!configured) throw new (hsErrors.HubspotError)('HubSpot is not connected', 0)
  if (hubspotDown) throw new (hsErrors.HubspotError)('Could not reach HubSpot.', 500)
}
const hsErrors = { HubspotError: class HubspotError extends Error { constructor(m, status) { super(m); this.status = status } } }
const actionsMod = () => loadTs('src/app/(app)/hubspot-actions.ts', {
  'next/cache': { revalidatePath() {} },
  'next/server': { after: fn => afterCalls.push(fn) },
  '@/lib/mutations': {
    requireMutation: async () => { if (role === 'visitor') throw new Error('Visitors have read-only access.'); return { supabase, user: { id: 'u1' }, role } },
    actionError: e => ({ error: e instanceof Error ? e.message : 'The change could not be saved. Try again.' }),
    databaseErrorDetail: e => e.message,
  },
  '@/lib/hubspot-sync': { pushPendingNotes: async a => { pushed.push(a) }, inheritTrialDeal: (...a) => syncMod().inheritTrialDeal(...a) },
  '@/lib/hubspot': {
    ...hsErrors,
    hubspotConfigured: () => configured,
    searchDeals: async () => { down(); return searchHits },
    getDeal: async id => { down(); return { id, name: 'Quickmart Kenya - Renewal', pipelineLabel: 'Sales', stageLabel: 'Won', ownerId: 'o1', amount: '500', companyIds: ['77'], contactIds: ['88'] } },
    listActivities: async (...args) => { listArgs = args; return { items: [{ id: 'own1', type: 'note', at: '2026-11-01', ownerId: 'o1', title: 'ours', preview: '', full: '' }, { id: 'a2', type: 'call', at: '2026-11-02', ownerId: 'o1', title: 'Call', preview: '', full: '' }, { id: 'twin', type: 'note', at: '2026-11-03', ownerId: 'o1', title: '', preview: '', full: '' }], more: actMore, failedKinds: actFailed } },
    listOwners: async () => { down(); return [{ id: 'o1', name: 'Asha Rao', email: 'a@x.com' }] },
    listPipelines: async () => { down(); return [] },
    recordUrl: async (type, id) => `https://hs/${type}/${id}`,
    searchCompanies: async () => { down(); return [] },
    companyContacts: async () => { down(); return [] },
    createCompany: async () => { companiesCreated++; return 'co1' },
    findOrCreateContact: async p => (contactsCreated++, `ct-${p.name}`),
    associateContactToCompany: async () => {},
    createDeal: async p => { if (dealFails) throw new Error('deal failed'); dealsCreated.push(p); return 'd1' },
  },
})
const act = new Proxy({}, { get: (_, k) => (...args) => actionsMod()[k](...args) })
test('visitors get no HubSpot data', async () => {
  resetActions(); role = 'visitor'
  for (const r of [await act.loadHubspotLogsAction('trial', 't1'), await act.searchHubspotDealsAction('Quick'), await act.linkHubspotDealAction('trial', 't1', '4'), await act.unlinkHubspotDealAction('trial', 't1'), await act.hubspotCreateOptionsAction('trial', 't1'), await act.companyContactsAction('1')]) assert.match(r.error, /read-only/)
  assert.match((await act.createHubspotDealAction('trial', 't1', {}, {})).error, /read-only/)
})
test('the tab says not connected without a token', async () => {
  resetActions(); configured = false
  assert.deepEqual(await act.loadHubspotLogsAction('trial', 't1'), { status: 'not_connected' })
})
test('an unlinked account links its one clear deal and shows its logs', async () => {
  resetActions()
  const r = await act.loadHubspotLogsAction('trial', 't1')
  assert.equal(rpcCalls[0].p_deal_id, '4'); assert.equal(r.status, 'linked')
  assert.deepEqual(r.items.map(i => i.id), ['a2']); assert.equal(r.items[0].ownerName, 'Asha Rao')
  assert.equal(r.deal.url, 'https://hs/0-3/4'); assert.equal(r.allUrl, 'https://hs/0-3/4')
  await afterCalls[0](); assert.deepEqual(pushed, [{ kind: 'trial', id: 't1' }])
})
test('an account someone unlinked is not auto-linked again', async () => {
  resetActions(); db.trial_accounts[0].hubspot_auto_match = false
  const r = await act.loadHubspotLogsAction('trial', 't1')
  assert.equal(r.status, 'unlinked'); assert.equal(rpcCalls.length, 0); assert.equal(r.candidates.length, 1)
})
test('a deal already on another account is not auto-linked', async () => {
  resetActions(); db.clients[0].hubspot_deal_id = '4'
  assert.equal((await act.loadHubspotLogsAction('trial', 't1')).status, 'unlinked'); assert.equal(rpcCalls.length, 0)
})
test('a trial and its converted client may share the deal', async () => {
  resetActions(); db.trial_accounts[0].converted_client_id = 'c1'; db.clients[0].hubspot_deal_id = '4'
  assert.equal((await act.loadHubspotLogsAction('trial', 't1')).status, 'linked'); assert.equal(rpcCalls[0].p_deal_id, '4')
})
test('a converted client takes its trial’s deal', async () => {
  resetActions(); db.trial_accounts[0].converted_client_id = 'c1'; db.trial_accounts[0].hubspot_deal_id = '9'
  await act.loadHubspotLogsAction('client', 'c1'); assert.equal(rpcCalls[0].p_deal_id, '9')
})
test('the tab passes own note ids, hides a twin account notes, and reports more and failed kinds', async () => {
  resetActions(); actMore = true; actFailed = ['emails', 'calls']
  db.trial_accounts[0].hubspot_deal_id = '4'
  const r = await act.loadHubspotLogsAction('trial', 't1')
  assert.deepEqual(listArgs[3], ['own1']); assert.deepEqual(r.items.map(i => i.id), ['a2'])
  assert.equal(r.more, true); assert.deepEqual(r.failedKinds, ['emails', 'calls'])
})
test('HubSpot being down shows a plain message without the token', async () => {
  resetActions(); hubspotDown = true
  assert.deepEqual(await act.loadHubspotLogsAction('trial', 't1'), { error: 'Could not reach HubSpot.' })
})
test('deal search ignores one-letter queries; link and unlink call the rpc', async () => {
  resetActions()
  assert.deepEqual(await act.searchHubspotDealsAction(' a '), [])
  assert.equal((await act.searchHubspotDealsAction(' Quick ')).length, 1)
  assert.equal((await act.searchHubspotDealsAction(' Quick '))[0].ownerName, 'Asha Rao')
  assert.deepEqual(await act.linkHubspotDealAction('client', 'c1', '4'), {}); assert.equal(rpcCalls[0].p_deal_id, '4')
  assert.deepEqual(await act.unlinkHubspotDealAction('client', 'c1'), {}); assert.equal(rpcCalls[1].p_deal_id, null)
})
test('create options carry the owner, contacts and amount', async () => {
  resetActions()
  const r = await act.hubspotCreateOptionsAction('client', 'c1')
  assert.equal(r.ownerId, 'o1'); assert.deepEqual(r.prospects, [{ name: 'Ravi', email: 'ravi@x.com', phone: null }]); assert.equal(r.amount, 500); assert.equal(r.dealName, 'Quickmart Kenya')
  assert.deepEqual((await act.hubspotCreateOptionsAction('trial', 't1')).prospects, [])
})
const createInput = { companyId: null, companyName: 'Quickmart Kenya', country: 'Kenya', prospects: [{ name: 'Ravi', email: 'ravi@x.com', phone: null }], existingContactIds: [], dealName: 'Quickmart Kenya', pipelineId: 'p', stageId: 's', amount: 500, ownerId: 'o1' }
test('a failed create resumes without creating the company twice', async () => {
  resetActions(); dealFails = true
  const firstTry = await act.createHubspotDealAction('trial', 't1', createInput, {}); assert.ok(firstTry.progress.companyId)
  dealFails = false
  assert.deepEqual(await act.createHubspotDealAction('trial', 't1', createInput, firstTry.progress), { dealId: 'd1' })
  assert.equal(companiesCreated, 1); assert.equal(rpcCalls[0].p_deal_id, 'd1')
})
test('create checks the deal name, pipeline, stage, prospect names and emails', async () => {
  resetActions()
  for (const bad of [{ dealName: ' ' }, { dealName: 'x'.repeat(201) }, { pipelineId: '' }, { stageId: '' }, { prospects: [{ name: '', email: null, phone: null }] }, { prospects: [{ name: 'A', email: 'nope', phone: null }] }]) {
    const r = await act.createHubspotDealAction('trial', 't1', { ...createInput, ...bad }, {})
    assert.ok(r.error); assert.equal(companiesCreated, 0)
  }
})

test('unlinking a converted client sticks: reload stays unlinked with no rpc', async () => {
  resetActions(); db.trial_accounts[0].converted_client_id = 'c1'; db.trial_accounts[0].hubspot_deal_id = '9'
  db.clients[0].hubspot_deal_id = '9'; db.clients[0].hubspot_auto_match = false
  await act.unlinkHubspotDealAction('client', 'c1'); rpcCalls.length = 0
  db.clients[0].hubspot_deal_id = null
  assert.equal((await act.loadHubspotLogsAction('client', 'c1')).status, 'unlinked'); assert.equal(rpcCalls.length, 0)
})
test('a failed taken-deals read means no auto-link', async () => {
  resetActions(); takenFails = true
  const r = await act.loadHubspotLogsAction('trial', 't1')
  assert.ok(r.error); assert.equal(rpcCalls.length, 0)
})
test('without a token every HubSpot action says not connected', async () => {
  resetActions(); configured = false
  for (const r of [await act.searchHubspotDealsAction('Quick'), await act.companyContactsAction('1'), await act.hubspotCreateOptionsAction('trial', 't1')]) assert.match(r.error, /not connected/)
})
test('create for an unknown account makes nothing in HubSpot', async () => {
  resetActions()
  const r = await act.createHubspotDealAction('trial', 'missing', createInput, {})
  assert.ok(r.error); assert.equal(companiesCreated + contactsCreated + dealsCreated.length, 0); assert.equal(rpcCalls.length, 0)
})
test('create checks the amount and tolerates missing prospects', async () => {
  resetActions()
  for (const amount of [NaN, -5, '5', Infinity]) { const r = await act.createHubspotDealAction('trial', 't1', { ...createInput, amount }, {}); assert.match(r.error, /Amount/) }
  assert.equal(companiesCreated, 0)
  assert.deepEqual(await act.createHubspotDealAction('trial', 't1', { ...createInput, amount: undefined, prospects: undefined, existingContactIds: undefined }, {}), { dealId: 'd1' })
  assert.equal(dealsCreated[0].amount, null); assert.deepEqual(dealsCreated[0].contactIds, [])
  assert.deepEqual(await act.createHubspotDealAction('trial', 't1', { ...createInput, amount: 0 }, {}), { dealId: 'd1' })
})

let ownerUpdates = []
const cfgMod = () => loadTs('src/app/(app)/config/actions.ts', {
  'next/cache': { revalidatePath() {} },
  '@/lib/mutations': {
    requireMutation: async (need) => { if (need === 'admin' && role !== 'admin') throw new Error('Only admins can make this change.'); return { supabase: { from: () => { const u = { eq: () => u, select: () => u, update: v => (ownerUpdates.push(v), u), single: async () => ({ data: { id: 'o1' }, error: null }) }; return u } } } },
    actionError: e => ({ error: e instanceof Error ? e.message : 'The change could not be saved. Try again.' }),
    requireSaved: r => r.data, databaseErrorDetail: e => e.message,
  },
  '@/lib/hubspot': { ...hsErrors, listOwners: async () => { down(); return [{ id: 'o1', name: 'Asha Rao', email: 'a@x.com' }] } },
})
const cfg = new Proxy({}, { get: (_, k) => (...args) => cfgMod()[k](...args) })
test('only admins map a Sales SPOC to a HubSpot user, with a numeric id', async () => {
  resetActions(); ownerUpdates = []
  role = 'member'; assert.match((await cfg.setSalesSpocHubspotOwnerAction('o1', '123')).error, /Only admins/)
  role = 'admin'; assert.match((await cfg.setSalesSpocHubspotOwnerAction('o1', 'abc')).error, /HubSpot user/)
  assert.deepEqual(await cfg.setSalesSpocHubspotOwnerAction('o1', '123'), {})
  assert.deepEqual(await cfg.setSalesSpocHubspotOwnerAction('o1', null), {})
  assert.deepEqual(ownerUpdates, [{ hubspot_owner_id: '123' }, { hubspot_owner_id: null }])
})
test('the HubSpot user list is admin only and reports not connected', async () => {
  resetActions()
  role = 'member'; assert.match((await cfg.listHubspotOwnersAction()).error, /Only admins/)
  role = 'admin'; assert.deepEqual(await cfg.listHubspotOwnersAction(), [{ id: 'o1', name: 'Asha Rao', email: 'a@x.com' }])
  configured = false; assert.match((await cfg.listHubspotOwnersAction()).error, /not connected/)
})
}

;(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log(`PASS ${name}`) } catch (e) { failed++; console.error(`FAIL ${name}\n${e && e.stack || e}`) }
  }
  console.log(`\n${passed} HubSpot helper checks passed.`)
  if (failed) { console.error(`${failed} failed.`); process.exit(1) }
})()
