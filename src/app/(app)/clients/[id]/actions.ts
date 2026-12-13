'use server'

import { revalidatePath } from 'next/cache'
import { checkedNoteImages, removeNoteImages } from '@/lib/note-images-server'
import { goLiveMessage } from '@/lib/go-live-email'
import { handoverBlockedReason } from '@/lib/handover'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { pushPendingNotes, deleteHubspotNoteCopy } from '@/lib/hubspot-sync'
import { notifyMentions } from '@/lib/notify'
import { requireMutation, requireClientOwner, requireEligibleOwner, requireSaved, actionError, logAction, type MutationSession } from '@/lib/mutations'
import { requiredText, dateOnly, normalizedDayRange, httpUrl } from '@/lib/validation'
import { todayIso, formatDate } from '@/lib/utils'
import { locationCount, scopeLocationCount, ticketSizeFor } from '@/lib/ticket-size'
import { SIGNED_COF_BUCKET } from '@/lib/signed-cof'
import { OPERATIONS_GROUPS } from '@/lib/store-counts'
import { sendEmail, FINANCE_EMAIL, APP_URL } from '@/lib/email'
import { contactFields, type ContactInput } from '@/lib/contacts'
import type { ClientStatus, StepStatus, DeviationCause } from '@/lib/types'

async function clientSession(clientId: string) {
  const session = await requireMutation()
  await requireClientOwner(session, clientId)
  return session
}

async function refreshClient(session: MutationSession, clientId: string) {
  const { error } = await session.supabase.from('clients').update({ last_activity_at: new Date().toISOString() }).eq('id', clientId)
  if (error) console.error('Last activity could not be updated:', error.message)
  revalidatePath(`/clients/${clientId}`)
  revalidatePath('/dashboard')
}

export async function updateStepAction(stepId: string, clientId: string, status: StepStatus, realDate?: string) {
  const session = await clientSession(clientId)
  if (!['not_started', 'in_progress', 'done'].includes(status)) throw new Error('Choose a valid task status.')
  const step = requireSaved<{ step_name: string }>(await session.supabase.from('plan_steps').update({
    status, real_date_completed: status === 'done' ? dateOnly(realDate ?? todayIso(), 'Completion date', false) : null,
  }).eq('id', stepId).eq('client_id', clientId).select('step_name').single(), 'save the task')
  await logAction(session, clientId, status === 'done' ? 'marked task done' : status === 'in_progress' ? 'started task' : 'reset task', step.step_name)
  await refreshClient(session, clientId)
}

export async function updateStepNotesAction(stepId: string, clientId: string, notes: string, clientVisible = false) {
  const session = await clientSession(clientId)
  requireSaved(await session.supabase.from('plan_steps').update({ notes: notes.trim() || null, notes_client_visible: clientVisible }).eq('id', stepId).eq('client_id', clientId).select('id').single(), 'save the task notes')
  await logAction(session, clientId, 'updated task notes')
  await refreshClient(session, clientId)
}

export async function updateStepConfigAction(stepId: string, clientId: string, stepName: string, range: string) {
  const session = await clientSession(clientId)
  const name = requiredText(stepName, 'Task name', 200)
  requireSaved(await session.supabase.from('plan_steps').update({ step_name: name, ideated_day_range: normalizedDayRange(range) }).eq('id', stepId).eq('client_id', clientId).select('id').single(), 'save the task')
  await logAction(session, clientId, 'edited task', name)
  await refreshClient(session, clientId)
}

export async function updateClientStatusAction(clientId: string, statusOverride: ClientStatus | null) {
  const session = await clientSession(clientId)
  if (statusOverride !== null && !['on_track', 'at_risk', 'blocked_on_client'].includes(statusOverride)) throw new Error('Use the handover form to mark a client as handed over.')
  requireSaved(await session.supabase.from('clients').update({ status_override: statusOverride }).eq('id', clientId).select('id').single(), 'save the client status')
  const labels: Record<string, string> = { on_track: 'On track', at_risk: 'At risk', blocked_on_client: 'Blocked on client' }
  await logAction(session, clientId, 'changed status', statusOverride ? labels[statusOverride] : 'Automatic')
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

/**
 * Saves the go-live date (stored in rollout_confirmations). Billing starts from it, so a new or
 * changed date is emailed to finance. Returns whether that email went out; null when the date
 * did not change.
 */
export async function setRolloutDateAction(clientId: string, confirmedDate: string, notes?: string): Promise<{ emailed: boolean | null }> {
  const session = await clientSession(clientId)
  const date = dateOnly(confirmedDate, 'Go-live date', false)
  if (!date) throw new Error('Choose the go-live date.')
  const { data: previous } = await session.supabase.from('rollout_confirmations').select('confirmed_date').eq('client_id', clientId).maybeSingle()
  requireSaved(await session.supabase.from('rollout_confirmations').upsert({ client_id: clientId, confirmed_date: date, set_by: session.user.id, notes: notes?.trim() || null }, { onConflict: 'client_id' }).select('id').single(), 'save the go-live date')
  await logAction(session, clientId, 'set go-live date', formatDate(confirmedDate))
  await refreshClient(session, clientId)
  if (previous?.confirmed_date === date) return { emailed: null }
  return { emailed: await emailGoLive(session, clientId, date, previous?.confirmed_date ?? null, notes?.trim() || null) }
}

async function emailGoLive(session: MutationSession, clientId: string, date: string, previousDate: string | null, notes: string | null) {
  const [{ data: client }, { data: counts }, { data: me }] = await Promise.all([
    session.supabase.from('clients').select('name, account_url, sales_spoc, modules, ticket_size, billing_type, country, owner:profiles!owner_id(full_name, email)').eq('id', clientId).single(),
    session.supabase.from('store_counts').select('snapshot_date, functional').eq('client_id', clientId).order('snapshot_date', { ascending: false }).limit(1),
    session.supabase.from('profiles').select('full_name, email').eq('id', session.user.id).single(),
  ])
  if (!client) return false
  const owner = client.owner as unknown as { full_name: string | null; email: string } | null
  const stores = counts?.[0]
  const rows: [string, string][] = [
    ['Client', client.name],
    ['Go-live date', formatDate(date) + (previousDate ? ` (changed from ${formatDate(previousDate)})` : '')],
    ['Functional stores', stores ? `${stores.functional} (as of ${formatDate(stores.snapshot_date)})` : 'Not recorded yet'],
    ['Billing type', client.billing_type || '—'],
    ['Ticket size', client.ticket_size || '—'],
    ['Modules', (client.modules ?? []).join(', ') || '—'],
    ['Country', client.country || '—'],
    ['Account', client.account_url || '—'],
    ['Sales SPOC', client.sales_spoc || '—'],
    ['Implementation owner', owner?.full_name || owner?.email || '—'],
    ['Notes', notes || '—'],
    ['Set by', me?.full_name || me?.email || '—'],
  ]
  const subject = `${previousDate ? 'Go-live date changed' : 'Go-live'}: ${client.name} on ${formatDate(date)}`
  const link = `${APP_URL}/clients/${clientId}`
  const intro = `${client.name} ${previousDate ? 'has a new go-live date' : 'has gone live'}. Billing can start from the go-live date.`
  return sendEmail({ to: FINANCE_EMAIL, subject, ...goLiveMessage({ intro, rows, link, linkLabel: `Open ${client.name} in Taqtics Implementation` }) })
}

export async function markHandedOverAction(clientId: string, kamName: string, handoverDate: string) {
  const session = await clientSession(clientId)
  const name = requiredText(kamName, 'Account manager name', 200)
  const blocked = await handoverBlockedReason(session.supabase, clientId)
  if (blocked) throw new Error(blocked)
  requireSaved(await session.supabase.from('clients').update({ is_handed_over: true, status_override: 'handed_over', handed_over_to_kam: name, handover_date: dateOnly(handoverDate, 'Handover date', false) }).eq('id', clientId).select('id').single(), 'save the handover')
  await logAction(session, clientId, 'handed over to account manager', name)
  await refreshClient(session, clientId)
}

export async function updateClientMetaAction(clientId: string, fields: {
  name?: string; industry?: string | null; company_size?: string | null; owner_id?: string | null;
  kickoff_date?: string | null; notes?: string | null; sales_spoc?: string | null;
  country?: string | null; modules?: string[]; account_url?: string | null; billing_type?: string | null;
  operations_group?: string | null;
}) {
  const session = await clientSession(clientId)
  const payload: Record<string, unknown> = {}
  const allowed = ['name', 'industry', 'company_size', 'owner_id', 'kickoff_date', 'notes', 'sales_spoc', 'country', 'modules', 'account_url', 'billing_type', 'operations_group'] as const
  for (const key of allowed) if (fields[key] !== undefined) payload[key] = fields[key]
  // Timezone follows the country, and ticket size follows the location count:
  // the signed scope's Locations row, or Company size for clients without one.
  if (fields.company_size !== undefined) {
    const { data: scopeRecord, error } = await session.supabase.from('client_scope').select('scope').eq('client_id', clientId).maybeSingle()
    if (error && !['42P01', 'PGRST205'].includes(error.code)) throw new Error('Could not load the COF scope. Try again.')
    const scope = (scopeRecord?.scope ?? null) as { version?: number; items?: { label: string; included: boolean; quantity: string }[] } | null
    payload.ticket_size = ticketSizeFor(scope?.version === 2 && scope.items ? scopeLocationCount({ items: scope.items }) : locationCount(fields.company_size))
  }
  if (fields.name !== undefined) payload.name = requiredText(fields.name, 'Client name', 200)
  if (fields.kickoff_date !== undefined) payload.kickoff_date = dateOnly(fields.kickoff_date, 'Kickoff date')
  if (fields.account_url !== undefined) payload.account_url = httpUrl(fields.account_url, 'Account URL')
  if (fields.owner_id !== undefined && session.role !== 'admin' && fields.owner_id !== session.user.id) throw new Error('Only admins can reassign a client.')
  if (fields.owner_id) await requireEligibleOwner(session, fields.owner_id)
  if (fields.billing_type && !['User-wise', 'Store-wise'].includes(fields.billing_type)) throw new Error('Choose a valid billing type.')
  if (fields.operations_group && !OPERATIONS_GROUPS.includes(fields.operations_group)) throw new Error('Choose a valid operations group.')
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

export async function addSpocAction(clientId: string, fields: ContactInput) {
  const session = await clientSession(clientId)
  const { data: last, error } = await session.supabase.from('client_spocs').select('sort_order').eq('client_id', clientId).order('sort_order', { ascending: false }).limit(1)
  if (error) throw new Error('Could not load contacts. Refresh and try again.')
  requireSaved(await session.supabase.from('client_spocs').insert({ client_id: clientId, ...contactFields(fields), sort_order: (last?.[0]?.sort_order ?? 0) + 1 }).select('id').single(), 'add the contact')
  revalidatePath(`/clients/${clientId}`)
}

export async function updateSpocAction(spocId: string, clientId: string, fields: ContactInput) {
  const { supabase } = await clientSession(clientId)
  requireSaved(await supabase.from('client_spocs').update(contactFields(fields)).eq('id', spocId).eq('client_id', clientId).select('id').single(), 'save the contact')
  revalidatePath(`/clients/${clientId}`)
}

export async function deleteSpocAction(spocId: string, clientId: string) {
  const { supabase } = await clientSession(clientId)
  requireSaved(await supabase.from('client_spocs').delete().eq('id', spocId).eq('client_id', clientId).select('id').single(), 'delete the contact')
  revalidatePath(`/clients/${clientId}`)
}

export async function addClientNoteAction(
  clientId: string, content: string, isPersonal: boolean, deadline: string | null, mentionedIds: string[] = [],
  options: { team?: 'sales' | 'impl'; kind?: 'note' | 'meeting' | 'call' | 'email'; spokeWith?: string | null; blocker?: boolean; images?: string[] } = {},
) {
  // Sales and implementation both write notes on any account.
  const session = await requireMutation()
  const images = await checkedNoteImages(clientId, options.images)
  // A screenshot on its own is a note too; a blocker still needs words.
  const text = images.length && !content.trim() && !options.blocker ? '' : requiredText(content, 'Note')
  if (options.team && !['sales', 'impl'].includes(options.team)) throw new Error('Choose Sales or IMPL note.')
  if (options.kind && !['note', 'meeting', 'call', 'email'].includes(options.kind)) throw new Error('Choose a note type.')
  const spokeWith = options.spokeWith?.trim() || null
  if (spokeWith && spokeWith.length > 200) throw new Error('Keep the contact name under 200 characters.')
  const [{ data: p }, { data: client }] = await Promise.all([
    session.supabase.from('profiles').select('full_name, email').eq('id', session.user.id).single(),
    session.supabase.from('clients').select('name').eq('id', clientId).single(),
  ])
  if (!client) throw new Error('This client could not be found. Refresh and try again.')
  const authorName = p?.full_name ?? p?.email ?? 'Someone'
  const inserted = requireSaved<{ id: string }>(await session.supabase.from('client_notes').insert({ client_id: clientId, author_id: session.user.id, content: text, is_personal: isPersonal, deadline: dateOnly(deadline, 'Deadline'), mentioned_ids: isPersonal ? [] : mentionedIds,
    note_team: isPersonal ? null : options.team ?? null, note_kind: options.kind ?? null, spoke_with: spokeWith, is_blocker: !isPersonal && !!options.blocker, image_paths: images }).select('id').single(), 'add the note')
  if (!isPersonal) after(() => pushPendingNotes({ kind: 'client', id: clientId }))
  // A blocker note raises the account's red flag with the same text.
  if (!isPersonal && options.blocker) {
    const { error } = await session.supabase.rpc('set_account_flag', { p_kind: 'client', p_id: clientId, p_flagged: true, p_note: text.slice(0, 1000) })
    if (error) throw new Error('The note was posted, but the flag could not be raised. Try the flag button.')
  }
  if (!isPersonal && mentionedIds.length) await notifyMentions(session.supabase, mentionedIds, session.user.id, authorName, { clientId, clientName: client?.name ?? 'a client', context: 'Team note', preview: text || `Shared ${images.length === 1 ? 'a screenshot' : `${images.length} screenshots`}`, linkPath: `/clients/${clientId}#note-${inserted.id}` })
  await refreshClient(session, clientId)
  revalidatePath('/planner')
}

export async function deleteClientNoteAction(noteId: string, clientId: string): Promise<{ hubspotWarning?: string }> {
  const { supabase, user } = await requireMutation()
  const { data: copy } = await supabase.from('client_notes').select('hubspot_note_id').eq('id', noteId).eq('client_id', clientId).eq('author_id', user.id).maybeSingle()
  const removed = requireSaved<{ image_paths: string[] | null }>(await supabase.from('client_notes').delete().eq('id', noteId).eq('client_id', clientId).eq('author_id', user.id).select('image_paths').single(), 'delete the note')
  await removeNoteImages(removed.image_paths)
  revalidatePath(`/clients/${clientId}`)
  revalidatePath('/planner')
  const unlinked = await deleteHubspotNoteCopy(copy?.hubspot_note_id ?? null).catch(() => false)
  return unlinked ? {} : { hubspotWarning: 'Deleted here. The copy in HubSpot could not be removed; delete it there.' }
}

export async function toggleNoteDeadlineDoneAction(noteId: string, clientId: string, done: boolean) {
  const { supabase, user } = await requireMutation()
  requireSaved(await supabase.from('client_notes').update({ deadline_done: done }).eq('id', noteId).eq('client_id', clientId).eq('author_id', user.id).select('id').single(), 'update the note deadline')
  revalidatePath(`/clients/${clientId}`)
  revalidatePath('/planner')
}
