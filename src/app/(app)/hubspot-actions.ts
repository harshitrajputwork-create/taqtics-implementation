'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { actionError, databaseErrorDetail, requireMutation } from '@/lib/mutations'
import { inheritTrialDeal, pushPendingNotes, type AccountRef } from '@/lib/hubspot-sync'
import { autoMatchDeal, mergeActivities, type HubspotActivity } from '@/lib/hubspot-format'
import { optionalEmail, requiredText } from '@/lib/validation'
import type { NoteSummary } from '@/lib/latest-note'
import {
  HubspotError, associateContactToCompany, companyContacts, createCompany, createDeal, findOrCreateContact, getDeal,
  hubspotConfigured, latestDealNotes, listActivities, listOwners, listOwnersCached, listPipelines, recordUrl, searchCompanies, searchDeals, type DealSummary,
} from '@/lib/hubspot'

export type DealCandidate = DealSummary & { ownerName: string | null }
export type HubspotItem = HubspotActivity & { ownerName: string | null; url: string }
export type HubspotTabState =
  | { status: 'not_connected' }
  | { status: 'unlinked'; candidates: DealCandidate[] }
  | { status: 'linked'; deal: DealSummary & { ownerName: string | null; url: string }; items: HubspotItem[]; more: boolean; failedKinds: string[]; allUrl: string }
export type CreateProgress = { companyId?: string; contactIds?: string[]; dealId?: string }
type Prospect = { name: string; email: string | null; phone: string | null }
type Session = Awaited<ReturnType<typeof requireMutation>>
type AccountRow = { name: string; hubspot_deal_id: string | null; hubspot_auto_match: boolean | null; sales_spoc: string | null; mrr_usd: number | null; country: string | null; converted_client_id?: string | null }

const COLUMNS = 'name, hubspot_deal_id, hubspot_auto_match, sales_spoc, mrr_usd, country'
const tableOf = (kind: string) => kind === 'client' ? 'clients' : 'trial_accounts'
const pathOf = (a: AccountRef) => a.kind === 'client' ? `/clients/${a.id}` : `/trial/${a.id}`

function checkKind(kind: string) { if (kind !== 'client' && kind !== 'trial') throw new Error('Unknown account type.') }

async function loadAccount({ supabase }: Session, a: AccountRef): Promise<AccountRow> {
  checkKind(a.kind)
  const cols = a.kind === 'trial' ? `${COLUMNS}, converted_client_id` : COLUMNS
  const { data, error } = await supabase.from(tableOf(a.kind)).select(cols).eq('id', a.id).maybeSingle()
  if (error || !data) throw new Error('This account could not be found. Refresh and try again.')
  return data as unknown as AccountRow
}

async function setDeal({ supabase }: Session, a: AccountRef, dealId: string | null) {
  const { error } = await supabase.rpc('set_hubspot_deal', { p_kind: a.kind, p_id: a.id, p_deal_id: dealId })
  if (error) throw new Error(`Could not save the HubSpot link. ${databaseErrorDetail(error)}`)
}

/** Links, then copies any waiting team notes to the deal once the response is sent. */
async function linkAndBackfill(session: Session, a: AccountRef, dealId: string) {
  await setDeal(session, a, dealId)
  after(() => pushPendingNotes(a))
}

// Fails closed: if this read fails we must not auto-link, so the error is thrown.
async function dealIdsTakenElsewhere({ supabase }: Session, a: AccountRef, skip: AccountRef | null, candidateIds: string[]): Promise<string[]> {
  const taken: string[] = []
  if (!candidateIds.length) return taken
  for (const kind of ['client', 'trial'] as const) {
    const { data, error } = await supabase.from(tableOf(kind)).select('id, hubspot_deal_id').in('hubspot_deal_id', candidateIds)
    if (error) throw new Error('Could not check which HubSpot deals are already linked. Try again.')
    for (const row of (data ?? []) as { id: string; hubspot_deal_id: string }[]) {
      if ((kind === a.kind && row.id === a.id) || (skip && kind === skip.kind && row.id === skip.id)) continue
      taken.push(row.hubspot_deal_id)
    }
  }
  return taken
}

async function withOwners(deals: DealSummary[]): Promise<DealCandidate[]> {
  if (!deals.length) return []
  const owners = await listOwners()
  return deals.map(d => ({ ...d, ownerName: owners.find(o => o.id === d.ownerId)?.name ?? null }))
}

// hubspot.ts only throws fixed messages (never the token or request detail), so they pass through.
const hubspotMessage = (error: unknown) => error instanceof HubspotError ? { error: error.message } : actionError(error)

export async function loadHubspotLogsAction(kind: 'client' | 'trial', id: string): Promise<HubspotTabState | { error: string }> {
  try {
    const session = await requireMutation()
    if (!hubspotConfigured()) return { status: 'not_connected' }
    const a: AccountRef = { kind, id }
    const account = await loadAccount(session, a)
    let dealId = account.hubspot_deal_id
    // A trial and its converted client are one customer, so they may share one deal.
    let sibling: AccountRef | null = kind === 'trial' && account.converted_client_id ? { kind: 'client', id: account.converted_client_id } : null

    if (!dealId && kind === 'client' && account.hubspot_auto_match) {
      const inherited = await inheritTrialDeal(session.supabase, id)
      if (inherited.trialId) sibling = { kind: 'trial', id: inherited.trialId }
      if (inherited.dealId) { dealId = inherited.dealId; after(() => pushPendingNotes(a)) }
    }

    let candidates: DealSummary[] = []
    if (!dealId) {
      candidates = await searchDeals(account.name)
      if (account.hubspot_auto_match) {
        const match = autoMatchDeal(account.name, candidates, await dealIdsTakenElsewhere(session, a, sibling, candidates.map(d => d.id)))
        if (match) { dealId = match; await linkAndBackfill(session, a, match) }
      }
    }
    if (!dealId) return { status: 'unlinked', candidates: await withOwners(candidates) }

    const deal = await getDeal(dealId)
    const column = kind === 'client' ? 'client_id' : 'trial_account_id'
    const [owners, notes, allUrl] = await Promise.all([
      listOwners(),
      session.supabase.from('client_notes').select('hubspot_note_id').eq(column, id).not('hubspot_note_id', 'is', null),
      recordUrl('0-3', dealId),
    ])
    const ownNoteIds = ((notes.data ?? []) as { hubspot_note_id: string }[]).map(n => n.hubspot_note_id)
    const activities = await listActivities(dealId, deal.companyIds, deal.contactIds, ownNoteIds)
    // A note pushed from this account's trial or client twin shares the deal, so look across every account.
    const ids = [...new Set(activities.items.filter(i => i.type === 'note').map(i => i.id))]
    const pushed = ids.length ? await session.supabase.from('client_notes').select('hubspot_note_id').in('hubspot_note_id', ids) : { data: [] }
    const allOwn = [...ownNoteIds, ...((pushed.data ?? []) as { hubspot_note_id: string }[]).map(n => n.hubspot_note_id)]
    const ownerName = (ownerId: string | null) => owners.find(o => o.id === ownerId)?.name ?? null
    const merged = mergeActivities([activities.items], allOwn)
    const { companyIds: _companies, contactIds: _contacts, ...summary } = deal
    return {
      status: 'linked',
      deal: { ...summary, ownerName: ownerName(deal.ownerId), url: allUrl },
      items: merged.items.map(item => ({ ...item, ownerName: ownerName(item.ownerId), url: allUrl })),
      more: merged.more || activities.more,
      failedKinds: activities.failedKinds,
      allUrl,
    }
  } catch (error) { return hubspotMessage(error) }
}

/**
 * The newest HubSpot note on every linked account of one list, by account id, for the hover on the account name.
 * Read-only, so visitors get it too; any failure just leaves the team notes showing.
 */
export async function latestHubspotNotesAction(kind: 'client' | 'trial'): Promise<Record<string, NoteSummary>> {
  try {
    checkKind(kind)
    const { supabase } = await requireMutation('personal')
    if (!hubspotConfigured()) return {}
    const { data, error } = await supabase.from(tableOf(kind)).select('id, hubspot_deal_id').not('hubspot_deal_id', 'is', null)
    if (error) return {}
    const rows = (data ?? []) as { id: string; hubspot_deal_id: string }[]
    if (!rows.length) return {}
    const notes = await latestDealNotes(rows.map(r => r.hubspot_deal_id))
    const owners = await listOwnersCached().catch(() => [])
    const out: Record<string, NoteSummary> = {}
    for (const r of rows) {
      const n = notes[r.hubspot_deal_id]
      if (n?.text) out[r.id] = { text: n.text, at: n.at, author: owners.find(o => o.id === n.ownerId)?.name ?? null, source: 'hubspot' }
    }
    return out
  } catch { return {} }
}

export async function searchHubspotDealsAction(query: string): Promise<DealCandidate[] | { error: string }> {
  try {
    await requireMutation()
    const q = String(query ?? '').trim()
    return q.length < 2 ? [] : await withOwners(await searchDeals(q))
  } catch (error) { return hubspotMessage(error) }
}

export async function linkHubspotDealAction(kind: 'client' | 'trial', id: string, dealId: string): Promise<{ error?: string }> {
  try {
    const session = await requireMutation()
    checkKind(kind)
    await linkAndBackfill(session, { kind, id }, requiredText(dealId, 'Deal', 40))
    revalidatePath(pathOf({ kind, id }))
    return {}
  } catch (error) { return actionError(error) }
}

export async function unlinkHubspotDealAction(kind: 'client' | 'trial', id: string): Promise<{ error?: string }> {
  try {
    const session = await requireMutation()
    checkKind(kind)
    await setDeal(session, { kind, id }, null)
    revalidatePath(pathOf({ kind, id }))
    return {}
  } catch (error) { return actionError(error) }
}

export async function hubspotCreateOptionsAction(kind: 'client' | 'trial', id: string): Promise<{
  companies: Awaited<ReturnType<typeof searchCompanies>>
  pipelines: Awaited<ReturnType<typeof listPipelines>>
  owners: Awaited<ReturnType<typeof listOwners>>
  ownerId: string | null
  prospects: Prospect[]
  dealName: string
  amount: number | null
  country: string | null
} | { error: string }> {
  try {
    const session = await requireMutation()
    const account = await loadAccount(session, { kind, id })
    const { supabase } = session
    const [companies, pipelines, owners, owner, spocs] = await Promise.all([
      searchCompanies(account.name),
      listPipelines(),
      listOwners(),
      account.sales_spoc
        ? supabase.from('config_options').select('hubspot_owner_id').eq('config_key', 'sales_spoc').eq('label', account.sales_spoc).maybeSingle()
        : Promise.resolve({ data: null }),
      kind === 'client'
        ? supabase.from('client_spocs').select('name, email, phone').eq('client_id', id).order('sort_order', { ascending: true })
        : Promise.resolve({ data: [] }),
    ])
    return {
      companies, pipelines, owners,
      ownerId: (owner.data as { hubspot_owner_id: string | null } | null)?.hubspot_owner_id ?? null,
      prospects: ((spocs.data ?? []) as Prospect[]).map(s => ({ name: s.name, email: s.email || null, phone: s.phone || null })),
      dealName: account.name,
      amount: account.mrr_usd ?? null,
      country: account.country ?? null,
    }
  } catch (error) { return hubspotMessage(error) }
}

export async function companyContactsAction(companyId: string): Promise<Awaited<ReturnType<typeof companyContacts>> | { error: string }> {
  try {
    await requireMutation()
    return await companyContacts(requiredText(companyId, 'Company', 40))
  } catch (error) { return hubspotMessage(error) }
}

export async function createHubspotDealAction(
  kind: 'client' | 'trial',
  id: string,
  input: { companyId: string | null; companyName: string; country: string | null; prospects: Prospect[]; existingContactIds: string[]; dealName: string; pipelineId: string; stageId: string; amount: number | null; ownerId: string | null },
  progress: CreateProgress,
): Promise<{ dealId: string } | { error: string; progress: CreateProgress }> {
  // Updated as each HubSpot record is made, so a retry carries on instead of creating it again.
  const done: CreateProgress = { ...progress, contactIds: [...(progress?.contactIds ?? [])] }
  try {
    const session = await requireMutation()
    checkKind(kind)
    const dealName = requiredText(input.dealName, 'Deal name', 200)
    const pipelineId = requiredText(input.pipelineId, 'Pipeline', 100)
    const stageId = requiredText(input.stageId, 'Stage', 100)
    const amount = input.amount ?? null
    if (amount !== null && !(typeof amount === 'number' && Number.isFinite(amount) && amount >= 0)) throw new Error('Amount must be a number of 0 or more.')
    const prospects = (input.prospects ?? []).map(p => ({
      name: requiredText(p.name, 'Contact name', 200),
      email: optionalEmail(p.email, 'Contact email'),
      phone: p.phone?.trim() || null,
    }))
    const a: AccountRef = { kind, id }
    await loadAccount(session, a) // nothing is created in HubSpot for an account we cannot see

    if (!done.companyId) {
      done.companyId = input.companyId || await createCompany(requiredText(input.companyName, 'Company name', 200), input.country || null)
    }
    for (let i = done.contactIds!.length; i < prospects.length; i++) done.contactIds!.push(await findOrCreateContact(prospects[i]))
    // Association is idempotent, so a retry safely repeats it for contacts a failed run did not finish.
    for (const contactId of done.contactIds!) await associateContactToCompany(contactId, done.companyId)
    if (!done.dealId) {
      done.dealId = await createDeal({
        name: dealName, pipelineId, stageId, amount, ownerId: input.ownerId || null,
        companyId: done.companyId, contactIds: [...(input.existingContactIds ?? []),...done.contactIds!],
      })
    }
    await linkAndBackfill(session, a, done.dealId)
    revalidatePath(pathOf(a))
    return { dealId: done.dealId }
  } catch (error) { return { ...hubspotMessage(error), progress: done } }
}
