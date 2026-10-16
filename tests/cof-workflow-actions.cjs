const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')
const excerpt = `Start	Works begin on the day the onboarding fee is received
4. How Onboarding Works
1. The quantities above are the agreed scope. Additional items or quantities are handled through a Change Request (CRF) or Professional Services.
2. The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer nominations and device access when Taqtics asks for them.
3. Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period is completed later under the Client's monthly Professional Support hours. This does not extend the Onboarding Period.
4. Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch, hardware or network setup, and languages not listed above.
5. At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured. The Subscription Term starts as set out in the COF.
6. This document records scope only. It does not change the COF, MSA or Terms.
5. Signatures`
const sample = {
  scope: {
    version: 2, reference: 'TEST-WORKFLOW', implementationDays: 30,
    client: { name: 'Test client', country: 'India', accountUrl: '', salesSpoc: 'Sales' },
    contacts: { clientSpoc: 'Client lead', projectManager: 'Project manager' },
    items: [
      { id: 'locations', group: 'general', label: 'Locations', included: true, quantity: '10' },
      { id: 'location-user-ids', group: 'general', label: 'Location User IDs', included: true, quantity: '20' },
      { id: 'corporate-user-ids', group: 'general', label: 'Corporate User IDs', included: true, quantity: '5' },
      { id: 'tasks-and-checklists', group: 'modules', label: 'Tasks & Checklists', included: true, quantity: 'Up to 10' },
      { id: 'issue-tracking', group: 'modules', label: 'Issue Tracking', included: true, quantity: '' },
      { id: 'operational-audit', group: 'modules', label: 'Operational Audit', included: false, quantity: '' },
    ],
    conditions: loadTs('src/lib/cof-conditions.ts').parseCofConditions(excerpt),
  },
  source: { kind: 'upload', fileName: 'test.pdf', mimeType: 'application/pdf', sha256: '', annexure: 'Test conditions', excerpt },
}
const scopeRecord = { source: { ...sample.source, agreement: { status: 'signed' } }, scope: sample.scope }
function harness({ error = null, denied = false } = {}) {
  const calls = [], refreshed = [], uploads = [], logs = []
  const supabase = {
    from(table) { const data = table === 'client_dependencies' ? { label: 'Source material' } : scopeRecord; return { select() { return this }, eq() { return this }, async single() { return { data, error: null } }, async maybeSingle() { return { data, error: null } } } },
    async rpc(name, args) { calls.push({ name, args }); return { data: null, error } },
  }
  const action = loadTs('src/app/(app)/clients/[id]/workflow-actions.ts', {
    'next/cache': { revalidatePath(value) { refreshed.push(value) } },
    '@/lib/supabase/admin': { createAdminClient: () => ({ storage: { from(bucket) { return { async upload(path, body, options) { uploads.push({ bucket, path, type: options.contentType, upsert: options.upsert, size: body.size }); return { error: null } } } } } }) },
    '@/lib/mutations': {
      requireMutation: async () => ({ supabase, user: { id: 'owner' }, role: 'member' }),
      requireClientOwner: async () => { if (denied) throw new Error('Only the client owner or an admin can make this change.') },
      requireSaved: ({ data }) => data,
      actionError: (error) => ({ error: error.message }),
      logAction: async (session, clientId, action, detail) => { logs.push([clientId, action, detail]) },
    },
  })
  return { action, calls, refreshed, uploads, logs }
}
function form(values) { const result = new FormData(); for (const [key, value] of Object.entries(values)) result.set(key, value); return result }
async function main() {
  let count = 0
  async function test(name, fn) { await fn(); count++; console.log(`PASS ${name}`) }
  await test('attaching a signed COF stores only the exact file the client was created from', async () => {
    const { createHash } = require('node:crypto')
    const bytes = Buffer.from('%PDF-1.7 signed copy')
    scopeRecord.source = { ...scopeRecord.source, fileName: 'signed.pdf', mimeType: 'application/pdf', sha256: createHash('sha256').update(bytes).digest('hex') }
    const h = harness()
    const other = new File([Buffer.from('%PDF-1.7 a different file')], 'signed.pdf', { type: 'application/pdf' })
    assert.match((await h.action.attachSignedCofAction('00000000-0000-4000-8000-000000000001', form({ signed_cof: other }))).error, /not the COF this client was created from/)
    assert.equal(h.uploads.length, 0)
    assert.deepEqual(await h.action.attachSignedCofAction('00000000-0000-4000-8000-000000000001', form({ signed_cof: new File([bytes], 'renamed.pdf', { type: 'application/pdf' }) })), {})
    assert.deepEqual(h.uploads, [{ bucket: 'signed-cofs', path: `00000000-0000-4000-8000-000000000001/${scopeRecord.source.sha256}.pdf`, type: 'application/pdf', upsert: false, size: bytes.length }])
    assert.deepEqual(h.logs, [['00000000-0000-4000-8000-000000000001', 'attached the signed COF', 'signed.pdf']])
    const denied = harness({ denied: true })
    assert.match((await denied.action.attachSignedCofAction('00000000-0000-4000-8000-000000000001', form({ signed_cof: new File([bytes], 'signed.pdf') }))).error, /client owner/)
  })
  await test('the signed COF route serves the stored file only when its bytes match the recorded SHA-256', async () => {
    const { createHash } = require('node:crypto')
    const bytes = Buffer.from('%PDF-1.7 signed copy')
    const source = { fileName: 'signed.pdf', mimeType: 'application/pdf', sha256: createHash('sha256').update(bytes).digest('hex').toUpperCase() }
    const get = stored => loadTs('src/app/(app)/clients/[id]/signed-cof/route.ts', { '@/lib/supabase/server': { getSessionUser: async () => ({ user: { id: 'member' }, supabase: {
      from() { return { select() { return this }, eq() { return this }, async maybeSingle() { return { data: { source }, error: null } } } },
      storage: { from() { return { async download() { return { data: new Blob([stored]), error: null } } } } },
    } }) } }).GET({ nextUrl: new URL('http://localhost/clients/c/signed-cof') }, { params: Promise.resolve({ id: 'c' }) })
    const ok = await get(bytes)
    assert.equal(ok.status, 200); assert.deepEqual(Buffer.from(await ok.arrayBuffer()), bytes)
    const logged = console.error; let errors = 0; console.error = () => { errors++ }
    try { assert.equal((await get(Buffer.from('%PDF-1.7 edited terms'))).status, 409) } finally { console.error = logged }
    assert.equal(errors, 1)
  })
  await test('fee action requires explicit receipt confirmation and passes only server-owned RPC fields', async () => {
    const h = harness(), data = form({ fee_received_on: '2026-10-01', fee_reference: 'Receipt 12', fee_confirmed: 'false', fee_recorded_by: 'forged' })
    await assert.rejects(h.action.recordFeeAction('client', data), /Confirm the fee/)
    assert.equal(h.calls.length, 0)
    data.set('fee_confirmed', 'true'); await h.action.recordFeeAction('client', data)
    assert.deepEqual(h.calls[0], { name: 'record_implementation_fee', args: { p_client_id: 'client', p_received_on: '2026-10-01', p_reference: 'Receipt 12' } })
    assert.deepEqual(h.logs, [['client', 'recorded fee receipt', '01 Oct 2026']], 'visitors can read Activity, so the payment reference is not logged')
    assert(h.refreshed.includes('/clients/client'))
  })
  await test('each workflow mutation checks client ownership before RPC execution', async () => {
    for (const name of ['recordFeeAction', 'recordClientInputAction', 'publishGoLiveReportAction']) {
      const h = harness({ denied: true }); await assert.rejects(h.action[name]('client', new FormData()), /client owner/); assert.equal(h.calls.length, 0)
    }
  })
  await test('client inputs record only the received date and a note', async () => {
    const h = harness(); await assert.rejects(h.action.recordClientInputAction('client', form({ input_key: 'source-material', received_on: '2026-02-30' })), /valid date/); assert.equal(h.calls.length, 0)
    await h.action.recordClientInputAction('client', form({ input_key: 'source-material', received_on: '2026-10-02', notes: 'Eight formats', requested_on: '2026-10-01' }))
    assert.deepEqual(h.calls[0], { name: 'record_client_input', args: { p_client_id: 'client', p_input_key: 'source-material', p_received_on: '2026-10-02', p_notes: 'Eight formats' } })
    await h.action.recordClientInputAction('client', form({ input_key: 'device-access', received_on: '' }))
    assert.deepEqual(h.calls[1].args, { p_client_id: 'client', p_input_key: 'device-access', p_received_on: null, p_notes: null })
    assert.deepEqual(h.logs.map(log => log[1]), ['marked client input received', 'updated client input'])
    assert.equal(h.logs[0][2], 'Source material')
  })
  await test('database rejection is surfaced and does not report a refreshed success', async () => {
    const h = harness({ error: { code: 'P0001', message: 'Recorded fee receipt cannot be changed or removed.' } })
    await assert.rejects(h.action.recordFeeAction('client', form({ fee_confirmed: 'true', fee_received_on: '2026-10-01', fee_reference: 'R1' })), /cannot be changed/)
    assert.deepEqual(h.refreshed, [])
    assert.deepEqual(h.logs, [], 'a rejected change is not logged')
  })
  await test('report action needs a result for every in-scope row and rebuilds labels from the signed scope', async () => {
    const h = harness()
    const rows = loadTs('src/lib/cof-workflow.ts').getScopeDeliverables(sample.scope).map(item => ({ ...item, status: 'configured', delivered: '', notes: '' }))
    rows[1].status = 'partial'
    const data = form({ summary: 'Configured', outstanding: '', deliveries: JSON.stringify(rows) })
    await assert.rejects(h.action.publishGoLiveReportAction('client', data), /what is outstanding/); assert.equal(h.calls.length, 0)
    rows[1].notes = 'Five users still to be added.'
    rows[0].label = 'Forged label'; rows[0].agreed = 'Forged scope'
    data.set('deliveries', JSON.stringify(rows)); await h.action.publishGoLiveReportAction('client', data)
    assert.equal(h.calls[0].name, 'publish_go_live_report')
    assert.equal(h.calls[0].args.p_deliveries[0].label, 'Locations')
    assert.equal(h.calls[0].args.p_deliveries[0].agreed, '10')
    assert.deepEqual(h.logs, [['client', 'saved the Go-Live Report', undefined]])
  })
  console.log(`${count} workflow action checks passed.`)
}
main().catch(error => { console.error(error); process.exitCode = 1 })
