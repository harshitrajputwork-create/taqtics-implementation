// Live submissions: reading Taqtics webhook payloads, per-account keys, the webhook route and the morning digest.
const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')
const { buildDigest, yesterdayIst } = require('../scripts/submission-digest.cjs')

let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

;(async () => {
  const lib = loadTs('src/lib/submissions.ts')

  // Labels as Zapier showed them, and camelCase keys nested one level down: both are found.
  const labelled = lib.readSubmission({ 'Title': 'Ice Cream Parlour - Daily Opening Checklist', 'Store Name': 'Koramangala', 'User Name': 'Asha', 'Email': 'asha@client.example',
    'Compliance': '86.5%', 'Total Score': 34, 'Max Score': '40', 'Non Compliances': 2, 'Action Point Count': '1', 'Form Id': 'IPLFORM680', 'Submission Index': 17,
    'Submission Date': '10 Dec 2026 09:14', questions: [{ 'Form Question': 'Freezer temp?', 'Response': 'Yes' }] })
  assert.deepEqual(labelled, { formId: 'IPLFORM680', processTitle: 'Ice Cream Parlour - Daily Opening Checklist', storeName: 'Koramangala', userName: 'Asha', userEmail: 'asha@client.example',
    submittedOn: '10 Dec 2026 09:14', status: null, compliance: 86.5, score: 34, maxScore: 40, nonCompliances: 2, actionPoints: 1, submissionIndex: '17' })
  const nested = lib.readSubmission({ event: 'process.submitted', data: { formId: 'X1', processName: 'Closing', storeName: 'S1', compliance: 120000 } })
  assert.equal(nested.formId, 'X1'); assert.equal(nested.processTitle, 'Closing'); assert.equal(nested.compliance, null, 'an impossible percentage is dropped')
  assert.equal(lib.readSubmission({ questions: [{ title: 'inside an array' }] }).processTitle, null, 'per-question arrays are not read as the submission')
  pass('fields are found by label or key, at the top or nested, never from per-question arrays')

  assert.equal(lib.dedupeKey(labelled, '{}'), 'form:IPLFORM680#17')
  assert.match(lib.dedupeKey(nested, '{"a":1}'), /^sha256:[0-9a-f]{64}$/)
  assert.equal(lib.dedupeKey(nested, '{"a":1}'), lib.dedupeKey(nested, '{"a":1}'))
  pass('a repeat delivery gets the same key: form + submission index, else a hash of the body')

  const k = lib.webhookKey('impl3', 'secret')
  assert.match(k, /^[0-9a-f]{40}$/)
  assert.notEqual(k, lib.webhookKey('jfk', 'secret'), 'each account has its own key')
  assert.ok(lib.validWebhookKey('impl3', k, 'secret'))
  assert.ok(!lib.validWebhookKey('jfk', k, 'secret'), "one account's key does not work for another")
  assert.ok(!lib.validWebhookKey('impl3', k.slice(1), 'secret')); assert.ok(!lib.validWebhookKey('impl3', null, 'secret'))
  assert.equal(lib.taqticsSubdomain('https://impl3.taqtics.co/dashboard'), 'impl3')
  assert.equal(lib.taqticsSubdomain('https://h&m.taqtics.co/'), null); assert.equal(lib.taqticsSubdomain('https://impl3.taqtics.co.evil.example/'), null)
  pass('per-account keys, checked in constant time; only real {subdomain}.taqtics.co URLs count')

  // The route, with the database and the alert stubbed.
  process.env.TAQTICS_WEBHOOK_SECRET = 'test-secret'
  const stored = [], alerted = [], deferred = []
  let duplicate = false
  const admin = { from: () => ({ upsert: (row, opts) => { stored.push({ row, opts }); return { select: async () => ({ data: duplicate ? [] : [{ id: 'sub-1' }], error: null }) } } }) }
  const webhook = loadTs('src/lib/submission-webhook.ts', { 'server-only': {}, '@/lib/supabase/admin': { createAdminClient: () => admin }, '@/lib/email': { APP_URL: 'https://app.example', esc: s => s, sendEmail: async () => true } })
  const route = loadTs('src/app/api/webhooks/taqtics/route.ts', {
    'next/server': { after: fn => deferred.push(fn) },
    '@/lib/supabase/admin': { createAdminClient: () => admin },
    '@/lib/submission-webhook': { ...webhook, alertFirstSubmission: async id => { alerted.push(id) } },
  })
  const key = lib.webhookKey('impl3', 'test-secret')
  assert.equal(webhook.webhookUrl('impl3'), `https://app.example/api/webhooks/taqtics?account=impl3&key=${key}`)
  const req = (query, body, method = 'POST') => { const url = new URL(`https://app.example/api/webhooks/taqtics?${query}`); return { nextUrl: url, headers: new Headers(), text: async () => body, method } }
  const post = async (query, body) => { const res = await route.POST(req(query, body)); return { status: res.status, body: await res.json() } }

  assert.equal((await post('account=impl3&key=wrong', '{}')).status, 401)
  assert.equal((await post(`account=jfk&key=${key}`, '{}')).status, 401, "impl3's URL key does not open jfk")
  assert.equal((await post(`account=impl3&key=${key}`, 'not json')).status, 400)
  assert.equal((await post(`account=impl3&key=${key}`, 'x'.repeat(1_000_001))).status, 413)
  assert.equal(stored.length, 0, 'nothing is stored from a bad request')
  const ok = await post(`account=IMPL3&key=${key}`, JSON.stringify({ Title: 'Opening', 'Form Id': 'F1', 'Submission Index': 3 }))
  assert.deepEqual(ok, { status: 200, body: { received: true, duplicate: false } })
  assert.equal(stored[0].row.subdomain, 'impl3'); assert.equal(stored[0].row.dedupe_key, 'form:F1#3'); assert.equal(stored[0].row.process_title, 'Opening')
  assert.deepEqual(stored[0].opts, { onConflict: 'subdomain,dedupe_key', ignoreDuplicates: true })
  assert.equal(alerted.length, 0, 'the alert waits until after the reply'); await Promise.all(deferred.map(fn => fn())); assert.deepEqual(alerted, ['sub-1'])
  duplicate = true; deferred.length = 0
  assert.deepEqual((await post(`account=impl3&key=${key}`, JSON.stringify({ Title: 'Opening', 'Form Id': 'F1', 'Submission Index': 3 }))).body, { received: true, duplicate: true })
  assert.equal(deferred.length, 0, 'a repeat delivery sends no alert')
  const ping = await route.GET(req(`account=impl3&key=${key}`, '', 'GET'))
  assert.equal(ping.status, 200); assert.equal((await ping.json()).account, 'impl3')
  pass('the webhook checks the account key, stores each submission once and replies before alerting')

  assert.equal(yesterdayIst(new Date('2026-12-10T20:00:00Z')), '2026-12-10', 'after 18:30 UTC it is already the next day in India')
  assert.equal(yesterdayIst(new Date('2026-12-10T03:30:00Z')), '2026-12-09')
  const digest = buildDigest('2026-12-09', [
    { trial_id: 't1', trial_name: 'Sodexo', sales_spoc: 'Riti', owner_name: 'Harshit Rajput', total_to_date: 12, process_title: 'Opening', form_id: 'F1', store_name: 'S1', compliance: 80 },
    { trial_id: 't1', trial_name: 'Sodexo', sales_spoc: 'Riti', owner_name: 'Harshit Rajput', total_to_date: 12, process_title: 'Closing', form_id: 'F2', store_name: 'S2', compliance: 90 },
    { trial_id: 't2', trial_name: 'JFK', sales_spoc: 'Yudi', owner_name: null, total_to_date: 1, process_title: null, form_id: 'J1', store_name: null, compliance: null },
  ], [{ subdomain: 'impl3', process_title: 'Unclaimed form', form_id: 'F9' }])
  assert.equal(digest.subject, '[Internal] Submissions on Wed, 09 Dec 2026: 2 trials, 4 submissions')
  assert.match(digest.text, /Sodexo: 2 yesterday \(12 to date\) · Opening, Closing · 2 stores · 85% avg compliance · Sales Riti, Impl Harshit Rajput/)
  assert.match(digest.text, /JFK: 1 yesterday \(1 to date\) · J1 · Sales Yudi, Impl —/)
  assert.match(digest.text, /impl3: Unclaimed form \(1\)/)
  assert.match(digest.html, /href="https:\/\/implementation\.taqtics\.in\/trial\/t1"/)
  assert.equal(buildDigest('2026-12-09', [], []).count, 0, 'a day with nothing has nothing to send')
  pass('the morning digest lists each trial, its forms and stores, and what no trial counts')

  console.log(`\n${passed} live submission checks passed.`)
})().catch(e => { console.error('FAIL', e.message); process.exit(1) })
