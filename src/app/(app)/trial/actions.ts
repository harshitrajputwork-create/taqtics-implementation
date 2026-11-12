'use server'

import { requireMutation, requireEligibleOwner, requireSaved, actionError } from '@/lib/mutations'
import { requiredText, dateOnly, httpUrl, demoCredentials } from '@/lib/validation'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { notifyMentions } from '@/lib/notify'
import type { TrialStatus, TrialSentiment, DemoCredential } from '@/lib/types'
import { TRIAL_SENTIMENTS, TRIAL_STATUSES } from '@/lib/trials'

export async function addTrialAccountAction(fields: {
  name: string
  trialUrl?: string
  salesSpoc?: string
  country?: string
  companySize?: string
  industry?: string
  trialStartDate?: string
}): Promise<{ error?: string; id?: string }> {
  try {
  const { supabase, user } = await requireMutation()
  const name = requiredText(fields.name, 'Trial account name', 200)

  const { data, error } = await supabase
    .from('trial_accounts')
    .insert({
      name,
      trial_url: httpUrl(fields.trialUrl, 'Trial URL'),
      sales_spoc: fields.salesSpoc || null,
      country: fields.country || null,
      company_size: fields.companySize?.trim() || null,
      industry: fields.industry ? requiredText(fields.industry, 'Sector', 120) : null,
      trial_start_date: dateOnly(fields.trialStartDate, 'Trial start date'),
      owner_id: user.id,
      created_by: user.id,
    })
    .select('id')
    .single()

  const { id } = requireSaved<{ id: string }>({ data, error }, 'create the trial account')
  revalidatePath('/trial')
  return { id }
  } catch (error) { return actionError(error) }
}

export async function updateTrialAccountAction(
  id: string,
  fields: {
    name?: string
    trialUrl?: string | null
    salesSpoc?: string | null
    country?: string | null
    companySize?: string | null
    industry?: string | null
    salesRemark?: string | null
    lostReason?: string | null
    clientSentiment?: TrialSentiment | null
    modules?: string[]
    useCaseNotes?: string | null
    demoCredentials?: DemoCredential[]
    demoCredentialColumns?: string[]
    status?: TrialStatus
    trialStartDate?: string | null
    trialEndDate?: string | null
    ownerId?: string | null
  },
): Promise<{ error?: string }> {
  try {
  const session = await requireMutation()
  const { supabase } = session

  const payload: Record<string, unknown> = {}
  if (fields.name !== undefined) payload.name = requiredText(fields.name, 'Trial account name', 200)
  if (fields.trialUrl !== undefined) payload.trial_url = httpUrl(fields.trialUrl, 'Trial URL')
  if (fields.salesSpoc !== undefined) payload.sales_spoc = fields.salesSpoc || null
  if (fields.country !== undefined) payload.country = fields.country || null
  if (fields.companySize !== undefined) payload.company_size = fields.companySize?.trim() || null
  if (fields.industry !== undefined) payload.industry = fields.industry ? requiredText(fields.industry, 'Sector', 120) : null
  if (fields.salesRemark !== undefined) payload.sales_remark = fields.salesRemark?.trim() ? requiredText(fields.salesRemark, 'Sales remark', 2000) : null
  if (fields.lostReason !== undefined) payload.lost_reason = fields.lostReason?.trim() ? requiredText(fields.lostReason, 'Lost remark', 2000) : null
  if (fields.clientSentiment !== undefined) {
    if (fields.clientSentiment !== null && !TRIAL_SENTIMENTS.some(item => item.value === fields.clientSentiment)) throw new Error('Choose how the client felt about the trial.')
    payload.client_sentiment = fields.clientSentiment
  }
  if (fields.modules !== undefined) payload.modules = fields.modules
  if (fields.useCaseNotes !== undefined) payload.use_case_notes = fields.useCaseNotes?.trim() || null
  const credentials = fields.demoCredentials === undefined ? undefined : demoCredentials(fields.demoCredentials)
  if (fields.demoCredentialColumns !== undefined) {
    const columns: unknown = fields.demoCredentialColumns
    if (!Array.isArray(columns) || columns.length > 20 || columns.some(column => typeof column !== 'string' || column.length > 100)) throw new Error('Use up to 20 login columns with names of up to 100 characters.')
    payload.demo_credential_columns = columns
  }
  if (fields.status !== undefined) {
    if (!TRIAL_STATUSES.includes(fields.status)) throw new Error('Choose a valid trial status.')
    // A completed trial records when it ended; that date stops its day count.
    if (fields.status === 'Completed' && !fields.trialEndDate) throw new Error('Choose the date the trial was completed.')
    if (fields.status === 'Converted') throw new Error('Use Convert to implementation to link this trial to a client.')
    payload.status = fields.status
  }
  if (fields.trialStartDate !== undefined) payload.trial_start_date = dateOnly(fields.trialStartDate, 'Trial start date')
  if (fields.trialEndDate !== undefined) payload.trial_end_date = dateOnly(fields.trialEndDate, 'Trial end date')
  if (fields.ownerId !== undefined) {
    // Trials are shared for editing, but only the current owner or an admin may reassign one.
    const current = requireSaved<{ owner_id: string | null }>(await supabase.from('trial_accounts').select('owner_id').eq('id', id).single(), 'load the trial owner')
    const newOwner = fields.ownerId || null
    if (newOwner !== current.owner_id && session.role !== 'admin' && current.owner_id && current.owner_id !== session.user.id) {
      throw new Error('Only the trial owner or an admin can reassign this trial.')
    }
    payload.owner_id = newOwner
  }
  if (fields.ownerId) await requireEligibleOwner(session, fields.ownerId)

  if (fields.trialStartDate !== undefined || fields.trialEndDate !== undefined) {
    const existing = requireSaved<{ trial_start_date: string | null; trial_end_date: string | null }>(await supabase.from('trial_accounts').select('trial_start_date, trial_end_date').eq('id', id).single(), 'load the trial dates')
    const start = fields.trialStartDate !== undefined ? payload.trial_start_date : existing.trial_start_date
    const end = fields.trialEndDate !== undefined ? payload.trial_end_date : existing.trial_end_date
    if (typeof start === 'string' && typeof end === 'string' && end < start) throw new Error('Trial end date must be on or after its start date.')
  }
  if (Object.keys(payload).length) requireSaved(await supabase.from('trial_accounts').update(payload).eq('id', id).select('id').single(), 'save the trial account')
  // Demo passwords live in their own table, which only members and admins can read.
  if (credentials) requireSaved(await supabase.from('trial_credentials').upsert({ trial_account_id: id, credentials, updated_at: new Date().toISOString() }).select('trial_account_id').single(), 'save the demo logins')

  revalidatePath('/trial')
  revalidatePath(`/trial/${id}`)
  return {}
  } catch (error) { return actionError(error) }
}

export async function deleteTrialAccountAction(id: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation('admin')
    requireSaved(await supabase.from('trial_accounts').delete().eq('id', id).select('id').single(), 'delete the trial account')
  } catch (error) { return actionError(error) }
  revalidatePath('/trial')
  redirect('/trial')
}

// ── Trial notes (client_notes rows with trial_account_id, always team-visible) ──

export async function addTrialNoteAction(
  trialAccountId: string,
  content: string,
  deadline: string | null,
  mentionedIds: string[] = [],
  spokeWith: string | null = null,
) {
  const { supabase, user } = await requireMutation()
  const text = requiredText(content, 'Note')

  const [{ data: p }, { data: trial }] = await Promise.all([
    supabase.from('profiles').select('full_name, email').eq('id', user.id).single(),
    supabase.from('trial_accounts').select('name').eq('id', trialAccountId).single(),
  ])
  const authorName = p?.full_name ?? p?.email ?? 'Someone'

  const inserted = requireSaved<{ id: string }>(await supabase
    .from('client_notes')
    .insert({
      trial_account_id: trialAccountId,
      author_id: user.id,
      content: text,
      is_personal: false,
      deadline: dateOnly(deadline, 'Due date'),
      mentioned_ids: mentionedIds,
      spoke_with: spokeWith?.trim() || null,
    })
    .select('id')
    .single(), 'add the trial note')

  if (mentionedIds.length > 0) {
    await notifyMentions(supabase, mentionedIds, user.id, authorName, {
      trialAccountId: trialAccountId,
      clientName: trial?.name ?? 'a trial account',
      context: 'Trial note',
      preview: content.trim(),
      linkPath: `/trial/${trialAccountId}#note-${inserted ? inserted.id : ''}`,
    })
  }

  revalidatePath(`/trial/${trialAccountId}`)
  revalidatePath('/planner')
}

export async function deleteTrialNoteAction(noteId: string, trialAccountId: string) {
  const { supabase, user } = await requireMutation()
  requireSaved(await supabase.from('client_notes').delete().eq('id', noteId).eq('trial_account_id', trialAccountId).eq('author_id', user.id).select('id').single(), 'delete the trial note')
  revalidatePath(`/trial/${trialAccountId}`)
  revalidatePath('/planner')
}

export async function toggleTrialNoteDeadlineDoneAction(noteId: string, trialAccountId: string, done: boolean) {
  const { supabase, user } = await requireMutation()
  requireSaved(await supabase.from('client_notes').update({ deadline_done: done }).eq('id', noteId).eq('trial_account_id', trialAccountId).eq('author_id', user.id).select('id').single(), 'update the note due date')
  revalidatePath(`/trial/${trialAccountId}`)
  revalidatePath('/planner')
}
