'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { notifyMentions } from '@/lib/notify'
import { requireMutation, requireClientOwner, requireEligibleOwner, requireSaved, actionError, type MutationSession } from '@/lib/mutations'
import { requiredText, dateOnly, normalizedDayRange, httpUrl } from '@/lib/validation'
import { todayIso } from '@/lib/utils'
import { locationCount, scopeLocationCount, ticketSizeFor } from '@/lib/ticket-size'
import { timezoneVsIst } from '@/lib/timezones'
import { SIGNED_COF_BUCKET } from '@/lib/signed-cof'
import type { ClientStatus, StepStatus, DeviationCause } from '@/lib/types'

async function clientSession(clientId: string) {
  const session = await requireMutation()
  await requireClientOwner(session, clientId)
  return session
}

async function logAction(session: MutationSession, clientId: string, action: string, detail?: string) {
  const { data: p } = await session.supabase.from('profiles').select('full_name').eq('id', session.user.id).single()
  const { error } = await session.supabase.from('activity_log').insert({
    client_id: clientId, user_id: session.user.id, user_name: p?.full_name ?? 'Unknown', action, detail: detail ?? null,
  })
  if (error) console.error('Activity log could not be saved:', error.message)
}

async function refreshClient(session: MutationSession, clientId: string) {
  const { error } = await session.supabase.from('clients').update({ last_activity_at: new Date().toISOString() }).eq('id', clientId)
  if (error) console.error('Last activity could not be updated:', error.message)
  revalidatePath(`/clients/${clientId}`)
  revalidatePath('/dashboard')
}

export async function updateStepAction(stepId: string, clientId: string, status: StepStatus, realDate?: string) {
  const session = await clientSession(clientId)
  if (!['not_started', 'in_progress', 'done'].includes(status)) throw new Error('Choose a valid step status.')
  const step = requireSaved<{ step_name: string }>(await session.supabase.from('plan_steps').update({
    status, real_date_completed: status === 'done' ? dateOnly(realDate ?? todayIso(), 'Completion date', false) : null,
  }).eq('id', stepId).eq('client_id', clientId).select('step_name').single(), 'save the step')
  await logAction(session, clientId, status === 'done' ? 'marked step done' : status === 'in_progress' ? 'started step' : 'reset step', step.step_name)
  await refreshClient(session, clientId)
}

export async function updateStepNotesAction(stepId: string, clientId: string, notes: string, clientVisible = false) {
  const session = await clientSession(clientId)
  requireSaved(await session.supabase.from('plan_steps').update({ notes: notes.trim() || null, notes_client_visible: clientVisible }).eq('id', stepId).eq('client_id', clientId).select('id').single(), 'save the step notes')
  await logAction(session, clientId, 'updated step notes')
  await refreshClient(session, clientId)
}

export async function updateStepConfigAction(stepId: string, clientId: string, stepName: string, range: string) {
  const session = await clientSession(clientId)
  const name = requiredText(stepName, 'Step name', 200)
  requireSaved(await session.supabase.from('plan_steps').update({ step_name: name, ideated_day_range: normalizedDayRange(range) }).eq('id', stepId).eq('client_id', clientId).select('id').single(), 'save the step')
  await logAction(session, clientId, 'edited step', name)
  await refreshClient(session, clientId)
}

export async function updateClientStatusAction(clientId: string, statusOverride: ClientStatus | null) {
  const session = await clientSession(clientId)
  if (statusOverride !== null && !['on_track', 'at_risk', 'blocked_on_client'].includes(statusOverride)) throw new Error('Use the handover form to mark a client as handed over.')
  requireSaved(await session.supabase.from('clients').update({ status_override: statusOverride }).eq('id', clientId).select('id').single(), 'save the client status')
  await logAction(session, clientId, 'changed status', statusOverride ?? 'auto')
  await refreshClient(session, clientId)
}

export async function addDeviationEntryAction(clientId: string, note: string, cause: DeviationCause, clientVisible = false, mentionedIds: string[] = []) {
  const session = await clientSession(clientId)
  const content = requiredText(note, 'Deviation note')
  if (!['client_caused', 'internal', 'other'].includes(cause)) throw new Error('Choose a valid cause.')
  const inserted = requireSaved<{ id: string }>(await session.supabase.from('deviation_log').insert({ client_id: clientId, author_id: session.user.id, note: content, cause, client_visible: clientVisible }).select('id').single(), 'add the deviation note')
  await logAction(session, clientId, 'added deviation note')
  if (mentionedIds.length) {
    const [{ data: p }, { data: client }] = await Promise.all([
      session.supabase.from('profiles').select('full_name, email').eq('id', session.user.id).single(),
      session.supabase.from('clients').select('name').eq('id', clientId).single(),
    ])
    await notifyMentions(session.supabase, mentionedIds, session.user.id, p?.full_name ?? p?.email ?? 'Someone', {
      clientId, clientName: client?.name ?? 'a client', context: 'Deviation log', preview: content,
      linkPath: `/clients/${clientId}?tab=plan#dev-${inserted.id}`,
    })
  }
  await refreshClient(session, clientId)
}

export async function setRolloutDateAction(clientId: string, confirmedDate: string, notes?: string) {
  const session = await clientSession(clientId)
  requireSaved(await session.supabase.from('rollout_confirmations').upsert({ client_id: clientId, confirmed_date: dateOnly(confirmedDate, 'Rollout date', false), set_by: session.user.id, notes: notes?.trim() || null }, { onConflict: 'client_id' }).select('id').single(), 'save the rollout date')
  await logAction(session, clientId, 'set rollout date', confirmedDate)
  await refreshClient(session, clientId)
}

export async function markHandedOverAction(clientId: string, kamName: string, handoverDate: string) {
  const session = await clientSession(clientId)
  const name = requiredText(kamName, 'KAM name', 200)
  requireSaved(await session.supabase.from('clients').update({ is_handed_over: true, status_override: 'handed_over', handed_over_to_kam: name, handover_date: dateOnly(handoverDate, 'Handover date', false) }).eq('id', clientId).select('id').single(), 'save the handover')
  await logAction(session, clientId, 'handed over to KAM', name)
  await refreshClient(session, clientId)
}

export async function updateClientNotesAction(clientId: string, notes: string) {
  const session = await clientSession(clientId)
  requireSaved(await session.supabase.from('clients').update({ notes: notes.trim() || null }).eq('id', clientId).select('id').single(), 'save the client notes')
  await logAction(session, clientId, 'updated client notes')
  await refreshClient(session, clientId)
}

export async function updateClientMetaAction(clientId: string, fields: {
  name?: string; industry?: string | null; company_size?: string | null; owner_id?: string | null;
  kickoff_date?: string | null; notes?: string | null; sales_spoc?: string | null;
  country?: string | null; modules?: string[]; account_url?: string | null; billing_type?: string | null;
}) {
  const session = await clientSession(clientId)
  const payload: Record<string, unknown> = {}
  const allowed = ['name', 'industry', 'company_size', 'owner_id', 'kickoff_date', 'notes', 'sales_spoc', 'country', 'modules', 'account_url', 'billing_type'] as const
  for (const key of allowed) if (fields[key] !== undefined) payload[key] = fields[key]
  // Timezone follows the country, and ticket size follows the location count:
  // the signed scope's Locations row, or Company size for clients without one.
  if (fields.country !== undefined) payload.tz_offset = timezoneVsIst(fields.country)
  if (fields.company_size !== undefined) {
    const { data: scopeRecord, error } = await session.supabase.from('client_scope').select('scope').eq('client_id', clientId).maybeSingle()
    if (error && !['42P01', 'PGRST205'].includes(error.code)) throw new Error('Could not load the COF scope. Please try again.')
    const scope = (scopeRecord?.scope ?? null) as { version?: number; items?: { label: string; included: boolean; quantity: string }[] } | null
    payload.ticket_size = ticketSizeFor(scope?.version === 2 && scope.items ? scopeLocationCount({ items: scope.items }) : locationCount(fields.company_size))
  }
  if (fields.name !== undefined) payload.name = requiredText(fields.name, 'Client name', 200)
  if (fields.kickoff_date !== undefined) payload.kickoff_date = dateOnly(fields.kickoff_date, 'Kickoff date')
  if (fields.account_url !== undefined) payload.account_url = httpUrl(fields.account_url, 'Account URL')
  if (fields.owner_id !== undefined && session.role !== 'admin' && fields.owner_id !== session.user.id) throw new Error('Only admins can reassign a client.')
  if (fields.owner_id) await requireEligibleOwner(session, fields.owner_id)
  if (fields.billing_type && !['User-wise', 'Store-wise'].includes(fields.billing_type)) throw new Error('Choose a valid billing type.')
  requireSaved(await session.supabase.from('clients').update(payload).eq('id', clientId).select('id').single(), 'save the client details')
  await logAction(session, clientId, 'updated client details')
  await refreshClient(session, clientId)
}

export async function deleteClientAction(clientId: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation('admin')
    requireSaved(await supabase.from('clients').delete().eq('id', clientId).select('id').single(), 'delete the client')
    // The client is gone; its stored signed COF goes with it.
    const { data: files } = await supabase.storage.from(SIGNED_COF_BUCKET).list(clientId)
    if (files?.length) {
      const { error } = await supabase.storage.from(SIGNED_COF_BUCKET).remove(files.map(file => `${clientId}/${file.name}`))
      if (error) console.error('Signed COF file could not be removed:', error.message)
    }
  } catch (error) { return actionError(error) }
  revalidatePath('/dashboard')
  redirect('/dashboard')
}

function spocFields(fields: { name: string; email?: string; department?: string; notes?: string }) {
  return { name: requiredText(fields.name, 'Contact name', 200), email: fields.email?.trim() || null, department: fields.department?.trim() || null, notes: fields.notes?.trim() || null }
}

export async function addSpocAction(clientId: string, fields: { name: string; email?: string; department?: string; notes?: string }) {
  const session = await clientSession(clientId)
  const { data: last, error } = await session.supabase.from('client_spocs').select('sort_order').eq('client_id', clientId).order('sort_order', { ascending: false }).limit(1)
  if (error) throw new Error('Could not load contacts. Refresh and try again.')
  requireSaved(await session.supabase.from('client_spocs').insert({ client_id: clientId, ...spocFields(fields), sort_order: (last?.[0]?.sort_order ?? 0) + 1 }).select('id').single(), 'add the contact')
  revalidatePath(`/clients/${clientId}`)
}

export async function updateSpocAction(spocId: string, clientId: string, fields: { name: string; email?: string; department?: string; notes?: string }) {
  const { supabase } = await clientSession(clientId)
  requireSaved(await supabase.from('client_spocs').update(spocFields(fields)).eq('id', spocId).eq('client_id', clientId).select('id').single(), 'save the contact')
  revalidatePath(`/clients/${clientId}`)
}

export async function deleteSpocAction(spocId: string, clientId: string) {
  const { supabase } = await clientSession(clientId)
  requireSaved(await supabase.from('client_spocs').delete().eq('id', spocId).eq('client_id', clientId).select('id').single(), 'delete the contact')
  revalidatePath(`/clients/${clientId}`)
}

export async function upsertPersonalNoteAction(clientId: string, content: string) {
  const { supabase, user } = await requireMutation('personal')
  requireSaved(await supabase.from('personal_notes').upsert({ client_id: clientId, user_id: user.id, content, updated_at: new Date().toISOString() }, { onConflict: 'client_id,user_id' }).select('id').single(), 'save the personal note')
}

export async function addClientNoteAction(clientId: string, content: string, isPersonal: boolean, deadline: string | null, mentionedIds: string[] = []) {
  const session = await requireMutation()
  if (!isPersonal) await requireClientOwner(session, clientId)
  const text = requiredText(content, 'Note')
  const [{ data: p }, { data: client }] = await Promise.all([
    session.supabase.from('profiles').select('full_name, email').eq('id', session.user.id).single(),
    session.supabase.from('clients').select('name').eq('id', clientId).single(),
  ])
  if (!client) throw new Error('This client could not be found. Refresh and try again.')
  const authorName = p?.full_name ?? p?.email ?? 'Someone'
  const inserted = requireSaved<{ id: string }>(await session.supabase.from('client_notes').insert({ client_id: clientId, author_id: session.user.id, author_name: authorName, content: text, is_personal: isPersonal, deadline: dateOnly(deadline, 'Deadline'), mentioned_ids: isPersonal ? [] : mentionedIds }).select('id').single(), 'add the note')
  if (!isPersonal && mentionedIds.length) await notifyMentions(session.supabase, mentionedIds, session.user.id, authorName, { clientId, clientName: client?.name ?? 'a client', context: 'Team note', preview: text, linkPath: `/clients/${clientId}?tab=notes#note-${inserted.id}` })
  await refreshClient(session, clientId)
  revalidatePath('/planner')
}

export async function deleteClientNoteAction(noteId: string, clientId: string) {
  const { supabase, user } = await requireMutation()
  requireSaved(await supabase.from('client_notes').delete().eq('id', noteId).eq('client_id', clientId).eq('author_id', user.id).select('id').single(), 'delete the note')
  revalidatePath(`/clients/${clientId}`)
  revalidatePath('/planner')
}

export async function toggleNoteDeadlineDoneAction(noteId: string, clientId: string, done: boolean) {
  const { supabase, user } = await requireMutation()
  requireSaved(await supabase.from('client_notes').update({ deadline_done: done }).eq('id', noteId).eq('client_id', clientId).eq('author_id', user.id).select('id').single(), 'update the note deadline')
  revalidatePath(`/clients/${clientId}`)
  revalidatePath('/planner')
}
