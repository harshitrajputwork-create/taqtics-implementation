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
  const items = await loadHs().listActivities('1', ['2', '3', '4'], ['5', '6'])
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
  const items = await loadHs().listActivities('d', ids(10), ids(30))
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

// ── Note sync ──
let rows, created, hubspotFails, configured, dealId, afterCreate, deletedInHs = []
const ago = ms => new Date(Date.now() - ms).toISOString()
function fakeAdmin() {
  const builder = (table) => {
    const f = []; let patch = null
    const b = {
      select() { return b }, update(p) { patch = p; return b },
      eq(k, v) { f.push(r => r[k] === v); return b }, is(k, v) { f.push(r => r[k] === v); return b },
      or(expr) { const ts = expr.split('.lt.')[1]; f.push(r => r.hubspot_sending_at == null || r.hubspot_sending_at < ts); return b },
      order() { return b }, maybeSingle() { return b },
      then(res, rej) {
        let out
        if (table !== 'client_notes') out = { data: { hubspot_deal_id: dealId }, error: null }
        else {
          const hit = Object.values(rows).filter(r => f.every(fn => fn(r)))
          if (patch) { hit.forEach(r => Object.assign(r, patch)); out = { data: hit.map(r => ({ id: r.id })), error: null } }
          else out = { data: hit.map(r => ({ ...r })), error: null }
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
    createNote: async ({ body }) => { created.push(body); if (hubspotFails && body.includes('n4')) throw new Error('boom'); const id = 'hs-' + body.match(/n\d/)[0]; if (afterCreate) afterCreate(); return id },
    deleteNote: async id => { deletedInHs.push(id); if (id === 'bad') throw new Error('x') },
  },
})
const mkNote = (id, over = {}) => ({ id, content: id, note_team: 'sales', note_kind: 'note', is_blocker: false, spoke_with: null, deadline: null, author_name: 'A', created_at: '2026-11-01T00:00:00Z', is_personal: false, trial_account_id: 't1', hubspot_note_id: null, hubspot_sending_at: null, ...over })
const resetSync = () => {
  rows = { n1: mkNote('n1'), n2: mkNote('n2', { is_personal: true }), n3: mkNote('n3', { hubspot_sending_at: ago(30_000) }), n4: mkNote('n4') }
  created = []; deletedInHs = []; afterCreate = null; hubspotFails = true; configured = true; dealId = '555'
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
test('deleting a copy: no id is fine, a failure or missing token reports false', async () => {
  resetSync(); const s = syncMod()
  assert.equal(await s.deleteHubspotNoteCopy(null), true)
  assert.equal(await s.deleteHubspotNoteCopy('ok'), true)
  assert.equal(await s.deleteHubspotNoteCopy('bad'), false)
  configured = false; assert.equal(await s.deleteHubspotNoteCopy('ok'), false)
})

;(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log(`PASS ${name}`) } catch (e) { failed++; console.error(`FAIL ${name}\n${e && e.stack || e}`) }
  }
  console.log(`\n${passed} HubSpot helper checks passed.`)
  if (failed) { console.error(`${failed} failed.`); process.exit(1) }
})()
