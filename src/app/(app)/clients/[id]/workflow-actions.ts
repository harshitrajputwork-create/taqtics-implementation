'use server'

import { revalidatePath } from 'next/cache'
import { requireMutation, requireClientOwner, requireSaved } from '@/lib/mutations'
import { dateOnly, requiredText } from '@/lib/validation'
import { parseCofConditions, assertCofConditionsReady } from '@/lib/cof-conditions'
import { validateReportDeliveries } from '@/lib/cof-workflow'
import type { ClientScopeRecord } from '@/lib/cof-types'

async function sessionFor(clientId: string) {
  const session = await requireMutation()
  await requireClientOwner(session, clientId)
  return session
}

function refresh(clientId: string) {
  revalidatePath(`/clients/${clientId}`)
  revalidatePath(`/clients/${clientId}/go-live-report`)
  revalidatePath('/dashboard')
  revalidatePath('/planner')
}

function checkResult(result: { error: { code?: string; message: string } | null }) {
  if (result.error?.code === 'PGRST202') throw new Error('Apply the COF workflow database migration before recording delivery.')
  if (result.error) throw new Error(result.error.message)
}

function optionalText(value: FormDataEntryValue | null, label: string, max: number) {
  return value === null || value === '' ? null : requiredText(value, label, max)
}

export async function recordFeeAction(clientId: string, formData: FormData) {
  const { supabase } = await sessionFor(clientId)
  if (formData.get('fee_confirmed') !== 'true') throw new Error('Confirm the fee was received before recording it.')
  const result = await supabase.rpc('record_implementation_fee', {
    p_client_id: clientId,
    p_received_on: dateOnly(formData.get('fee_received_on'), 'Fee receipt date', false),
    p_reference: requiredText(formData.get('fee_reference'), 'Payment reference', 2000),
  })
  checkResult(result)
  refresh(clientId)
}

export async function saveDependencyAction(clientId: string, formData: FormData) {
  const { supabase } = await sessionFor(clientId)
  const result = await supabase.rpc('save_client_dependency', {
    p_client_id: clientId,
    p_dependency_key: requiredText(formData.get('dependency_id'), 'Dependency', 100),
    p_requested_on: dateOnly(formData.get('requested_on'), 'Requested date'),
    p_due_on: dateOnly(formData.get('due_on'), 'Due date'),
    p_received_on: dateOnly(formData.get('received_on'), 'Received date'),
    p_reference: optionalText(formData.get('reference'), 'Material reference', 2000),
    p_notes: optionalText(formData.get('notes'), 'Dependency notes', 5000),
  })
  checkResult(result)
  refresh(clientId)
}

export async function publishGoLiveReportAction(clientId: string, formData: FormData) {
  const { supabase } = await sessionFor(clientId)
  const record = requireSaved<ClientScopeRecord>(await supabase.from('client_scope').select('*').eq('client_id', clientId).single(), 'load the signed scope')
  const deliveries = validateReportDeliveries(JSON.parse(requiredText(formData.get('deliveries'), 'Delivery entries', 150_000)), record.scope)
  const result = await supabase.rpc('publish_go_live_report', {
    p_client_id: clientId,
    p_summary: requiredText(formData.get('summary'), 'Configured work summary', 5000),
    p_deliveries: deliveries,
    p_outstanding: optionalText(formData.get('outstanding'), 'Outstanding work', 5000) || '',
  })
  checkResult(result)
  refresh(clientId)
}

export async function activateWorkflowAction(clientId: string) {
  const { supabase } = await sessionFor(clientId)
  const record = requireSaved<ClientScopeRecord>(await supabase.from('client_scope').select('*').eq('client_id', clientId).single(), 'load the signed scope')
  if (record.source.agreement?.status !== 'signed') throw new Error('Signing was not recorded for this COF. Upload a signed COF through New client before starting a signed-scope workflow.')
  const conditions = parseCofConditions(record.source.excerpt)
  assertCofConditionsReady(conditions)
  const result = await supabase.rpc('activate_cof_workflow', { p_client_id: clientId, p_conditions: conditions })
  checkResult(result)
  refresh(clientId)
}
