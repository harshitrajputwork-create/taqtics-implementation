// Server-only HubSpot CRM client. Never import this from a 'use client' file.
import 'server-only'
import { cache } from 'react'
import { htmlToText, type HubspotActivity } from '@/lib/hubspot-format'

const BASE = 'https://api.hubapi.com'

// HUBSPOT_DEFINED association type ids (from-object -> to-object).
// Checked against https://developers.hubspot.com/docs/api-reference/crm-associations-v4/guide
// (deal->company 341, deal->primary company 5, contact->company 279, note->contact 202 are not all used here).
const ASSOC = { noteToDeal: 214, noteToCompany: 190, dealToPrimaryCompany: 5, dealToContact: 3, emailToDeal: 210, emailToCompany: 186, emailToContact: 198 } as const
const assoc = (id: string, associationTypeId: number) => ({ to: { id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId }] })

export class HubspotError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'HubspotError'
    this.status = status
  }
}

export const hubspotConfigured = () => Boolean(process.env.HUBSPOT_ACCESS_TOKEN)

async function hsRaw(path: string, init: RequestInit = {}): Promise<Response> {
  const token = process.env.HUBSPOT_ACCESS_TOKEN
  if (!token) throw new HubspotError('HubSpot is not connected.', 0)
  let res: Response
  try {
    res = await fetch(BASE + path, {
      signal: AbortSignal.timeout(10_000),
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    })
  } catch {
    throw new HubspotError('Could not reach HubSpot.', 0)
  }
  // status only; response bodies are never logged or echoed
  if (!res.ok) throw new HubspotError(`HubSpot request failed (${res.status}).`, res.status)
  return res
}

async function hs<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await hsRaw(path, init)
  return (res.status === 204 ? {} : await res.json()) as T
}

const post = <T>(path: string, body: unknown) => hs<T>(path, { method: 'POST', body: JSON.stringify(body) })
type Obj = { id: string; properties: Record<string, string | null | undefined> }
type Page = { results: Obj[]; paging?: { next?: { after: string } } }

export type DealSummary = { id: string; name: string; pipelineLabel: string | null; stageLabel: string | null; ownerId: string | null; amount: string | null }

export const listPipelines = cache(async () => {
  const r = await hs<{ results: { id: string; label: string; stages: { id: string; label: string }[] }[] }>('/crm/v3/pipelines/deals')
  return r.results.map(p => ({ id: p.id, label: p.label, stages: p.stages.map(s => ({ id: s.id, label: s.label })) }))
})

const DEAL_PROPS = ['dealname', 'pipeline', 'dealstage', 'hubspot_owner_id', 'amount']

type Pipelines = Awaited<ReturnType<typeof listPipelines>>

function toDealSummary(o: Obj, pipelines: Pipelines): DealSummary {
  const p = pipelines.find(x => x.id === o.properties.pipeline)
  const stage = (p ?? { stages: [] }).stages.find(s => s.id === o.properties.dealstage) ?? pipelines.flatMap(x => x.stages).find(s => s.id === o.properties.dealstage)
  return {
    id: o.id,
    name: o.properties.dealname || '',
    pipelineLabel: p?.label ?? null,
    stageLabel: stage?.label ?? null,
    ownerId: o.properties.hubspot_owner_id || null,
    amount: o.properties.amount || null,
  }
}

export async function searchDeals(query: string, limit = 20): Promise<DealSummary[]> {
  const r = await post<Page>('/crm/v3/objects/deals/search', { query, limit, properties: DEAL_PROPS })
  if (!r.results.length) return []
  const pipelines = await listPipelines().catch(() => []) // labels are nice to have; a pipelines failure must not break the search
  return r.results.map(o => toDealSummary(o, pipelines))
}

const associatedIds = async (from: string, id: string, to: string) =>
  (await hs<{ results: { toObjectId: number | string }[] }>(`/crm/v4/objects/${from}/${id}/associations/${to}`)).results.map(x => String(x.toObjectId))

export async function getDeal(id: string): Promise<DealSummary & { companyIds: string[]; contactIds: string[] }> {
  const enc = encodeURIComponent(id)
  const [obj, companyIds, contactIds, pipelines] = await Promise.all([
    hs<Obj>(`/crm/v3/objects/deals/${enc}?properties=${DEAL_PROPS.join(',')}`),
    associatedIds('deals', enc, 'companies'),
    associatedIds('deals', enc, 'contacts'),
    listPipelines().catch(() => []),
  ])
  return { ...toDealSummary(obj, pipelines), companyIds, contactIds }
}

const KINDS = [
  { path: 'notes', type: 'note', title: null, body: 'hs_note_body' },
  { path: 'emails', type: 'email', title: 'hs_email_subject', body: 'hs_email_text' },
  { path: 'calls', type: 'call', title: 'hs_call_title', body: 'hs_call_body' },
  { path: 'meetings', type: 'meeting', title: 'hs_meeting_title', body: 'hs_meeting_body' },
  { path: 'tasks', type: 'task', title: 'hs_task_subject', body: 'hs_task_body' },
] as const

// hs_timestamp comes back as ISO text or epoch milliseconds; mergeActivities sorts `at` as a string, so normalise to ISO UTC.
const toIso = (v: string | null | undefined) => {
  const d = new Date(v && /^\d+$/.test(v) ? Number(v) : v || 0)
  return (isNaN(d.getTime()) ? new Date(0) : d).toISOString()
}

// Own pushed notes would otherwise fill the newest 100, so notes follow the next page (a few times) until 100 are not ours.
const EXTRA_PAGES = 3

async function searchKind(k: (typeof KINDS)[number], groups: { filters: unknown[] }[], ownNoteIds: Set<string>): Promise<{ items: HubspotActivity[]; more: boolean }> {
  const properties = ['hs_timestamp', 'hubspot_owner_id', k.body, ...(k.title ? [k.title] : [])]
  const items: HubspotActivity[] = []
  let more = false
  // HubSpot allows at most 5 filter groups per search request
  for (let i = 0; i < groups.length; i += 5) {
    let after: string | undefined
    let foreign = 0
    for (let page = 0; ; page++) {
      const r = await post<Page>(`/crm/v3/objects/${k.path}/search`, {
        filterGroups: groups.slice(i, i + 5),
        sorts: [{ propertyName: 'hs_timestamp', direction: 'DESCENDING' }],
        properties,
        limit: 100,
        ...(after ? { after } : {}),
      })
      for (const o of r.results) {
        if (!ownNoteIds.has(o.id)) foreign++
        const body = o.properties[k.body]
        items.push({
          id: o.id,
          type: k.type,
          at: toIso(o.properties.hs_timestamp),
          ownerId: o.properties.hubspot_owner_id || null,
          title: k.title ? htmlToText(o.properties[k.title], 200) : '',
          preview: htmlToText(body, 300),
          full: htmlToText(body, 5000),
        })
      }
      after = r.paging?.next?.after
      if (!after) break
      if (k.path !== 'notes' || foreign >= 100 || page >= EXTRA_PAGES) { more = true; break }
    }
  }
  return { items, more }
}

// Bounded: deal + 3 companies + 20 contacts, one kind at a time, so a big account cannot flood HubSpot's rate limit.
export async function listActivities(dealId: string, companyIds: string[], contactIds: string[], ownNoteIds: string[] = []): Promise<{ items: HubspotActivity[]; more: boolean; failedKinds: string[] }> {
  const groups = [['deal', dealId], ...companyIds.slice(0, 3).map(i => ['company', i]), ...contactIds.slice(0, 20).map(i => ['contact', i])].map(([kind, id]) => ({
    filters: [{ propertyName: `associations.${kind}`, operator: 'EQ', value: id }],
  }))
  const own = new Set(ownNoteIds)
  const items: HubspotActivity[] = []
  const failedKinds: string[] = []
  let more = false
  let firstError: unknown
  for (const k of KINDS) {
    try { const r = await searchKind(k, groups, own); items.push(...r.items); more ||= r.more } catch (e) { firstError ??= e; failedKinds.push(k.path) }
  }
  if (failedKinds.length === KINDS.length) throw firstError
  return { items, more, failedKinds }
}

export type DealNote = { at: string; ownerId: string | null; text: string }

// Kept per server instance, so hovering the lists does not search HubSpot again for every page view.
const NOTE_TTL = 10 * 60_000
const noteMemo = new Map<string, { until: number; note: DealNote | null }>()
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function latestDealNote(dealId: string): Promise<DealNote | null> {
  const r = await post<Page>('/crm/v3/objects/notes/search', {
    filterGroups: [{ filters: [{ propertyName: 'associations.deal', operator: 'EQ', value: dealId }] }],
    sorts: [{ propertyName: 'hs_timestamp', direction: 'DESCENDING' }],
    properties: ['hs_timestamp', 'hubspot_owner_id', 'hs_note_body'],
    limit: 1,
  })
  const o = r.results[0]
  if (!o) return null
  return { at: toIso(o.properties.hs_timestamp), ownerId: o.properties.hubspot_owner_id || null, text: htmlToText(o.properties.hs_note_body, 600) }
}

/**
 * The newest note on each deal, by deal id (deals with no note are left out).
 * Searches run four a second, inside HubSpot's search rate limit; a deal whose search fails is skipped, not remembered.
 */
export async function latestDealNotes(dealIds: string[]): Promise<Record<string, DealNote>> {
  const out: Record<string, DealNote> = {}
  const now = Date.now()
  const due: string[] = []
  for (const id of new Set(dealIds)) {
    const hit = noteMemo.get(id)
    if (hit && hit.until > now) { if (hit.note) out[id] = hit.note } else due.push(id)
  }
  for (let i = 0; i < due.length; i += 4) {
    const started = Date.now()
    await Promise.all(due.slice(i, i + 4).map(async id => {
      try {
        const note = await latestDealNote(id)
        noteMemo.set(id, { until: Date.now() + NOTE_TTL, note })
        if (note) out[id] = note
      } catch { /* skipped this time */ }
    }))
    if (i + 4 < due.length) await sleep(Math.max(0, 1000 - (Date.now() - started)))
  }
  return out
}

let ownersMemo: { until: number; owners: Awaited<ReturnType<typeof listOwners>> } | null = null
/** listOwners, kept for an hour per server instance. */
export async function listOwnersCached(): Promise<Awaited<ReturnType<typeof listOwners>>> {
  if (ownersMemo && ownersMemo.until > Date.now()) return ownersMemo.owners
  const owners = await listOwners()
  ownersMemo = { until: Date.now() + 60 * 60_000, owners }
  return owners
}

export async function listOwners(): Promise<{ id: string; name: string; email: string }[]> {
  type Owner = { id: string; email?: string; firstName?: string; lastName?: string }
  const out: { id: string; name: string; email: string }[] = []
  let after = ''
  do {
    const r = await hs<{ results: Owner[]; paging?: { next?: { after: string } } }>(`/crm/v3/owners?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`)
    for (const o of r.results) {
      const email = o.email || ''
      out.push({ id: o.id, email, name: [o.firstName, o.lastName].filter(Boolean).join(' ') || email })
    }
    after = r.paging?.next?.after ?? ''
  } while (after)
  return out
}

export const portalId = cache(async () => String((await hs<{ portalId: number | string }>('/account-info/v3/details')).portalId))

export async function recordUrl(objectTypeId: '0-1' | '0-2' | '0-3', id: string): Promise<string> {
  return `https://app.hubspot.com/contacts/${await portalId()}/record/${objectTypeId}/${id}`
}

const fullName = (p: Obj['properties']) => [p.firstname, p.lastname].filter(Boolean).join(' ') || p.email || ''

export async function searchCompanies(query: string): Promise<{ id: string; name: string; domain: string | null; country: string | null }[]> {
  const r = await post<Page>('/crm/v3/objects/companies/search', { query, limit: 20, properties: ['name', 'domain', 'country'] })
  return r.results.map(o => ({ id: o.id, name: o.properties.name || '', domain: o.properties.domain || null, country: o.properties.country || null }))
}

export async function companyContacts(companyId: string): Promise<{ id: string; name: string; email: string | null }[]> {
  const r = await post<Page>('/crm/v3/objects/contacts/search', {
    filterGroups: [{ filters: [{ propertyName: 'associations.company', operator: 'EQ', value: companyId }] }],
    properties: ['firstname', 'lastname', 'email'],
    limit: 100,
  })
  return r.results.map(o => ({ id: o.id, name: fullName(o.properties), email: o.properties.email || null }))
}

const createObject = async (path: string, body: unknown) => (await post<{ id: string }>(`/crm/v3/objects/${path}`, body)).id

export const createCompany = (name: string, country: string | null) =>
  createObject('companies', { properties: { name, ...(country ? { country } : {}) } })

export async function findContactIdByEmail(email: string): Promise<string | null> {
  const r = await post<Page>('/crm/v3/objects/contacts/search', {
    filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }],
    limit: 1,
  })
  return r.results[0]?.id ?? null
}

export async function findOrCreateContact(p: { name: string; email: string | null; phone: string | null }): Promise<string> {
  const found = p.email ? await findContactIdByEmail(p.email) : null
  if (found) return found
  const [first, ...rest] = p.name.trim().split(/\s+/)
  return createObject('contacts', {
    properties: { firstname: first, ...(rest.length ? { lastname: rest.join(' ') } : {}), ...(p.email ? { email: p.email } : {}), ...(p.phone ? { phone: p.phone } : {}) },
  })
}

export async function createDeal(p: { name: string; pipelineId: string; stageId: string; amount: number | null; ownerId: string | null; companyId: string; contactIds: string[] }): Promise<string> {
  return createObject('deals', {
    properties: {
      dealname: p.name, pipeline: p.pipelineId, dealstage: p.stageId,
      ...(p.amount !== null ? { amount: String(p.amount) } : {}),
      ...(p.ownerId ? { hubspot_owner_id: p.ownerId } : {}),
    },
    associations: [assoc(p.companyId, ASSOC.dealToPrimaryCompany), ...p.contactIds.map(c => assoc(c, ASSOC.dealToContact))],
  })
}

export async function associateContactToCompany(contactId: string, companyId: string): Promise<void> {
  // v4 "default" association needs no type id
  await hs(`/crm/v4/objects/contacts/${encodeURIComponent(contactId)}/associations/default/companies/${encodeURIComponent(companyId)}`, { method: 'PUT' })
}

export function createNote(p: { dealId: string; companyIds: string[]; body: string; at: string }): Promise<string> {
  return createObject('notes', {
    properties: { hs_note_body: p.body, hs_timestamp: p.at },
    associations: [assoc(p.dealId, ASSOC.noteToDeal), ...p.companyIds.map(c => assoc(c, ASSOC.noteToCompany))],
  })
}

/** An email sent from the app, logged as outgoing on the deal, its companies and the HubSpot contacts it went to. `toEmail` is one address or a ", " list. */
export function createEmail(p: { dealId: string; companyIds: string[]; contactIds: string[]; subject: string; html: string; text: string; fromEmail: string; toEmail: string; at: string }): Promise<string> {
  return createObject('emails', {
    properties: {
      hs_timestamp: p.at, hs_email_direction: 'EMAIL', hs_email_status: 'SENT',
      hs_email_subject: p.subject, hs_email_html: p.html, hs_email_text: p.text,
      hs_email_headers: JSON.stringify({ from: { email: p.fromEmail }, to: p.toEmail.split(', ').map(email => ({ email })) }),
    },
    associations: [
      assoc(p.dealId, ASSOC.emailToDeal),
      ...p.companyIds.map(c => assoc(c, ASSOC.emailToCompany)),
      ...p.contactIds.map(c => assoc(c, ASSOC.emailToContact)),
    ],
  })
}

export async function deleteNote(id: string): Promise<void> {
  try {
    await hsRaw(`/crm/v3/objects/notes/${encodeURIComponent(id)}`, { method: 'DELETE' })
  } catch (e) {
    if (!(e instanceof HubspotError && e.status === 404)) throw e
  }
}
