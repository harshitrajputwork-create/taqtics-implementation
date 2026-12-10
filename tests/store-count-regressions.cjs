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
  console.log(`\n${passed} store count checks passed.`)
})().catch(e => { console.error('FAIL', e.message); process.exit(1) })
