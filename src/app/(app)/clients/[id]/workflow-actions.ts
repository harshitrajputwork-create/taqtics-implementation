'use server'

import { revalidatePath } from 'next/cache'
import { requireMutation, requireClientOwner, requireSaved, actionError } from '@/lib/mutations'
import { dateOnly, requiredText } from '@/lib/validation'
import { validateReportDeliveries } from '@/lib/cof-workflow'
import type { ClientScopeRecord } from '@/lib/cof-types'
import { validateCofUploadSize } from '@/lib/cof-upload'
import { sha256Hex, storeSignedCof } from '@/lib/signed-cof'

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

export async function recordClientInputAction(clientId: string, formData: FormData) {
  const { supabase } = await sessionFor(clientId)
  const result = await supabase.rpc('record_client_input', {
    p_client_id: clientId,
    p_input_key: requiredText(formData.get('input_key'), 'Client input', 100),
    p_received_on: dateOnly(formData.get('received_on'), 'Received date'),
    p_notes: optionalText(formData.get('notes'), 'Notes', 5000),
  })
  checkResult(result)
  refresh(clientId)
}

export async function publishGoLiveReportAction(clientId: string, formData: FormData) {
  const { supabase } = await sessionFor(clientId)
  const record = requireSaved<ClientScopeRecord>(await supabase.from('client_scope').select('*').eq('client_id', clientId).single(), 'load the signed scope')
  const deliveries = validateReportDeliveries(JSON.parse(requiredText(formData.get('deliveries'), 'Delivery results', 150_000)), record.scope)
  const result = await supabase.rpc('publish_go_live_report', {
    p_client_id: clientId,
    p_summary: requiredText(formData.get('summary'), 'Summary', 5000),
    p_deliveries: deliveries,
    p_outstanding: optionalText(formData.get('outstanding'), 'Outstanding work', 5000) || '',
  })
  checkResult(result)
  refresh(clientId)
}

/** Stores the signed COF for a client created before files were kept, or whose upload failed. */
export async function attachSignedCofAction(clientId: string, formData: FormData): Promise<{ error?: string }> {
  try {
    const { supabase } = await sessionFor(clientId)
    const file = formData.get('signed_cof')
    if (!(file instanceof File) || !file.size) throw new Error('Choose the signed COF file.')
    validateCofUploadSize(file)
    const { data, error } = await supabase.from('client_scope').select('source').eq('client_id', clientId).maybeSingle()
    if (error || !data) throw new Error('This client has no COF scope to match the file against.')
    const source = (data as Pick<ClientScopeRecord, 'source'>).source
    if (await sha256Hex(file) !== source.sha256) throw new Error(`This is not the COF this client was created from (${source.fileName}). Choose that exact file.`)
    await storeSignedCof(supabase, clientId, source, file)
    revalidatePath(`/clients/${clientId}`)
    return {}
  } catch (error) { return actionError(error) }
}
