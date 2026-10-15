const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')
const sample = loadTs('src/lib/cof-workflow-demo.ts').getMockCofWorkflow('demo-cof-workflow')
const scopeRecord = { source: { ...sample.source, agreement: { status: 'signed' } }, scope: sample.scope }
function harness({ error = null, denied = false } = {}) {
  const calls = [], refreshed = []
  const supabase = {
    from() { return { select() { return this }, eq() { return this }, async single() { return { data: scopeRecord, error: null } } } },
    async rpc(name, args) { calls.push({ name, args }); return { data: null, error } },
  }
  const action = loadTs('src/app/(app)/clients/[id]/workflow-actions.ts', {
    'next/cache': { revalidatePath(value) { refreshed.push(value) } },
    '@/lib/mutations': {
      requireMutation: async () => ({ supabase, user: { id: 'owner' }, role: 'member' }),
      requireClientOwner: async () => { if (denied) throw new Error('Only the client owner or an admin can make this change.') },
      requireSaved: ({ data }) => data,
    },
  })
  return { action, calls, refreshed }
}
function form(values) { const result = new FormData(); for (const [key, value] of Object.entries(values)) result.set(key, value); return result }
async function main() {
  let count = 0
  async function test(name, fn) { await fn(); count++; console.log(`PASS ${name}`) }
  await test('fee action requires explicit receipt confirmation and passes only server-owned RPC fields', async () => {
    const h = harness(), data = form({ fee_received_on: '2026-10-01', fee_reference: 'Receipt 12', fee_confirmed: 'false', fee_recorded_by: 'forged' })
    await assert.rejects(h.action.recordFeeAction('client', data), /Confirm the fee/)
    assert.equal(h.calls.length, 0)
    data.set('fee_confirmed', 'true'); await h.action.recordFeeAction('client', data)
    assert.deepEqual(h.calls[0], { name: 'record_implementation_fee', args: { p_client_id: 'client', p_received_on: '2026-10-01', p_reference: 'Receipt 12' } })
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
  })
  await test('database rejection is surfaced and does not report a refreshed success', async () => {
    const h = harness({ error: { code: 'P0001', message: 'Recorded fee receipt cannot be changed or removed.' } })
    await assert.rejects(h.action.recordFeeAction('client', form({ fee_confirmed: 'true', fee_received_on: '2026-10-01', fee_reference: 'R1' })), /cannot be changed/)
    assert.deepEqual(h.refreshed, [])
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
  })
  console.log(`${count} workflow action checks passed.`)
}
main().catch(error => { console.error(error); process.exitCode = 1 })
