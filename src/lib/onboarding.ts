// The Onboarding workspace: one private link per company, whatever its stage in the tracker.

/** The lists a client fills in. The last three depend on the modules they are taking. */
export const ONBOARDING_LISTS = [
  { key: 'company', label: 'Company details' },
  { key: 'stores', label: 'Stores' }, { key: 'designations', label: 'Designations' }, { key: 'users', label: 'Users' },
  { key: 'processes', label: 'Processes', module: true }, { key: 'training', label: 'Training', module: true }, { key: 'tickets', label: 'Tickets', module: true },
] as const
export type OnboardingListKey = (typeof ONBOARDING_LISTS)[number]['key']
export type OnboardingModule = 'processes' | 'training' | 'tickets'
export const ONBOARDING_MODULES = ONBOARDING_LISTS.filter(l => 'module' in l) as { key: OnboardingModule; label: string }[]

/** A company the tracker already holds, offered while typing a name. */
export type KnownCompany = { id: string; name: string; kind: 'client' | 'trial' }

export type OnboardingLink = {
  id: string
  /** The hard-to-guess end of the client's address. */
  token: string
  company: string
  /** At most one is set; neither means the company is not in the tracker yet. */
  client_id: string | null
  trial_id: string | null
  sent_to: string | null
  modules: OnboardingModule[]
  created_by_name: string | null
  created_at: string
  opened_at: string | null
  /** The client's last saved change. */
  saved_at: string | null
  submitted_at: string | null
  closed_at: string | null
  /** Rows entered and rows still needing a fix, per list. */
  lists: Partial<Record<OnboardingListKey, { rows: number; to_fix: number }>>
  /** The originals. `id` opens one; the local preview has none. */
  files: { id?: string; name: string; added_at: string }[]
}

export type NewLinkForm = { company: string; clientId: string | null; trialId: string | null; sentTo: string; modules: OnboardingModule[] }
export type OnboardingStatus = 'not_opened' | 'filling' | 'submitted' | 'closed'
export const ONBOARDING_STATUS: Record<OnboardingStatus, string> = { not_opened: 'Not opened', filling: 'Filling in', submitted: 'Submitted', closed: 'Closed' }

export function onboardingStatus(l: Pick<OnboardingLink, 'closed_at' | 'submitted_at' | 'opened_at'>): OnboardingStatus {
  return l.closed_at ? 'closed' : l.submitted_at ? 'submitted' : l.opened_at ? 'filling' : 'not_opened'
}

export const companyStage = (l: Pick<OnboardingLink, 'client_id' | 'trial_id'>) => (l.client_id ? 'Implementation' : l.trial_id ? 'Free trial' : 'Not in tracker')
export const lastActivity = (l: OnboardingLink) => [l.created_at, l.opened_at, l.saved_at, l.submitted_at].reduce<string>((m, d) => (d && Date.parse(d) > Date.parse(m) ? d : m), l.created_at)
export const toFix = (l: OnboardingLink) => Object.values(l.lists).reduce((n, x) => n + (x?.to_fix ?? 0), 0)
export const listsFor = (l: OnboardingLink) => ONBOARDING_LISTS.filter(x => !('module' in x) || l.modules.includes(x.key as OnboardingModule))

/** Days without any activity after which a link still with the client is worth a reminder. */
export const QUIET_DAYS = 3
export function quietDays(l: OnboardingLink, now: number): number {
  const s = onboardingStatus(l)
  if (s === 'submitted' || s === 'closed') return 0
  const days = Math.floor((now - Date.parse(lastActivity(l))) / 86_400_000)
  return days >= QUIET_DAYS ? days : 0
}

const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()

/** The tracker's own record for a typed name, so typing it in full links it just like picking it. Implementation wins over an old trial. */
export function knownCompany(name: string, known: KnownCompany[]): KnownCompany | null {
  const hits = known.filter(k => same(k.name, name))
  return hits.find(k => k.kind === 'client') ?? hits[0] ?? null
}

/** The company's link that is still open, if there is one: a second would split its data in two. */
export function openLinkFor(form: Pick<NewLinkForm, 'company' | 'clientId' | 'trialId'>, links: OnboardingLink[]): OnboardingLink | null {
  return links.find(l => !l.closed_at && (same(l.company, form.company) || (!!form.clientId && l.client_id === form.clientId) || (!!form.trialId && l.trial_id === form.trialId))) ?? null
}

export function parseNewLink(form: NewLinkForm): { error: string } | { company: string; client_id: string | null; trial_id: string | null; sent_to: string | null; modules: OnboardingModule[] } {
  const company = form.company.trim().replace(/\s+/g, ' ')
  if (!company) return { error: 'Enter the company name.' }
  if (company.length > 200) return { error: 'Keep the company name under 200 characters.' }
  const sent = form.sentTo.trim()
  if (sent.length > 200) return { error: 'Keep the contact under 200 characters.' }
  return { company, client_id: form.clientId, trial_id: form.clientId ? null : form.trialId, sent_to: sent || null, modules: ONBOARDING_MODULES.map(m => m.key).filter(k => form.modules.includes(k)) }
}

/** 128 random bits: nobody can guess another company's link. */
export function newLinkToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('')
}

export const LINK_BASE = 'https://implementation.taqtics.in/start/'
export const linkMessage = (l: OnboardingLink, address: string) =>
  `Hi${l.sent_to ? ` ${l.sent_to.split(',')[0].trim()}` : ''}, please use this link to share ${l.company}'s details for Taqtics. You can upload the files you already have, stop any time and continue later.\n${address}`
