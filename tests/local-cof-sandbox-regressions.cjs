const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { PGlite } = require('@electric-sql/pglite')
const root = path.resolve(__dirname, '..')
const cache = new Map()
let database
let requestHeaders = { host: '127.0.0.1:3100', origin: 'http://127.0.0.1:3100' }
let passed = 0

function load(relative) {
  const file = path.resolve(root, relative)
  if (cache.has(file)) return cache.get(file).exports
  const module = { exports: {} }
  cache.set(file, module)
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  function localRequire(name) {
    if (name === 'server-only') return {}
    if (name === 'next/headers') return { headers: async () => new Headers(requestHeaders) }
    if (name === 'next/cache') return { revalidatePath() {} }
    // Never touch the browser's persisted walkthrough data during regression checks.
    if (name === 'node:fs/promises') return { ...require(name), mkdir: async () => {} }
    if (name === '@electric-sql/pglite') return { PGlite: class { constructor() { return database = new PGlite() } } }
    if (name.startsWith('@/')) return load(`src/${name.slice(2)}.ts`)
    if (name.startsWith('.')) return load(path.resolve(path.dirname(file), `${name}.ts`))
    return require(name)
  }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(localRequire, module, module.exports)
  return module.exports
}

async function test(name, run) { await run(); passed++; console.log(`PASS ${name}`) }

async function main() {
  process.env.NODE_ENV = 'development'
  process.env.LOCAL_COF_SANDBOX = 'true'
  // What next dev records when started with --hostname 127.0.0.1 (npm run sandbox).
  process.env.__NEXT_PRIVATE_ORIGIN = 'http://127.0.0.1:3100'
  const runtime = load('src/lib/local-cof-sandbox.ts')
  const actions = load('src/app/sandbox/cof/actions.ts')
  const workflow = load('src/lib/cof-workflow.ts')
  await test('sandbox is unavailable in production even with the flag enabled', async () => {
    process.env.NODE_ENV = 'production'
    await assert.rejects(runtime.assertLocalCofSandbox(), /disabled/)
    process.env.NODE_ENV = 'development'
  })
  await test('sandbox requires its explicit local opt-in', async () => {
    process.env.LOCAL_COF_SANDBOX = 'false'
    await assert.rejects(runtime.assertLocalCofSandbox(), /disabled/)
    process.env.LOCAL_COF_SANDBOX = 'true'
  })
  await test('sandbox stays off unless the dev server is bound to a loopback address', async () => {
    const gate = load('src/lib/local-cof-sandbox-gate.ts')
    // Plain `next dev` listens on every interface and records http://localhost:<port>.
    for (const origin of ['http://localhost:3001', 'http://0.0.0.0:3001', 'http://192.168.1.20:3001', undefined]) {
      if (origin) process.env.__NEXT_PRIVATE_ORIGIN = origin; else delete process.env.__NEXT_PRIVATE_ORIGIN
      requestHeaders = { host: '127.0.0.1:3100' }
      await assert.rejects(runtime.assertLocalCofSandbox(), /disabled/)
      assert.equal(gate.isLocalCofSandboxRequest('/sandbox/cof', '127.0.0.1:3100', null), false)
    }
    process.env.__NEXT_PRIVATE_ORIGIN = 'http://[::1]:3100'
    await runtime.assertLocalCofSandbox()
    process.env.__NEXT_PRIVATE_ORIGIN = 'http://127.0.0.1:3100'
  })
  await test('sandbox rejects remote, deceptive and credential-bearing request hosts', async () => {
    for (const host of ['example.com', 'localhost.example.com', '127.0.0.1.example.com', 'example.com@localhost', 'localhost/path']) {
      requestHeaders = { host }
      await assert.rejects(runtime.assertLocalCofSandbox(), /localhost/)
    }
  })
  await test('sandbox rejects cross-origin and forwarded requests', async () => {
    for (const extra of [{ origin: 'https://example.com' }, { origin: 'http://127.0.0.1:9999' }, { origin: 'not a URL' }, { 'x-forwarded-host': 'example.com' }]) {
      requestHeaders = { host: '127.0.0.1:3100', ...extra }
      await assert.rejects(runtime.assertLocalCofSandbox())
    }
  })
  await test('loopback reads and same-origin form requests are allowed', async () => {
    for (const host of ['localhost:3100', '127.0.0.1:3100', '[::1]:3100']) {
      requestHeaders = { host }
      await runtime.assertLocalCofSandbox()
      requestHeaders.origin = `http://${host}`
      await runtime.assertLocalCofSandbox()
    }
    requestHeaders = { host: '127.0.0.1:3100', origin: 'http://127.0.0.1:3100' }
  })
  await test('the proxy skips workspace sign-in only for gated loopback sandbox paths', async () => {
    const gate = load('src/lib/local-cof-sandbox-gate.ts')
    for (const pathname of ['/sandbox/cof', '/sandbox/cof/abc/report']) assert.equal(gate.isLocalCofSandboxRequest(pathname, '127.0.0.1:3100', null), true)
    for (const pathname of ['/dashboard', '/sandbox', '/sandbox/cofx', '/api/cof/parse', '/clients/abc']) assert.equal(gate.isLocalCofSandboxRequest(pathname, '127.0.0.1:3100', null), false)
    for (const host of ['example.com', 'localhost.example.com', 'example.com@localhost', null]) assert.equal(gate.isLocalCofSandboxRequest('/sandbox/cof', host, null), false)
    assert.equal(gate.isLocalCofSandboxRequest('/sandbox/cof', '127.0.0.1:3100', 'example.com'), false)
    for (const [env, flag] of [['production', 'true'], ['development', 'false']]) {
      process.env.NODE_ENV = env; process.env.LOCAL_COF_SANDBOX = flag
      assert.equal(gate.isLocalCofSandboxRequest('/sandbox/cof', '127.0.0.1:3100', null), false)
    }
    process.env.NODE_ENV = 'development'; process.env.LOCAL_COF_SANDBOX = 'true'
  })
  await test('unsigned simulation cannot be created without explicit acknowledgement', async () => {
    const result = await actions.sandboxCreateAction(new FormData())
    assert.match(result.error, /Confirm.*local simulation/)
    assert.equal(database, undefined)
  })
  await test('all real migrations load and RLS runs under the authenticated demo identity', async () => {
    const rows = await runtime.getSandboxClients()
    assert.deepEqual(rows, [])
    const identity = await runtime.sandboxTransaction(async tx => (await tx.query('SELECT current_user AS role, auth.uid() AS id')).rows[0])
    assert.equal(identity.role, 'authenticated')
    assert.equal(identity.id, runtime.SANDBOX_USER_ID)
  })

  const sourcePath = process.env.LOCAL_COF_TEST_PDF
  if (sourcePath) {
    const date = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
    const form = new FormData()
    form.set('cof_file', new File([fs.readFileSync(sourcePath)], path.basename(sourcePath), { type: 'application/pdf' }))
    form.set('signer_name', 'Walkthrough operator')
    form.set('signed_on', date(-400))
    form.set('simulation_confirmed', 'true')
    let id, state
    await test('the supplied COF produces its scope, client inputs and a task for every in-scope row', async () => {
      const result = await actions.sandboxCreateAction(form)
      assert.ok(result.id, result.error)
      id = result.id
      state = await runtime.getSandboxClient(id)
      const included = state.scope.items.filter(item => item.included)
      assert.ok(included.length > 0)
      for (const item of included) assert.ok(state.steps.some(step => step.scope_item_ids?.includes(`item:${item.id}`)), item.label)
      assert.equal(state.dependencies.length, 5)
      assert.equal(state.client.kickoff_date, null)
      assert.match(state.source.agreement.signerName, /DEMO SIMULATION/)
    })
    await test('fee gate and database-owned kickoff work through sandbox actions', async () => {
      await assert.rejects(actions.sandboxStepAction(id, state.steps[0].id, 'in_progress'), /fee receipt/)
      const fee = new FormData()
      // Day 1 is far enough back that the onboarding period has just ended.
      fee.set('fee_confirmed', 'true'); fee.set('fee_received_on', date(-state.scope.implementationDays)); fee.set('fee_reference', 'DEMO-FINANCE-001')
      await actions.sandboxFeeAction(id, fee)
      state = await runtime.getSandboxClient(id)
      assert.equal(state.client.kickoff_date, date(-state.scope.implementationDays))
      assert.match(state.delivery.fee_reference, /LOCAL DEMO/)
    })
    await test('a late client input is flagged for Professional Support without blocking work', async () => {
      const input = new FormData()
      for (const [key, value] of Object.entries({ input_key: 'source-material', received_on: date(0), notes: 'Submitted after the period; remaining configuration uses monthly Professional Support.' })) input.set(key, value)
      await actions.sandboxInputAction(id, input)
      state = await runtime.getSandboxClient(id)
      assert.equal(workflow.dependencyState(state.dependencies.find(d => d.dependency_key === 'source-material'), workflow.getImplementationEnd(state.delivery.fee_received_on, state.scope.implementationDays)), 'late')
      const configure = state.steps.find(step => step.scope_item_ids?.some(ref => ref.startsWith('item:')))
      await actions.sandboxStepAction(id, configure.id, 'in_progress')
    })
    await test('Go-Live Report records a result for every in-scope row and is immutable', async () => {
      const entries = workflow.getScopeDeliverables(state.scope).map((item, index) => ({ ...item, status: index === 0 ? 'partial' : 'configured', delivered: '', notes: index === 0 ? 'Remaining items continue under Professional Support.' : '' }))
      const report = new FormData()
      report.set('deliveries', JSON.stringify(entries)); report.set('summary', 'LOCAL DEMO: configured the signed scope.'); report.set('outstanding', 'Open tasks continue under Professional Support; the onboarding period is unchanged.')
      await actions.sandboxPublishAction(id, report)
      state = await runtime.getSandboxClient(id)
      assert.ok(state.report)
      assert.equal(state.report.report.deliveries.length, entries.length)
      assert.equal(state.report.report.deliveries[0].status, 'partial')
      assert.equal(state.report.report.period_end, date(-1))
      await assert.rejects(actions.sandboxPublishAction(id, report), /already|duplicate|one/i)
    })
  }
  console.log(`${passed} local COF sandbox checks passed${sourcePath ? ' (including the actual supplied PDF)' : ''}.`)
}

main().catch(error => { console.error(error.message || error); process.exitCode = 1 }).finally(async () => { if (database && !database.closed) await database.close() })
