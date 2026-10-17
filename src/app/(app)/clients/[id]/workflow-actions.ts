'use server'

import { revalidatePath } from 'next/cache'
import { requireMutation, requireClientOwner, requireSaved, actionError, databaseErrorDetail, logAction } from '@/lib/mutations'
import { formatDate } from '@/lib/utils'
import { dateOnly, requiredText } from '@/lib/validation'
import { validateReportDeliveries } from '@/lib/cof-workflow'
import type { ClientScopeRecord } from '@/lib/cof-types'
import { validateCofUploadSize } from '@/lib/cof-upload'
import { storeSignedCof } from '@/lib/signed-cof'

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
  if (result.error?.code === 'PGRST202') throw new Error('Apply the latest database migration before recording onboarding.')
  if (result.error) throw new Error(result.error.code === 'P0001' ? result.error.message : `Could not save the change. ${databaseErrorDetail(result.error)}`)
}

function optionalText(value: FormDataEntryValue | null, label: string, max: number) {
  return value === null || value === '' ? null : requiredText(value, label, max)
}

export async function recordFeeAction(clientId: string, formData: FormData) {
  const session = await sessionFor(clientId)
  if (formData.get('fee_confirmed') !== 'true') throw new Error('Confirm the fee was received before recording it.')
  const receivedOn = dateOnly(formData.get('fee_received_on'), 'Fee receipt date', false)
  const reference = requiredText(formData.get('fee_reference'), 'Payment reference', 2000)
  checkResult(await session.supabase.rpc('record_implementation_fee', { p_client_id: clientId, p_received_on: receivedOn, p_reference: reference }))
  // Visitors can read Activity; the payment reference stays in the member-only delivery record.
  await logAction(session, clientId, 'recorded fee receipt', formatDate(receivedOn))
  refresh(clientId)
}

export async function recordClientInputAction(clientId: string, formData: FormData) {
  const session = await sessionFor(clientId)
  const inputKey = requiredText(formData.get('input_key'), 'Client input', 100)
  const receivedOn = dateOnly(formData.get('received_on'), 'Received date')
  checkResult(await session.supabase.rpc('record_client_input', {
    p_client_id: clientId,
    p_input_key: inputKey,
    p_received_on: receivedOn,
    p_notes: optionalText(formData.get('notes'), 'Notes', 5000),
  }))
  const { data: input } = await session.supabase.from('client_dependencies').select('label').eq('client_id', clientId).eq('dependency_key', inputKey).maybeSingle()
  await logAction(session, clientId, receivedOn ? 'marked client input received' : 'updated client input', input?.label ?? inputKey)
  refresh(clientId)
}

export async function publishGoLiveReportAction(clientId: string, formData: FormData) {
  const session = await sessionFor(clientId), { supabase } = session
  const record = requireSaved<ClientScopeRecord>(await supabase.from('client_scope').select('*').eq('client_id', clientId).single(), 'load the signed scope')
  const deliveries = validateReportDeliveries(JSON.parse(requiredText(formData.get('deliveries'), 'Delivery results', 150_000)), record.scope)
  const result = await supabase.rpc('publish_go_live_report', {
    p_client_id: clientId,
    p_summary: requiredText(formData.get('summary'), 'Summary', 5000),
    p_deliveries: deliveries,
    p_outstanding: optionalText(formData.get('outstanding'), 'Outstanding work', 5000) || '',
  })
  checkResult(result)
  await logAction(session, clientId, 'saved the Go-Live Report')
  refresh(clientId)
}

/** Stores the signed COF for a client created before files were kept, or whose upload failed. */
export async function attachSignedCofAction(clientId: string, formData: FormData): Promise<{ error?: string }> {
  try {
    const session = await sessionFor(clientId), { supabase } = session
    const file = formData.get('signed_cof')
    if (!(file instanceof File) || !file.size) throw new Error('Choose the signed COF file.')
    validateCofUploadSize(file)
    const { data, error } = await supabase.from('client_scope').select('source').eq('client_id', clientId).maybeSingle()
    if (error || !data) throw new Error('This client has no COF scope to match the file against.')
    const source = (data as Pick<ClientScopeRecord, 'source'>).source
    await storeSignedCof(clientId, source, file)
    await logAction(session, clientId, 'attached the signed COF', source.fileName)
    revalidatePath(`/clients/${clientId}`)
    return {}
  } catch (error) { return actionError(error) }
}

/** Records when the saved Go-Live Report went to the client, and when they acknowledged it. */
export async function recordReportShareAction(clientId: string, formData: FormData) {
  const session = await sessionFor(clientId), { supabase } = session
  const sentOn = dateOnly(formData.get('sent_on'), 'Sent on', false)
  const sentTo = requiredText(formData.get('sent_to'), 'Sent to', 320)
  const acknowledgedOn = dateOnly(formData.get('acknowledged_on'), 'Acknowledged on')
  if (acknowledgedOn && sentOn && acknowledgedOn < sentOn) throw new Error('The acknowledgement date must be on or after the date it was sent.')
  checkResult(await supabase.from('go_live_report_shares').upsert({ client_id: clientId, sent_on: sentOn, sent_to: sentTo, acknowledged_on: acknowledgedOn }))
  await logAction(session, clientId, acknowledgedOn ? 'recorded the client acknowledging the Go-Live Report' : 'recorded sending the Go-Live Report', sentTo)
  refresh(clientId)
}
