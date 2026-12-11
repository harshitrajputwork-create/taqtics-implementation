// The closure-call trial summary and the tracker's MCP server (protocol, tools, tokens, sign-in).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

/** A small stand-in for the Supabase query builder: records each query and answers from `tables`. */
function fakeDb(tables, log = []) {
  return {
    log,
    from(table) {
      const q = { table, filters: [], inserted: null, or: null }
      log.push(q)
      const rows = () => {
        let list = [...(tables[table] ?? [])]
        for (const [op, col, val] of q.filters) {
          if (op === 'eq') list = list.filter(r => r[col] === val)
          if (op === 'ilike') { const needle = val.replace(/\\/g, '').replace(/%/g, '').toLowerCase(); list = list.filter(r => String(r[col]).toLowerCase().includes(needle)) }
        }
        return list
      }
      const b = {
        select() { return b }, order() { return b }, limit() { return b }, in() { return b }, is() { return b },
        eq(col, val) { q.filters.push(['eq', col, val]); return b },
        ilike(col, val) { q.filters.push(['ilike', col, val]); return b },
        or(expr) { q.or = expr; return b },
        insert(row) { q.inserted = row; return { select: () => ({ single: async () => ({ data: { id: 'n1', created_at: '2026-12-11T06:30:00Z' }, error: null }) }) } },
        single: async () => ({ data: rows()[0] ?? null, error: null }),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then(resolve) { resolve({ data: rows(), error: null }) },
      }
      return b
    },
  }
}

;(async () => {
  // ── Trial summary ──────────────────────────────────────────────────────────
  const sum = loadTs('src/lib/trial-summary.ts')
  const sub = (at, store, compliance, extra = {}) => ({ received_at: at, form_id: 'F1', process_title: 'Opening', store_name: store, user_name: 'A', user_email: `${store}@client.com`, compliance, non_compliances: 1, action_points: 0, filing: 'ON_TIME', minutes: 10, ...extra })
  const rows = [
    sub('2026-12-01T04:00:00Z', 'S1', 70), sub('2026-12-01T05:00:00Z', 'S2', '80'),
    sub('2026-12-03T04:00:00Z', 'S1', 90, { filing: 'LATE', non_compliances: '2', action_points: '1' }),
    sub('2026-12-03T19:00:00Z', 'S2', 100), // 00:30 IST on the 4th
    sub('2026-12-02T04:00:00Z', 'Taqtics', 0, { user_email: 'me@taqtics.co', internal: true }),
  ]
  const s = sum.summarizeTrial(rows, { start: '2026-12-01', end: '2026-12-05' })
  assert.equal(s.submissions, 4, 'the Taqtics team submission is left out')
  assert.equal(s.stores, 2); assert.equal(s.users, 2); assert.equal(s.forms, 1)
  assert.equal(s.avgCompliance, 85, 'text numbers from the database are read as numbers')
  assert.equal(s.nonCompliances, 5, 'counts add up, never join as text ("1" + "2")')
  assert.equal(s.actionPoints, 1)
  assert.equal(s.onTimePct, 75)
  assert.deepEqual(s.days.map(d => [d.day, d.submissions]), [['2026-12-01', 2], ['2026-12-02', 0], ['2026-12-03', 1], ['2026-12-04', 1], ['2026-12-05', 0]], 'every day of the trial, India dates, quiet days shown as 0')
  assert.deepEqual(s.trend, { firstHalf: 80, secondHalf: 100, days: ['2026-12-01', '2026-12-04'] })
  const findings = sum.summaryFindings(s)
  assert.ok(findings.some(f => /rose from 80% .* to 100%/.test(f)))
  assert.ok(findings.some(f => /5 non-compliances, and 1 action point was raised/.test(f)))
  assert.deepEqual(sum.summaryFindings(sum.summarizeTrial([])), [], 'no submissions, no findings')
  pass('the trial summary counts client submissions only, in India days, with numbers read as numbers')

  const view = read('src/app/(app)/trial/[id]/summary/TrialSummaryView.tsx')
  assert.match(view, /BrandDocument/); assert.match(view, /report="trial-summary"/)
  assert.doesNotMatch(view, /mrr|formatUsd|ticket/i, 'no pricing in a client-facing summary')
  assert.match(read('src/app/(app)/trial/[id]/summary/page.tsx'), /\.eq\('internal', false\)/)
  assert.match(read('src/app/(app)/clients/ReportDownloadButton.tsx'), /'trial-summary'/)
  assert.match(read('src/app/(app)/trial/[id]/TrialHeader.tsx'), /\/summary`/)
  pass('the summary is a branded document with a PDF download, linked from the trial, with no pricing')

  // ── MCP ─────────────────────────────────────────────────────────────────────
  const pushed = []
  const mcp = loadTs('src/lib/tracker-mcp.ts', { '@supabase/supabase-js': {} , './hubspot-sync': { pushPendingNotes: async a => { pushed.push(a) } } })
  const t = mcp.newMcpToken()
  assert.match(t.token, /^tqmcp_[A-Za-z0-9_-]{43}$/)
  assert.equal(t.hash, mcp.hashMcpToken(t.token)); assert.match(t.hash, /^[0-9a-f]{64}$/)
  assert.equal(t.hint, t.token.slice(-4)); assert.notEqual(mcp.newMcpToken().token, t.token)
  pass('tokens are random, stored only as a SHA-256 hash, recognised by their last 4 characters')

  const tables = {
    trial_accounts: [{ id: 't1', name: 'Adidas VN trial' }, { id: 't2', name: 'Adidas TH trial' }, { id: 't3', name: 'test' }],
    clients: [{ id: 'c1', name: 'Adidas VN' }, { id: 'c2', name: 'Falahaar' }],
    client_notes: [{ client_id: 'c2', created_at: '2026-12-10T17:11:00Z', author_name: 'Riti', content: 'Training done', note_team: 'impl', is_personal: false, author_id: 'u2', slack_message: null }],
  }
  const db = fakeDb(tables)
  const user = { id: 'u1', name: 'Harshit', role: 'member' }
  const ctx = { db, user, appUrl: 'https://tracker.example' }
  assert.deepEqual(await mcp.resolveAccount(db, 'falahaar'), { kind: 'account', id: 'c2', name: 'Falahaar' })
  assert.deepEqual(await mcp.resolveAccount(db, 'Adidas VN'), { kind: 'account', id: 'c1', name: 'Adidas VN' }, 'an exact name wins over partial matches')
  await assert.rejects(mcp.resolveAccount(db, 'adidas'), /matches several: .*Adidas VN trial \(free trial\).*Adidas VN \(account\)/)
  await assert.rejects(mcp.resolveAccount(db, 'nobody'), /No free trial or account matches/)
  pass('accounts and trials are found by name; an unclear name lists the choices instead of guessing')

  const init = await mcp.handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, ctx)
  assert.equal(init.result.protocolVersion, '2025-03-26'); assert.equal(init.result.serverInfo.name, 'taqtics-tracker'); assert.match(init.result.instructions, /signed in as Harshit/)
  assert.equal(await mcp.handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null, 'notifications get no reply')
  const list = await mcp.handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx)
  assert.deepEqual(list.result.tools.map(x => x.name), ['list_trials', 'list_accounts', 'get_account', 'recent_notes', 'add_note', 'store_counts', 'health'])
  for (const tool of list.result.tools) assert.equal(tool.inputSchema.type, 'object')
  assert.equal((await mcp.handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'nope' }, ctx)).error.code, -32601)
  assert.equal((await mcp.handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'drop_tables' } }, ctx)).error.code, -32602)
  pass('MCP handshake, tool list and errors follow JSON-RPC')

  const notes = await mcp.handleMcpMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'recent_notes', arguments: { name: 'falahaar' } } }, ctx)
  const body = JSON.parse(notes.result.content[0].text)
  assert.equal(body.notes[0].at, '10 Dec 2026, 10:41 pm', 'India time')
  assert.equal(db.log.find(q => q.table === 'client_notes').or, 'is_personal.eq.false,author_id.eq.u1', 'private notes only for their author')
  const missing = await mcp.handleMcpMessage({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'add_note', arguments: { name: 'test', text: '  ' } } }, ctx)
  assert.equal(missing.result.isError, true)
  const added = await mcp.handleMcpMessage({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'add_note', arguments: { name: 'test', text: 'Training done with 3 store managers' } } }, ctx)
  assert.equal(added.result.isError, undefined)
  const insert = db.log.find(q => q.inserted).inserted
  assert.deepEqual(insert, { trial_account_id: 't3', author_id: 'u1', author_name: 'Harshit', content: 'Training done with 3 store managers', is_personal: false, note_team: 'impl', note_kind: 'note', mentioned_ids: [] })
  assert.deepEqual(pushed, [{ kind: 'trial', id: 't3' }], 'the note goes to HubSpot like any team note')
  assert.match(JSON.parse(added.result.content[0].text).url, /^https:\/\/tracker\.example\/trial\/t3#notes$/)
  const broken = { ...ctx, db: { from() { throw new Error('connection reset with secret details') } } }
  const err = await mcp.handleMcpMessage({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'recent_notes', arguments: { name: 'x' } } }, broken)
  assert.equal(err.result.isError, true); assert.doesNotMatch(err.result.content[0].text, /secret/, 'internal errors are not passed to the client')
  pass('notes are read with private ones hidden, and written as the token owner')

  const route = read('src/app/api/mcp/route.ts')
  assert.match(route, /\['admin', 'member'\]\.includes\(row\.profile\.role\)/, 'a visitor token, or one whose owner lost access, stops working')
  assert.match(route, /row\.revoked_at/)
  assert.match(route, /hashMcpToken\(token\)/)
  assert.match(read('src/proxy.ts'), /pathname === '\/api\/mcp'\) return NextResponse\.next/)
  const sql = read('supabase/migrations/20261215120000_mcp_tokens.sql')
  assert.match(sql, /token_hash text NOT NULL UNIQUE/)
  assert.doesNotMatch(sql, /GRANT SELECT \([^)]*token_hash/, 'nobody reads hashes back through the API')
  pass('the endpoint signs in only with live tokens of members and admins')

  console.log(`\n${passed} MCP and trial summary checks passed.`)
})().catch(e => { console.error(e); process.exit(1) })
