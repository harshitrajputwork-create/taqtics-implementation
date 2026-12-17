'use server'

import { revalidatePath } from 'next/cache'
import { requireMutation, requireClientOwner, requireEligibleOwner, requireSaved, actionError, logAction, type MutationSession } from '@/lib/mutations'
import { requiredText, dateOnly, httpUrl } from '@/lib/validation'
import { formatUsd, ticketForMrr } from '@/lib/trials'
import { sendEmail, FINANCE_EMAIL, APP_URL } from '@/lib/email'
import { goLiveMessage } from '@/lib/go-live-email'
import { handoverBlockedReason } from '@/lib/handover'
import { DOCUMENT_TYPES, MARKERS, SCOPE_ROW_TYPES, STANDARD_SCOPE_ROWS } from '@/lib/implementations'
import { formatDate } from '@/lib/utils'
import { setRolloutDateAction } from './[id]/actions'
import type { ClientMarkerKey } from '@/lib/types'
import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { contactFields, type ContactInput } from '@/lib/contacts'
import { DOCUMENT_BUCKET, DOCUMENT_MAX_BYTES, DOCUMENT_TOO_BIG, documentContentType, documentPath, isDocumentPath } from '@/lib/client-documents'

type Result = { error?: string }

function wholeNumber(value: unknown, label: string, max: number): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isInteger(n) || n < 0 || n > max) throw new Error(`${label} must be a whole number from 0 to ${max.toLocaleString('en-US')}.`)
  return n
}
function money(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > 10000000) throw new Error('MRR must be a number of US dollars.')
  return Math.round(n * 100) / 100
}
function shortText(value: unknown, label: string, max: number): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`${label} must be text.`)
  const text = value.trim()
  if (text.length > max) throw new Error(`${label} must be ${max} characters or fewer.`)
  return text || null
}
function period(value: unknown): number {
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1 || n > 730) throw new Error('Onboarding period must be 1 to 730 days.')
  return n
}

async function touch(session: MutationSession, clientId: string) {
  const { error } = await session.supabase.from('clients').update({ last_activity_at: new Date().toISOString() }).eq('id', clientId)
  if (error) console.error('Last activity could not be updated:', error.message)
  revalidatePath(`/clients/${clientId}`)
  revalidatePath('/dashboard')
}

export interface AccountFields {
  name?: string
  /** Registered company name from the COF; finance knows the account by this. */
  businessName?: string | null
  industry?: string | null
  country?: string | null
  salesSpoc?: string | null
  ownerId?: string | null
  storesSubscribed?: number | string | null
  mrrUsd?: number | string | null
  ticketSize?: string | null
  onboardingPeriodDays?: number | string
  tentativeStart?: string | null
  actualStart?: string | null
  rollout?: 'single' | 'phased'
  cofNumber?: string | null
  paymentReference?: string | null
  accountUrl?: string | null
  csmName?: string | null
  modules?: string[]
}

function accountPayload(fields: AccountFields): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  if (fields.name !== undefined) payload.name = requiredText(fields.name, 'Account name', 200)
  if (fields.businessName !== undefined) payload.business_name = shortText(fields.businessName, 'Business name', 200)
  if (fields.industry !== undefined) payload.industry = shortText(fields.industry, 'Sector', 120)
  if (fields.country !== undefined) payload.country = shortText(fields.country, 'Country', 500)
  if (fields.salesSpoc !== undefined) payload.sales_spoc = shortText(fields.salesSpoc, 'Sales SPOC', 120)
  if (fields.storesSubscribed !== undefined) {
    payload.stores_subscribed = wholeNumber(fields.storesSubscribed, 'Stores subscribed', 100000)
    payload.company_size = payload.stores_subscribed === null ? null : String(payload.stores_subscribed)
  }
  if (fields.ticketSize !== undefined) payload.ticket_size = shortText(fields.ticketSize, 'Ticket size', 40)
  if (fields.mrrUsd !== undefined) {
    payload.mrr_usd = money(fields.mrrUsd)
    // The ticket size follows the monthly value when there is one.
    const size = ticketForMrr(payload.mrr_usd as number | null)
    if (size) payload.ticket_size = size
  }
  if (fields.onboardingPeriodDays !== undefined) payload.onboarding_period_days = period(fields.onboardingPeriodDays)
  if (fields.tentativeStart !== undefined) payload.tentative_start = dateOnly(fields.tentativeStart, 'Tentative start')
  if (fields.actualStart !== undefined) payload.kickoff_date = dateOnly(fields.actualStart, 'Actual start')
  if (fields.rollout !== undefined) {
    if (!['single', 'phased'].includes(fields.rollout)) throw new Error('Choose a valid roll-out.')
    payload.rollout = fields.rollout
  }
  if (fields.cofNumber !== undefined) payload.cof_number = shortText(fields.cofNumber, 'COF number', 120)
  if (fields.paymentReference !== undefined) payload.payment_reference = shortText(fields.paymentReference, 'Payment reference', 200)
  if (fields.accountUrl !== undefined) payload.account_url = httpUrl(fields.accountUrl, 'Platform URL')
  if (fields.csmName !== undefined) payload.csm_name = shortText(fields.csmName, 'Customer Success Manager', 120)
  if (fields.modules !== undefined) {
    if (!Array.isArray(fields.modules) || fields.modules.length > 40 || fields.modules.some(m => typeof m !== 'string' || m.length > 120)) throw new Error('Choose up to 40 modules.')
    payload.modules = fields.modules
  }
  return payload
}

/**
 * Marks the trial converted to the account just created from it. The database only lets a trial be linked
 * inside the COF creation call, so after checking access here the service client saves the link.
 */
async function linkConvertedTrial(session: MutationSession, trialId: string, clientId: string) {
  const { data, error } = await createAdminClient().from('trial_accounts')
    .update({ status: 'Converted', converted_client_id: clientId }).eq('id', trialId).is('converted_client_id', null).select('id')
  if (error || !data?.length) { console.error('trial not marked converted', error?.message ?? 'already linked'); return }
  await logAction(session, clientId, 'converted from the free trial')
  revalidatePath('/trial')
  revalidatePath(`/trial/${trialId}`)
}

/**
 * Onboarding starts on payment: the payment date becomes the start of the account (or of the phase paid for)
 * when no start is set. Correcting the payment date moves a start that was still the same as it.
 */
async function startFromPayment(session: MutationSession, clientId: string, phaseId: string | null, paidOn: string, previous?: string) {
  const column = phaseId ? 'actual_start' : 'kickoff_date'
  const setStart = () => phaseId
    ? session.supabase.from('client_phases').update({ [column]: paidOn }).eq('id', phaseId).eq('client_id', clientId)
    : session.supabase.from('clients').update({ [column]: paidOn }).eq('id', clientId)
  const { error } = previous ? await setStart().eq(column, previous) : { error: null }
  const filled = await setStart().is(column, null).is('tentative_start', null)
  if (error || filled.error) throw new Error('Paid is saved, but the start date could not be set. Set it in Edit details.')
}

/** Creates an account with no COF needed. A COF and scope can be attached later as documents. From a trial, the trial is marked converted. */
export async function createAccountAction(fields: AccountFields & { paidOn?: string | null; firstNote?: string | null; fromTrial?: string | null; contact?: ContactInput | null }): Promise<Result & { id?: string }> {
  try {
    const session = await requireMutation()
    const fromTrial = fields.fromTrial || null
    if (fromTrial) {
      // Read as the signed-in member, so only a trial they can see is converted; one already converted opens its client.
      const { data: trial, error } = await session.supabase.from('trial_accounts').select('converted_client_id').eq('id', fromTrial).maybeSingle()
      if (error || !trial) throw new Error('This trial could not be found. Refresh and try again.')
      if (trial.converted_client_id) return { id: trial.converted_client_id as string }
    }
    const payload = accountPayload(fields)
    if (!payload.name) throw new Error('Account name is required.')
    const ownerId = fields.ownerId || session.user.id
    if (ownerId !== session.user.id) await requireEligibleOwner(session, ownerId)
    // Checked before the account exists, so a bad phone number is fixed first.
    const contact = fields.contact?.name?.trim() ? contactFields(fields.contact) : null
    const row = { ...payload, owner_id: ownerId, created_by: session.user.id, billing_type: 'Store-wise', last_activity_at: new Date().toISOString() }
    let inserted = await session.supabase.from('clients').insert(row).select('id').single()
    // Until the business-name migration runs, save the account without it rather than fail.
    if (inserted.error && 'business_name' in row && /business_name/.test(inserted.error.message)) {
      console.error('business_name not saved: apply 20261216120000_business_name_and_invoices.sql')
      const { business_name: _skipped, ...rest } = row
      inserted = await session.supabase.from('clients').insert(rest).select('id').single()
    }
    const { id } = requireSaved<{ id: string }>(inserted, 'create the account')
    if (contact) {
      const { error } = await session.supabase.from('client_spocs').insert({ client_id: id, ...contact, sort_order: 1 })
      if (error) console.error('Client contact could not be saved:', error.message)
    }
    // Paid is the first marker; only the SPOC or an admin can tick markers, so this may wait for them.
    const paidOn = dateOnly(fields.paidOn, 'Paid on')
    if (paidOn) {
      const { error } = await session.supabase.from('client_markers').insert({ client_id: id, marker: 'paid', done_on: paidOn })
      if (error) console.error('Paid marker could not be saved at creation:', error.message)
      else await startFromPayment(session, id, null, paidOn).catch(e => console.error(e.message))
    }
    if (fields.firstNote?.trim()) {
      const { error } = await session.supabase.from('client_notes').insert({ client_id: id, author_id: session.user.id, content: requiredText(fields.firstNote, 'First note', 10000), is_personal: false, note_team: 'sales', note_kind: 'note' })
      if (error) console.error('First note could not be saved:', error.message)
    }
    await logAction(session, id, 'created the account')
    if (fromTrial) await linkConvertedTrial(session, fromTrial, id)
    revalidatePath('/dashboard')
    return { id }
  } catch (error) { return actionError(error) }
}

const LOGGED: { field: 'start' | 'tentative_start' | 'onboarding_period'; column: string; label: string }[] = [
  { field: 'start', column: 'kickoff_date', label: 'Actual start' },
  { field: 'tentative_start', column: 'tentative_start', label: 'Tentative start' },
  { field: 'onboarding_period', column: 'onboarding_period_days', label: 'Onboarding period' },
]

/**
 * Saves account details. Changing a start date or the onboarding period once it is set needs a
 * reason, which goes into the change log.
 */
export async function updateAccountAction(clientId: string, fields: AccountFields, reason?: string | null): Promise<Result> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const payload = accountPayload(fields)
    if (fields.ownerId !== undefined) {
      if (fields.ownerId && fields.ownerId !== session.user.id) await requireEligibleOwner(session, fields.ownerId)
      payload.owner_id = fields.ownerId || null
    }
    const current = requireSaved<Record<string, unknown>>(await session.supabase.from('clients').select('kickoff_date, tentative_start, onboarding_period_days').eq('id', clientId).single(), 'load the account')
    const changes = LOGGED.filter(l => l.column in payload && current[l.column] !== null && current[l.column] !== undefined && String(current[l.column]) !== String(payload[l.column] ?? ''))
    const why = reason?.trim() || ''
    if (changes.length && !why) throw new Error(`Say why the ${changes.map(c => c.label.toLowerCase()).join(' and ')} changed.`)
    if (why.length > 1000) throw new Error('Keep the reason under 1,000 characters.')
    if (Object.keys(payload).length) requireSaved(await session.supabase.from('clients').update(payload).eq('id', clientId).select('id').single(), 'save the account')
    for (const change of changes) {
      requireSaved(await session.supabase.from('client_date_changes').insert({ client_id: clientId, field: change.field, old_value: String(current[change.column]), new_value: payload[change.column] === null ? null : String(payload[change.column]), reason: why }).select('id').single(), 'log the change')
    }
    await logAction(session, clientId, 'updated account details')
    await touch(session, clientId)
    return {}
  } catch (error) { return actionError(error) }
}

/** Ticks or unticks a marker; dated today unless a date is given. Ticking CSM hands the account over. */
export async function setMarkerAction(clientId: string, marker: string, done: boolean, doneOn?: string | null, phaseId?: string | null, csmName?: string | null): Promise<Result> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const def = MARKERS.find(m => m.key === marker)
    if (!def) throw new Error('Unknown marker.')
    const key = def.key as ClientMarkerKey
    const phase = phaseId || null
    // Markers of one phase, or of the account itself when there is no phase.
    const scoped = <T extends { eq: (c: string, v: string) => T; is: (c: string, v: null) => T }>(q: T) => phase ? q.eq('phase_id', phase) : q.is('phase_id', null)
    if (done) {
      // Phases are paid for one by one and end at Onboarding complete; the account is handed over once, after every phase.
      if (key === 'handed_over' && phase) throw new Error('Phases end at Onboarding complete; hand the account over once every phase is done.')
      if (!phase && (key === 'paid' || key === 'handed_over')) {
        const { data: phases, error: phasesError } = await session.supabase.from('client_phases').select('id').eq('client_id', clientId)
        if (phasesError) throw new Error('Could not check the phases. Try again.')
        if (phases?.length) {
          if (key === 'paid') throw new Error('Tick Paid on the phase the payment is for.')
          const { data: onboarded, error: onboardedError } = await session.supabase.from('client_markers').select('phase_id').eq('client_id', clientId).eq('marker', 'onboarded').not('phase_id', 'is', null)
          if (onboardedError) throw new Error('Could not check the phases. Try again.')
          const open = phases.filter(p => !onboarded?.some(m => m.phase_id === p.id)).length
          if (open) throw new Error(`${open} of ${phases.length} phases are still onboarding.`)
        }
      }
      if (key === 'handed_over' && !phase) {
        const blocked = await handoverBlockedReason(session.supabase, clientId)
        if (blocked) throw new Error(blocked)
      }
      const date = dateOnly(doneOn, 'Marker date') ?? new Date().toISOString().slice(0, 10)
      const marks = session.supabase.from('client_markers').select('done_on').eq('client_id', clientId).eq('marker', key)
      const { data: before } = await (phase ? marks.eq('phase_id', phase) : marks.is('phase_id', null)).maybeSingle()
      const updated = await scoped(session.supabase.from('client_markers').update({ done_on: date }).eq('client_id', clientId).eq('marker', key)).select('id')
      if (updated.error) throw new Error('Could not tick the marker. Try again.')
      if (!updated.data?.length) requireSaved(await session.supabase.from('client_markers').insert({ client_id: clientId, phase_id: phase, marker: key, done_on: date }).select('id').single(), 'tick the marker')
      if (key === 'paid') await startFromPayment(session, clientId, phase, date, before?.done_on)
      if (key === 'handed_over' && !phase) {
        // Handing over names the Customer Success Manager who takes the account.
        const csm = shortText(csmName, 'Customer Success Manager', 120)
        if (csm) requireSaved(await session.supabase.from('clients').update({ csm_name: csm }).eq('id', clientId).select('id').single(), 'save the Customer Success Manager')
        const { data } = await session.supabase.from('clients').select('csm_name').eq('id', clientId).single()
        requireSaved(await session.supabase.from('clients').update({ is_handed_over: true, handover_date: date, handed_over_to_kam: data?.csm_name ?? null }).eq('id', clientId).select('id').single(), 'hand over the account')
      }
      await logAction(session, clientId, `ticked ${def.label}`, formatDate(date))
    } else {
      const { error } = await scoped(session.supabase.from('client_markers').delete().eq('client_id', clientId).eq('marker', key))
      if (error) throw new Error('Could not untick the marker. Try again.')
      if (key === 'handed_over' && !phase) requireSaved(await session.supabase.from('clients').update({ is_handed_over: false, handover_date: null }).eq('id', clientId).select('id').single(), 'reopen the account')
      await logAction(session, clientId, `unticked ${def.label}`)
    }
    await touch(session, clientId)
    return {}
  } catch (error) { return actionError(error) }
}

/** Sets or changes the go-live date. A change needs a reason; both go into the change log, and finance is emailed. */
export async function setGoLiveDateAction(clientId: string, date: string, reason?: string | null): Promise<Result & { emailed?: boolean | null }> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const next = dateOnly(date, 'Go-live date', false)
    // Billing on a phased account starts per phase; an account-wide date would email finance the whole account's numbers.
    const { data: phases, error: phasesError } = await session.supabase.from('client_phases').select('id').eq('client_id', clientId).limit(1)
    if (phasesError) throw new Error('Could not check the phases. Try again.')
    if (phases?.length) throw new Error('Each phase has its own go-live date; set it on the phase.')
    const { data: previous } = await session.supabase.from('rollout_confirmations').select('confirmed_date').eq('client_id', clientId).maybeSingle()
    const why = reason?.trim() || ''
    if (previous?.confirmed_date && previous.confirmed_date !== next && !why) throw new Error('Say why the go-live date is changing and who asked for it.')
    if (why.length > 1000) throw new Error('Keep the reason under 1,000 characters.')
    const { emailed } = await setRolloutDateAction(clientId, next as string, why || undefined)
    if (previous?.confirmed_date !== next) {
      requireSaved(await session.supabase.from('client_date_changes').insert({ client_id: clientId, field: 'go_live', old_value: previous?.confirmed_date ?? null, new_value: next, reason: why || 'Go-live date confirmed' }).select('id').single(), 'log the go-live change')
    }
    return { emailed }
  } catch (error) { return actionError(error) }
}

export async function setHoldStatusAction(clientId: string, status: 'on_hold' | 'cancelled' | null): Promise<Result> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    if (status !== null && status !== 'on_hold' && status !== 'cancelled') throw new Error('Choose a valid account status.')
    requireSaved(await session.supabase.from('clients').update({ hold_status: status }).eq('id', clientId).select('id').single(), 'save the account status')
    await logAction(session, clientId, status ? `set the account ${status === 'on_hold' ? 'on hold' : 'cancelled'}` : 'set the account status back to automatic')
    await touch(session, clientId)
    return {}
  } catch (error) { return actionError(error) }
}

export type UploadedDocument = { path: string; name: string; size: number }

/** Step 1 of an upload: a one-time link the browser sends the file to directly (the app's own request size limit is far smaller). */
export async function documentUploadUrlAction(clientId: string, name: string, size: number): Promise<{ path: string; token: string; contentType: string } | { error: string }> {
  try {
    const session = await requireMutation()
    requiredText(name, 'File name', 255)
    const contentType = documentContentType(name)
    if (!contentType) throw new Error('Upload a PDF, Word, Excel, CSV, PNG or JPG file.')
    if (!Number.isInteger(size) || size <= 0) throw new Error('That file is empty.')
    if (size > DOCUMENT_MAX_BYTES) throw new Error(DOCUMENT_TOO_BIG)
    const { data: client } = await session.supabase.from('clients').select('id').eq('id', clientId).maybeSingle()
    if (!client) throw new Error('This account could not be found. Refresh and try again.')
    const { data, error } = await createAdminClient().storage.from(DOCUMENT_BUCKET).createSignedUploadUrl(documentPath(client.id, randomUUID(), name))
    if (error || !data) throw new Error('Could not start the upload. Try again.')
    return { path: data.path, token: data.token, contentType }
  } catch (error) { return actionError(error) }
}

/** Saves a document with either a link or a file uploaded through documentUploadUrlAction. */
export async function addDocumentAction(clientId: string, fields: { docType: string; reference: string; signedOn: string; title?: string | null; url?: string | null; file?: UploadedDocument | null; phaseId?: string | null }): Promise<Result> {
  try {
    const session = await requireMutation()
    if (!DOCUMENT_TYPES.some(t => t.value === fields.docType)) throw new Error('Choose a document type.')
    let source: { url: string } | { file_path: string; file_name: string; file_size: number; file_type: string }
    if (fields.file) {
      const { path, name, size } = fields.file
      const fileType = documentContentType(name)
      if (!isDocumentPath(clientId, path) || !fileType) throw new Error('Upload the file again.')
      if (!Number.isInteger(size) || size <= 0 || size > DOCUMENT_MAX_BYTES) throw new Error(DOCUMENT_TOO_BIG)
      const folder = path.slice(0, path.indexOf('/'))
      const { data: found, error } = await createAdminClient().storage.from(DOCUMENT_BUCKET).list(folder, { search: path.slice(folder.length + 1), limit: 1 })
      if (error || !found?.length) throw new Error('The upload did not finish. Choose the file and save again.')
      source = { file_path: path, file_name: requiredText(name, 'File name', 255), file_size: size, file_type: fileType }
    } else {
      const url = httpUrl(fields.url ?? '', 'Link')
      if (!url) throw new Error('Upload a file or paste the link to the document.')
      source = { url }
    }
    const row: Record<string, unknown> = {
      client_id: clientId, doc_type: fields.docType, reference: requiredText(fields.reference, 'Reference no.', 200),
      signed_on: dateOnly(fields.signedOn, 'Signed on', false), title: shortText(fields.title, 'Title', 200), ...source, phase_id: fields.phaseId || null,
    }
    let saved = await session.supabase.from('client_documents').insert(row).select('id').single()
    // Until the invoice migration runs, an invoice is filed as a payment receipt rather than lost.
    if (saved.error && row.doc_type === 'invoice' && /doc_type_check/.test(saved.error.message)) {
      console.error('invoice type missing: apply 20261216120000_business_name_and_invoices.sql')
      saved = await session.supabase.from('client_documents').insert({ ...row, doc_type: 'payment_receipt' }).select('id').single()
    }
    requireSaved(saved, 'save the document')
    await logAction(session, clientId, 'added a document', fields.reference)
    revalidatePath(`/clients/${clientId}`)
    revalidatePath('/dashboard')
    return {}
  } catch (error) { return actionError(error) }
}

export async function deleteDocumentAction(documentId: string, clientId: string): Promise<Result> {
  try {
    const session = await requireMutation()
    const removed = requireSaved<{ file_path: string | null }>(await session.supabase.from('client_documents').delete().eq('id', documentId).eq('client_id', clientId).select('file_path').single(), 'remove the document')
    // The row is gone either way; a file left behind is only logged.
    if (removed.file_path) {
      const { error } = await createAdminClient().storage.from(DOCUMENT_BUCKET).remove([removed.file_path])
      if (error) console.error('document file not removed', error.message)
    }
    await logAction(session, clientId, 'removed a document')
    revalidatePath(`/clients/${clientId}`)
    return {}
  } catch (error) { return actionError(error) }
}

// ── Phases ──

export interface PhaseFields {
  name?: string
  adds?: 'stores' | 'products' | 'stores_products'
  scopeLabel?: string | null
  additionalStores?: number | string | null
  modules?: string[]
  mrrUsd?: number | string | null
  ownerId?: string | null
  tentativeStart?: string | null
  actualStart?: string | null
  onboardingPeriodDays?: number | string
}

function phasePayload(fields: PhaseFields): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  if (fields.name !== undefined) payload.name = requiredText(fields.name, 'Phase name', 120)
  if (fields.adds !== undefined) {
    if (!['stores', 'products', 'stores_products'].includes(fields.adds)) throw new Error('Choose what this phase adds.')
    payload.adds = fields.adds
  }
  if (fields.scopeLabel !== undefined) payload.scope_label = shortText(fields.scopeLabel, 'Scope', 200)
  if (fields.additionalStores !== undefined) payload.additional_stores = wholeNumber(fields.additionalStores, 'Additional stores', 100000)
  if (fields.modules !== undefined) {
    if (!Array.isArray(fields.modules) || fields.modules.length > 40 || fields.modules.some(m => typeof m !== 'string' || m.length > 120)) throw new Error('Choose up to 40 products.')
    payload.modules = fields.modules
  }
  if (fields.mrrUsd !== undefined) payload.mrr_usd = money(fields.mrrUsd)
  if (fields.ownerId !== undefined) payload.owner_id = fields.ownerId || null
  if (fields.tentativeStart !== undefined) payload.tentative_start = dateOnly(fields.tentativeStart, 'Tentative start')
  if (fields.actualStart !== undefined) payload.actual_start = dateOnly(fields.actualStart, 'Actual start')
  if (fields.onboardingPeriodDays !== undefined) payload.onboarding_period_days = period(fields.onboardingPeriodDays)
  return payload
}

export async function addPhaseAction(clientId: string): Promise<Result & { id?: string }> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const { data: last } = await session.supabase.from('client_phases').select('position').eq('client_id', clientId).order('position', { ascending: false }).limit(1)
    const next = (last?.[0]?.position ?? 0) + 1
    const { id } = requireSaved<{ id: string }>(await session.supabase.from('client_phases').insert({ client_id: clientId, position: next, name: `Phase ${next}` }).select('id').single(), 'add the phase')
    // An account with phases is phased.
    const { data: account } = await session.supabase.from('clients').update({ rollout: 'phased' }).eq('id', clientId).select('kickoff_date, tentative_start').single()
    if (!last?.length) {
      // Phases are paid for one by one: a payment already ticked on the account belongs to the first phase.
      const { data: paid } = await session.supabase.from('client_markers').select('done_on').eq('client_id', clientId).eq('marker', 'paid').is('phase_id', null).maybeSingle()
      if (paid) {
        requireSaved(await session.supabase.from('client_markers').insert({ client_id: clientId, phase_id: id, marker: 'paid', done_on: paid.done_on }).select('id').single(), 'move the payment to the first phase')
        if (account) requireSaved(await session.supabase.from('client_phases').update({ actual_start: account.kickoff_date, tentative_start: account.tentative_start }).eq('id', id).select('id').single(), 'move the start date to the first phase')
        await startFromPayment(session, clientId, id, paid.done_on)
        await session.supabase.from('client_markers').delete().eq('client_id', clientId).eq('marker', 'paid').is('phase_id', null)
      }
    }
    await logAction(session, clientId, 'added a phase', `Phase ${next}`)
    await touch(session, clientId)
    return { id }
  } catch (error) { return actionError(error) }
}

/** Saves a phase. Changing its start dates or period once set needs a reason for the change log. */
export async function updatePhaseAction(phaseId: string, clientId: string, fields: PhaseFields, reason?: string | null): Promise<Result> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const payload = phasePayload(fields)
    if (fields.ownerId) await requireEligibleOwner(session, fields.ownerId)
    const current = requireSaved<Record<string, unknown>>(await session.supabase.from('client_phases').select('name, actual_start, tentative_start, onboarding_period_days').eq('id', phaseId).eq('client_id', clientId).single(), 'load the phase')
    const logged = [
      { field: 'start', column: 'actual_start', label: 'actual start' },
      { field: 'tentative_start', column: 'tentative_start', label: 'tentative start' },
      { field: 'onboarding_period', column: 'onboarding_period_days', label: 'onboarding period' },
    ].filter(l => l.column in payload && current[l.column] != null && String(current[l.column]) !== String(payload[l.column] ?? ''))
    const why = reason?.trim() || ''
    if (logged.length && !why) throw new Error(`Say why the ${logged.map(l => l.label).join(' and ')} of ${current.name} changed.`)
    if (why.length > 1000) throw new Error('Keep the reason under 1,000 characters.')
    if (Object.keys(payload).length) requireSaved(await session.supabase.from('client_phases').update(payload).eq('id', phaseId).eq('client_id', clientId).select('id').single(), 'save the phase')
    for (const l of logged) {
      requireSaved(await session.supabase.from('client_date_changes').insert({ client_id: clientId, phase_id: phaseId, field: l.field, old_value: String(current[l.column]), new_value: payload[l.column] == null ? null : String(payload[l.column]), reason: why }).select('id').single(), 'log the change')
    }
    await touch(session, clientId)
    return {}
  } catch (error) { return actionError(error) }
}

export async function removePhaseAction(phaseId: string, clientId: string): Promise<Result> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const removed = requireSaved<{ name: string }>(await session.supabase.from('client_phases').delete().eq('id', phaseId).eq('client_id', clientId).select('name').single(), 'remove the phase')
    await logAction(session, clientId, 'removed a phase', removed.name)
    await touch(session, clientId)
    return {}
  } catch (error) { return actionError(error) }
}

type Person = { full_name: string | null; email: string } | null

/** Tells finance that subscription billing for one phase starts on its go-live date. Returns whether the email went out. */
async function emailPhaseGoLive(session: MutationSession, clientId: string, phaseId: string, date: string, previousDate: string | null, reason: string | null): Promise<boolean> {
  const [{ data: phase }, { data: client }, { data: paos }, { data: me }] = await Promise.all([
    session.supabase.from('client_phases').select('name, mrr_usd, additional_stores, modules, scope_label, owner:profiles!owner_id(full_name, email)').eq('id', phaseId).eq('client_id', clientId).single(),
    session.supabase.from('clients').select('*, owner:profiles!owner_id(full_name, email)').eq('id', clientId).single(),
    session.supabase.from('client_documents').select('reference, signed_on').eq('client_id', clientId).eq('phase_id', phaseId).eq('doc_type', 'pao').order('signed_on', { ascending: false }).limit(1),
    session.supabase.from('profiles').select('full_name, email').eq('id', session.user.id).single(),
  ])
  if (!phase || !client) return false
  const owner = (phase.owner ?? client.owner) as unknown as Person
  const pao = paos?.[0]
  const rows: [string, string][] = [
    ['Client', client.name],
    ['Business name (COF)', client.business_name || '—'],
    ['Account', client.account_url || '—'],
    ['Phase', phase.name],
    ['Go-live date', formatDate(date) + (previousDate ? ` (changed from ${formatDate(previousDate)})` : '')],
    ['MRR in this phase', formatUsd(phase.mrr_usd) ?? '—'],
    ['Stores in this phase', phase.additional_stores != null ? String(phase.additional_stores) : '—'],
    ['Modules', (phase.modules ?? []).join(', ') || '—'],
    ['Scope', phase.scope_label || '—'],
    ['PAO', pao ? `${pao.reference}, signed ${formatDate(pao.signed_on)}` : 'PAO not linked'],
    ['Billing type', client.billing_type || '—'],
    ['Country', client.country || '—'],
    ['Sales SPOC', client.sales_spoc || '—'],
    ['Implementation owner', owner?.full_name || owner?.email || '—'],
    ['Reason', reason || '—'],
    ['Set by', me?.full_name || me?.email || '—'],
  ]
  const subject = `${previousDate ? 'Go-live date changed' : 'Go-live'}: ${client.name} · ${phase.name} on ${formatDate(date)}`
  const link = `${APP_URL}/clients/${clientId}`
  const intro = `Subscription billing for ${phase.name} of ${client.name} starts on ${formatDate(date)}.`
  return sendEmail({ to: FINANCE_EMAIL, subject, ...goLiveMessage({ intro, rows, link, linkLabel: `Open ${client.name} in Taqtics Implementation` }) })
}

/** Sets or changes a phase's go-live date; a change needs a reason and goes into the change log. Finance is emailed: billing for the phase starts then. */
export async function setPhaseGoLiveAction(phaseId: string, clientId: string, date: string | null, reason?: string | null): Promise<Result & { emailed?: boolean | null }> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const next = dateOnly(date, 'Go-live date')
    const current = requireSaved<{ go_live_date: string | null; name: string }>(await session.supabase.from('client_phases').select('go_live_date, name').eq('id', phaseId).eq('client_id', clientId).single(), 'load the phase')
    if (current.go_live_date === next) return {}
    const why = reason?.trim() || ''
    if (current.go_live_date && !why) throw new Error(`Say why the go-live date of ${current.name} is changing and who asked for it.`)
    if (why.length > 1000) throw new Error('Keep the reason under 1,000 characters.')
    requireSaved(await session.supabase.from('client_phases').update({ go_live_date: next }).eq('id', phaseId).select('id').single(), 'save the go-live date')
    requireSaved(await session.supabase.from('client_date_changes').insert({ client_id: clientId, phase_id: phaseId, field: 'go_live', old_value: current.go_live_date, new_value: next, reason: why || 'Go-live date confirmed' }).select('id').single(), 'log the go-live change')
    await logAction(session, clientId, `set the go-live date of ${current.name}`, next ? formatDate(next) : 'cleared')
    await touch(session, clientId)
    // A failed email never undoes the saved date; the caller says whether finance heard.
    let emailed: boolean | null = null
    if (next) emailed = await emailPhaseGoLive(session, clientId, phaseId, next, current.go_live_date, why || null)
    return { emailed }
  } catch (error) { return actionError(error) }
}

// ── Agreed scope rows ──

export interface ScopeRowFields { label?: string; rowType?: string; agreed?: number | string | null; delivered?: number | string | null; status?: string; phaseId?: string | null; notes?: string | null }

function scopeRowPayload(fields: ScopeRowFields): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  if (fields.label !== undefined) payload.label = shortText(fields.label, 'Item', 200) ?? ''
  if (fields.rowType !== undefined) {
    if (!SCOPE_ROW_TYPES.some(t => t.value === fields.rowType)) throw new Error('Choose a row type.')
    payload.row_type = fields.rowType
  }
  if (fields.agreed !== undefined) payload.agreed = wholeNumber(fields.agreed, 'Agreed', 1000000)
  if (fields.delivered !== undefined) payload.delivered = wholeNumber(fields.delivered, 'Delivered', 1000000)
  if (fields.status !== undefined) {
    if (!['planned', 'in_progress', 'delivered', 'dropped'].includes(fields.status)) throw new Error('Choose a valid status.')
    payload.status = fields.status
  }
  if (fields.phaseId !== undefined) payload.phase_id = fields.phaseId || null
  if (fields.notes !== undefined) payload.notes = shortText(fields.notes, 'Notes', 1000)
  return payload
}

/** Adds scope rows: one blank row, the standard set, or an extra request logged after signing. */
export async function addScopeRowsAction(clientId: string, kind: 'blank' | 'standard' | 'extra'): Promise<Result> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const { data: last } = await session.supabase.from('client_scope_rows').select('position').eq('client_id', clientId).order('position', { ascending: false }).limit(1)
    let position = last?.[0]?.position ?? 0
    const rows: Record<string, unknown>[] = kind === 'standard'
      ? STANDARD_SCOPE_ROWS.map(r => ({ client_id: clientId, label: r.label, row_type: r.row_type, position: ++position }))
      : [{ client_id: clientId, label: kind === 'extra' ? 'Extra request' : '', row_type: 'other', is_extra: kind === 'extra', position: ++position }]
    const { error } = await session.supabase.from('client_scope_rows').insert(rows)
    if (error) throw new Error('Could not add the scope rows. Try again.')
    if (kind === 'extra') await logAction(session, clientId, 'logged an extra request')
    revalidatePath(`/clients/${clientId}`)
    return {}
  } catch (error) { return actionError(error) }
}

export async function updateScopeRowAction(rowId: string, clientId: string, fields: ScopeRowFields): Promise<Result> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const payload = scopeRowPayload(fields)
    if (Object.keys(payload).length) requireSaved(await session.supabase.from('client_scope_rows').update(payload).eq('id', rowId).eq('client_id', clientId).select('id').single(), 'save the scope row')
    revalidatePath(`/clients/${clientId}`)
    return {}
  } catch (error) { return actionError(error) }
}

export async function deleteScopeRowAction(rowId: string, clientId: string): Promise<Result> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    requireSaved(await session.supabase.from('client_scope_rows').delete().eq('id', rowId).eq('client_id', clientId).select('id').single(), 'remove the scope row')
    revalidatePath(`/clients/${clientId}`)
    return {}
  } catch (error) { return actionError(error) }
}

// ── Handover and the Go-Live Confirmation Report ──

/** Account managers (Customer Success) to hand an account to, from the workspace list. */
export async function listAccountManagersAction(): Promise<string[]> {
  const { supabase } = await requireMutation()
  const { data } = await supabase.from('config_options').select('label').eq('config_key', 'kam').order('sort_order')
  return (data ?? []).map(r => r.label as string)
}

export interface GoLiveConfirmationFields { summary?: string | null; configured?: string | null; outstanding?: string | null; clientFeedback?: string | null; notes?: string | null }

/** Saves what people write into an account's (or a phase's) Go-Live Confirmation Report. It stays editable. */
export async function saveGoLiveConfirmationAction(clientId: string, phaseId: string | null, fields: GoLiveConfirmationFields): Promise<Result> {
  try {
    const session = await requireMutation()
    await requireClientOwner(session, clientId)
    const text = (v: string | null | undefined, label: string) => {
      const t = v?.trim() || null
      if (t && t.length > 5000) throw new Error(`${label} must be 5,000 characters or fewer.`)
      return t
    }
    const payload = {
      summary: text(fields.summary, 'Summary'), configured: text(fields.configured, 'What was configured'), outstanding: text(fields.outstanding, 'Outstanding work'),
      client_feedback: text(fields.clientFeedback, 'Client feedback'), notes: text(fields.notes, 'Notes'),
    }
    const existing = phaseId
      ? await session.supabase.from('client_go_live_confirmations').select('id').eq('client_id', clientId).eq('phase_id', phaseId).maybeSingle()
      : await session.supabase.from('client_go_live_confirmations').select('id').eq('client_id', clientId).is('phase_id', null).maybeSingle()
    if (existing.error) throw new Error('Could not load the report. Try again.')
    if (existing.data) requireSaved(await session.supabase.from('client_go_live_confirmations').update(payload).eq('id', existing.data.id).select('id').single(), 'save the report')
    else requireSaved(await session.supabase.from('client_go_live_confirmations').insert({ client_id: clientId, phase_id: phaseId, ...payload }).select('id').single(), 'save the report')
    await logAction(session, clientId, 'updated the Go-Live Confirmation Report')
    revalidatePath(`/clients/${clientId}/go-live-confirmation`)
    return {}
  } catch (error) { return actionError(error) }
}
