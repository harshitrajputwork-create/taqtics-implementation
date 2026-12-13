'use server'

import { requireMutation, requireEligibleOwner, requireSaved, actionError } from '@/lib/mutations'
import { requiredText, dateOnly, httpUrl, demoCredentials } from '@/lib/validation'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { pushPendingNotes, deleteHubspotNoteCopy } from '@/lib/hubspot-sync'
import { notifyMentions } from '@/lib/notify'
import { checkedNoteImages, removeNoteImages } from '@/lib/note-images-server'
import { contactFields, type ContactInput } from '@/lib/contacts'
import type { TrialStatus, TrialSentiment, DemoCredential, TrialMilestoneKey, UseCaseStatus } from '@/lib/types'
import { DEFAULT_TRIAL_DAYS, TRIAL_MILESTONES, TRIAL_SENTIMENTS, TRIAL_STATUSES, USE_CASE_STATUSES, ticketForMrr } from '@/lib/trials'

/** Whole numbers of stores, or null when left blank. */
function storeCount(value: unknown, label: string): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isInteger(n) || n < 0 || n > 100000) throw new Error(`${label} must be a whole number from 0 to 100,000.`)
  return n
}

function monthlyValue(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > 10000000) throw new Error('Monthly billing value must be a number of US dollars.')
  return Math.round(n * 100) / 100
}

function trialPeriod(value: unknown): number {
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1 || n > 365) throw new Error('Trial period must be 1 to 365 days.')
  return n
}

function checkStores(trial: number | null, total: number | null) {
  if (trial !== null && total !== null && trial > total) throw new Error('Stores in trial cannot be more than total stores.')
}

export async function addTrialAccountAction(fields: {
  name: string
  trialUrl?: string
  salesSpoc?: string
  implSpocId?: string
  country?: string
  companySize?: string
  industry?: string
  trialStartDate?: string
  trialPeriodDays?: number | string
  mrrUsd?: number | string | null
  totalStores?: number | string | null
  storesInTrial?: number | string | null
  firstNote?: string
}): Promise<{ error?: string; id?: string }> {
  try {
  const session = await requireMutation()
  const { supabase, user } = session
  const name = requiredText(fields.name, 'Trial account name', 200)
  const mrr = monthlyValue(fields.mrrUsd)
  const totalStores = storeCount(fields.totalStores, 'Total stores')
  const storesInTrial = storeCount(fields.storesInTrial, 'Stores in trial')
  checkStores(storesInTrial, totalStores)
  // Sales request the trial and name the implementation SPOC who sets it up.
  const ownerId = fields.implSpocId || user.id
  if (ownerId !== user.id) await requireEligibleOwner(session, ownerId)

  const { data, error } = await supabase
    .from('trial_accounts')
    .insert({
      name,
      trial_url: httpUrl(fields.trialUrl, 'Trial URL'),
      sales_spoc: fields.salesSpoc || null,
      country: fields.country || null,
      // The ticket size follows the monthly value when one is given.
      company_size: ticketForMrr(mrr) ?? (fields.companySize?.trim() || null),
      industry: fields.industry ? requiredText(fields.industry, 'Sector', 120) : null,
      trial_start_date: dateOnly(fields.trialStartDate, 'Start date'),
      trial_period_days: trialPeriod(fields.trialPeriodDays ?? DEFAULT_TRIAL_DAYS),
      mrr_usd: mrr,
      total_stores: totalStores,
      stores_in_trial: storesInTrial,
      owner_id: ownerId,
      created_by: user.id,
    })
    .select('id')
    .single()

  const { id } = requireSaved<{ id: string }>({ data, error }, 'create the trial account')
  if (fields.firstNote?.trim()) {
    const note = await supabase.from('client_notes').insert({
      trial_account_id: id, author_id: user.id, content: requiredText(fields.firstNote, 'First note'), is_personal: false, note_team: 'sales', note_kind: 'note',
    })
    if (note.error) console.error('First trial note could not be saved:', note.error.message)
  }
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
    mrrUsd?: number | string | null
    totalStores?: number | string | null
    storesInTrial?: number | string | null
    trialPeriodDays?: number | string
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
  if (fields.mrrUsd !== undefined) {
    payload.mrr_usd = monthlyValue(fields.mrrUsd)
    const size = ticketForMrr(payload.mrr_usd as number | null)
    if (size) payload.company_size = size
  }
  if (fields.totalStores !== undefined) payload.total_stores = storeCount(fields.totalStores, 'Total stores')
  if (fields.storesInTrial !== undefined) payload.stores_in_trial = storeCount(fields.storesInTrial, 'Stores in trial')
  if (fields.totalStores !== undefined || fields.storesInTrial !== undefined) {
    const existing = requireSaved<{ stores_in_trial: number | null; total_stores: number | null }>(await supabase.from('trial_accounts').select('stores_in_trial, total_stores').eq('id', id).single(), 'load the store counts')
    checkStores(fields.storesInTrial !== undefined ? payload.stores_in_trial as number | null : existing.stores_in_trial, fields.totalStores !== undefined ? payload.total_stores as number | null : existing.total_stores)
  }
  if (fields.trialPeriodDays !== undefined) payload.trial_period_days = trialPeriod(fields.trialPeriodDays)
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
  if (fields.status === 'Completed') {
    await tickMilestone(supabase, id, 'ended', payload.trial_end_date as string, 'tick the End milestone')
  } else if (fields.status === 'Active') {
    const { error } = await supabase.from('trial_milestones').delete().eq('trial_account_id', id).eq('milestone', 'ended')
    if (error) throw new Error('Could not untick the End milestone. Try again.')
  }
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
  options: { team?: 'sales' | 'impl'; kind?: 'note' | 'meeting' | 'call' | 'email'; blocker?: boolean; images?: string[] } = {},
) {
  const { supabase, user } = await requireMutation()
  const images = await checkedNoteImages(trialAccountId, options.images)
  // A screenshot on its own is a note too; a blocker still needs words.
  const text = images.length && !content.trim() && !options.blocker ? '' : requiredText(content, 'Note')
  if (options.team && !['sales', 'impl'].includes(options.team)) throw new Error('Choose Sales or IMPL note.')
  if (options.kind && !['note', 'meeting', 'call', 'email'].includes(options.kind)) throw new Error('Choose a note type.')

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
      note_team: options.team ?? null,
      note_kind: options.kind ?? null,
      is_blocker: !!options.blocker,
      image_paths: images,
    })
    .select('id')
    .single(), 'add the trial note')
  after(() => pushPendingNotes({ kind: 'trial', id: trialAccountId }))

  // A blocker note raises the trial's red flag with the same text.
  if (options.blocker) {
    const { error } = await supabase.rpc('set_account_flag', { p_kind: 'trial', p_id: trialAccountId, p_flagged: true, p_note: text.slice(0, 1000) })
    if (error) throw new Error('The note was posted, but the flag could not be raised. Try the flag button.')
    revalidatePath('/trial')
  }

  if (mentionedIds.length > 0) {
    await notifyMentions(supabase, mentionedIds, user.id, authorName, {
      trialAccountId: trialAccountId,
      clientName: trial?.name ?? 'a trial account',
      context: 'Trial note',
      preview: text || `Shared ${images.length === 1 ? 'a screenshot' : `${images.length} screenshots`}`,
      linkPath: `/trial/${trialAccountId}#note-${inserted ? inserted.id : ''}`,
    })
  }

  revalidatePath(`/trial/${trialAccountId}`)
  revalidatePath('/planner')
}

export async function deleteTrialNoteAction(noteId: string, trialAccountId: string): Promise<{ hubspotWarning?: string }> {
  const { supabase, user } = await requireMutation()
  const { data: copy } = await supabase.from('client_notes').select('hubspot_note_id').eq('id', noteId).eq('trial_account_id', trialAccountId).eq('author_id', user.id).maybeSingle()
  const deleted = requireSaved<{ image_paths: string[] | null }>(await supabase.from('client_notes').delete().eq('id', noteId).eq('trial_account_id', trialAccountId).eq('author_id', user.id).select('image_paths').single(), 'delete the trial note')
  await removeNoteImages(deleted.image_paths)
  revalidatePath(`/trial/${trialAccountId}`)
  revalidatePath('/planner')
  const removed = await deleteHubspotNoteCopy(copy?.hubspot_note_id ?? null).catch(() => false)
  return removed ? {} : { hubspotWarning: 'Deleted here. The copy in HubSpot could not be removed; delete it there.' }
}

export async function toggleTrialNoteDeadlineDoneAction(noteId: string, trialAccountId: string, done: boolean) {
  const { supabase, user } = await requireMutation()
  requireSaved(await supabase.from('client_notes').update({ deadline_done: done }).eq('id', noteId).eq('trial_account_id', trialAccountId).eq('author_id', user.id).select('id').single(), 'update the note due date')
  revalidatePath(`/trial/${trialAccountId}`)
  revalidatePath('/planner')
}

// ── Milestones: five boxes ticked in any order, from the list or the trial page ──

type Supabase = Awaited<ReturnType<typeof requireMutation>>['supabase']

/**
 * Ticks a milestone, or moves the date of one already ticked. Not an upsert: on conflict that would also
 * set the key columns, which members may only insert, so the database would refuse every tick.
 */
async function tickMilestone(supabase: Supabase, trialAccountId: string, milestone: TrialMilestoneKey, doneOn: string, what: string) {
  const { data, error } = await supabase.from('trial_milestones').update({ done_on: doneOn }).eq('trial_account_id', trialAccountId).eq('milestone', milestone).select('milestone')
  if (error) throw new Error(`Could not ${what}. Try again.`)
  if (!data?.length) requireSaved(await supabase.from('trial_milestones').insert({ trial_account_id: trialAccountId, milestone, done_on: doneOn }).select('milestone').single(), what)
}

function milestoneKey(value: unknown): TrialMilestoneKey {
  if (!TRIAL_MILESTONES.some(m => m.key === value)) throw new Error('Unknown milestone.')
  return value as TrialMilestoneKey
}

/**
 * Ticks or unticks a milestone (dated today unless a date is given). Ticking End completes a
 * running trial on that date; unticking it reopens a completed one.
 */
export async function setTrialMilestoneAction(trialAccountId: string, milestone: string, done: boolean, doneOn?: string | null): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation()
    const key = milestoneKey(milestone)
    const trial = requireSaved<{ status: TrialStatus; trial_start_date: string | null }>(await supabase.from('trial_accounts').select('status, trial_start_date').eq('id', trialAccountId).single(), 'load the trial')
    if (done) {
      const date = dateOnly(doneOn, 'Milestone date') ?? new Date().toISOString().slice(0, 10)
      await tickMilestone(supabase, trialAccountId, key, date, 'tick the milestone')
      if (key === 'ended' && (trial.status === 'Active' || trial.status === 'Stalled')) {
        const end = trial.trial_start_date && date < trial.trial_start_date ? trial.trial_start_date : date
        requireSaved(await supabase.from('trial_accounts').update({ status: 'Completed', trial_end_date: end }).eq('id', trialAccountId).select('id').single(), 'mark the trial completed')
      } else if (key === 'ended' && trial.status === 'Completed' && (!trial.trial_start_date || date >= trial.trial_start_date)) {
        // Moving the End date moves the completion date with it.
        requireSaved(await supabase.from('trial_accounts').update({ trial_end_date: date }).eq('id', trialAccountId).select('id').single(), 'update the completion date')
      }
    } else {
      const { error } = await supabase.from('trial_milestones').delete().eq('trial_account_id', trialAccountId).eq('milestone', key)
      if (error) throw new Error('Could not untick the milestone. Try again.')
      if (key === 'ended' && trial.status === 'Completed') {
        requireSaved(await supabase.from('trial_accounts').update({ status: 'Active', trial_end_date: null }).eq('id', trialAccountId).select('id').single(), 'reopen the trial')
      }
    }
    revalidatePath('/trial')
    revalidatePath(`/trial/${trialAccountId}`)
    return {}
  } catch (error) { return actionError(error) }
}

// ── Use cases built for the trial ──

// New use cases start as checklists, the module most trials use; it can be changed on the row.
const DEFAULT_USE_CASE_MODULE = 'Tasks & Checklists'

export async function addTrialUseCaseAction(trialAccountId: string): Promise<{ error?: string; id?: string }> {
  try {
    const { supabase } = await requireMutation()
    const { count } = await supabase.from('trial_use_cases').select('id', { count: 'exact', head: true }).eq('trial_account_id', trialAccountId)
    const row = requireSaved<{ id: string }>(await supabase.from('trial_use_cases').insert({ trial_account_id: trialAccountId, position: count ?? 0, module: DEFAULT_USE_CASE_MODULE }).select('id').single(), 'add the use case')
    revalidatePath(`/trial/${trialAccountId}`)
    return { id: row.id }
  } catch (error) { return actionError(error) }
}

/** Most use cases one paste can add. */
const MAX_PASTED_USE_CASES = 50

/**
 * Rows pasted from Taqtics into a use case row: the first form fills that row, and each other form
 * gets a row of its own after the existing ones, with the same module. A Form ID the trial already
 * has elsewhere is skipped, so pasting the same list twice adds nothing.
 */
export async function pasteUseCasesAction(trialAccountId: string, intoId: string, rows: { formId: string; title: string }[], module?: string | null): Promise<{ error?: string; added?: number; skipped?: number }> {
  try {
    const { supabase } = await requireMutation()
    if (!Array.isArray(rows) || !rows.length) throw new Error('No Form IDs found in what was pasted.')
    if (rows.length > MAX_PASTED_USE_CASES) throw new Error(`Paste up to ${MAX_PASTED_USE_CASES} forms at a time.`)
    const moduleName = module?.trim().slice(0, 120) || DEFAULT_USE_CASE_MODULE
    const { data: existing, error } = await supabase.from('trial_use_cases').select('id, form_id, position').eq('trial_account_id', trialAccountId)
    if (error) throw new Error('Could not read the use cases.')
    if (!(existing ?? []).some(u => u.id === intoId)) throw new Error('That use case is no longer on this trial. Refresh the page.')
    const have = new Set((existing ?? []).filter(u => u.id !== intoId).map(u => (u.form_id ?? '').trim().toUpperCase()).filter(Boolean))
    const clean: { form_id: string; title: string }[] = []
    for (const r of rows) {
      const formId = String(r?.formId ?? '').trim().toUpperCase()
      if (!/^[A-Z][A-Z_-]*\d+$/.test(formId) || formId.length > 120) throw new Error(`"${formId.slice(0, 40)}" is not a Form ID.`)
      if (have.has(formId)) continue
      have.add(formId)
      clean.push({ form_id: formId, title: String(r?.title ?? '').trim().slice(0, 200) })
    }
    if (clean.length) {
      const [first, ...rest] = clean
      requireSaved(await supabase.from('trial_use_cases').update({ ...first, module: moduleName }).eq('id', intoId).eq('trial_account_id', trialAccountId).select('id').single(), 'save the use case')
      let position = Math.max(-1, ...(existing ?? []).map(u => u.position ?? 0)) + 1
      if (rest.length) requireSaved(await supabase.from('trial_use_cases').insert(rest.map(r => ({ ...r, trial_account_id: trialAccountId, module: moduleName, position: position++ }))).select('id'), 'add the use cases')
    }
    revalidatePath(`/trial/${trialAccountId}`)
    return { added: clean.length, skipped: rows.length - clean.length }
  } catch (error) { return actionError(error) }
}

export async function updateTrialUseCaseAction(id: string, trialAccountId: string, fields: {
  title?: string; module?: string | null; formId?: string | null; assignedTo?: string | null; status?: UseCaseStatus; details?: string | null
}): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation()
    const text = (value: string | null | undefined, label: string, max: number) => {
      const t = value?.trim() || null
      if (t && t.length > max) throw new Error(`${label} must be ${max} characters or fewer.`)
      return t
    }
    const payload: Record<string, unknown> = {}
    if (fields.title !== undefined) payload.title = text(fields.title, 'Use case', 200) ?? ''
    if (fields.module !== undefined) payload.module = text(fields.module, 'Module', 120)
    if (fields.formId !== undefined) payload.form_id = text(fields.formId, 'Form ID', 120)
    if (fields.assignedTo !== undefined) payload.assigned_to = text(fields.assignedTo, 'Assigned to', 200)
    if (fields.details !== undefined) payload.details = text(fields.details, 'Details', 2000)
    if (fields.status !== undefined) {
      if (!USE_CASE_STATUSES.some(s => s.value === fields.status)) throw new Error('Choose a valid use case status.')
      payload.status = fields.status
    }
    if (Object.keys(payload).length) requireSaved(await supabase.from('trial_use_cases').update(payload).eq('id', id).eq('trial_account_id', trialAccountId).select('id').single(), 'save the use case')
    revalidatePath(`/trial/${trialAccountId}`)
    return {}
  } catch (error) { return actionError(error) }
}

export async function deleteTrialUseCaseAction(id: string, trialAccountId: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation()
    requireSaved(await supabase.from('trial_use_cases').delete().eq('id', id).eq('trial_account_id', trialAccountId).select('id').single(), 'remove the use case')
    revalidatePath(`/trial/${trialAccountId}`)
    return {}
  } catch (error) { return actionError(error) }
}

// ── Trial contacts (the same fields as client contacts) ──

export async function addTrialContactAction(trialId: string, fields: ContactInput): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation('member')
    const { data: last, error } = await supabase.from('trial_contacts').select('sort_order').eq('trial_account_id', trialId).order('sort_order', { ascending: false }).limit(1)
    if (error) throw new Error('Could not load contacts. Refresh and try again.')
    requireSaved(await supabase.from('trial_contacts').insert({ trial_account_id: trialId, ...contactFields(fields), sort_order: (last?.[0]?.sort_order ?? 0) + 1 }).select('id').single(), 'add the contact')
    revalidatePath(`/trial/${trialId}`)
    return {}
  } catch (error) { return actionError(error) }
}

export async function updateTrialContactAction(contactId: string, trialId: string, fields: ContactInput): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation('member')
    requireSaved(await supabase.from('trial_contacts').update(contactFields(fields)).eq('id', contactId).eq('trial_account_id', trialId).select('id').single(), 'save the contact')
    revalidatePath(`/trial/${trialId}`)
    return {}
  } catch (error) { return actionError(error) }
}

export async function deleteTrialContactAction(contactId: string, trialId: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation('member')
    requireSaved(await supabase.from('trial_contacts').delete().eq('id', contactId).eq('trial_account_id', trialId).select('id').single(), 'delete the contact')
    revalidatePath(`/trial/${trialId}`)
    return {}
  } catch (error) { return actionError(error) }
}

/** Counts a form seen on a shared Taqtics account (e.g. impl3) for this trial, by adding it as an in-use use case. */
export async function assignSubmissionFormAction(trialAccountId: string, form: { title: string | null; formId: string | null }): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation()
    const title = (form.title ?? '').trim().slice(0, 200)
    const formId = (form.formId ?? '').trim().slice(0, 120) || null
    if (!title && !formId) throw new Error('This form has no title or Form ID to match on.')
    const { count } = await supabase.from('trial_use_cases').select('id', { count: 'exact', head: true }).eq('trial_account_id', trialAccountId)
    requireSaved(await supabase.from('trial_use_cases').insert({ trial_account_id: trialAccountId, position: count ?? 0, title, form_id: formId, status: 'in_use' }).select('id').single(), 'assign the form')
    revalidatePath(`/trial/${trialAccountId}`)
    revalidatePath('/trial')
    return {}
  } catch (error) { return actionError(error) }
}
