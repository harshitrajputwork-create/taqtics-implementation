import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { Client, ClientMarker, ClientMarkerKey, ClientPhase, ScopeRowType } from '@/lib/types'

/** Day of a 30-day onboarding where each marker is due (Day 1 is the start date). */
const DUE_DAY_OF_30 = { paid: 1, requested: 1, received: 5, configured: 11, approved: 12, trained: 15 } as const

/** Days after the start for a marker due on `day` of 30, scaled to the account's period and kept inside it. */
const dueAt = (day: number) => (period: number) => Math.min(Math.max(0, period - 1), Math.round(((day - 1) * period) / 30))
/** The period's last day, or the day before it, whatever the period's length. */
const lastDay = (period: number) => Math.max(0, period - 1)
const dayBeforeLast = (period: number) => Math.max(0, period - 2)

/**
 * The nine markers every implementation follows, in order. Each is due on a set day of a 30-day onboarding
 * (Payment and Data requested on Day 1, Data received Day 5, Configured Day 11, Approved Day 12, Training
 * Day 15), scaled for other periods; Adoption good is due the day before the period ends, and Onboarding
 * completed and Handed over on its last day.
 * They are ticked in any order.
 */
export const MARKERS: { key: ClientMarkerKey; short: string; label: string; at: (period: number) => number }[] = [
  { key: 'paid', short: 'Paid', label: 'Payment received', at: dueAt(DUE_DAY_OF_30.paid) },
  { key: 'requested', short: 'Req', label: 'Data requested from client', at: dueAt(DUE_DAY_OF_30.requested) },
  { key: 'received', short: 'Rcvd', label: 'Data received from client', at: dueAt(DUE_DAY_OF_30.received) },
  { key: 'configured', short: 'Conf', label: 'Platform configured as per scope', at: dueAt(DUE_DAY_OF_30.configured) },
  { key: 'approved', short: 'Appr', label: 'Configuration approved by client', at: dueAt(DUE_DAY_OF_30.approved) },
  { key: 'trained', short: 'Train', label: 'User training completed', at: dueAt(DUE_DAY_OF_30.trained) },
  { key: 'adopted', short: 'Adopt', label: 'Adoption levels good', at: dayBeforeLast },
  { key: 'onboarded', short: 'Onb', label: 'Onboarding period completed', at: lastDay },
  { key: 'handed_over', short: 'CSM', label: 'Handed over to Customer Success Manager', at: lastDay },
]

/** A phase's markers: the same plan, ending at Onboarding complete. Handover is the account's, once every phase is done. */
export const PHASE_MARKERS = MARKERS.filter(m => m.key !== 'handed_over')

/** Who a marker was ticked by when the migration dated it on the handover because the old plan had no date. */
export const FILLED_ON_HANDOVER = 'Dated on the handover (carried over)'

export const ROLLOUTS = [{ value: 'single', label: 'Single go-live' }, { value: 'phased', label: 'Phased by stores & products' }] as const
export const ONBOARDING_PERIOD_OPTIONS = [7, 10, 15, 21, 30, 45, 60, 90, 120]

export const DOCUMENT_TYPES: { value: string; label: string; short: string }[] = [
  { value: 'cof', label: 'Customer Order Form (COF)', short: 'COF' },
  { value: 'scope', label: 'Scope document', short: 'Scope' },
  { value: 'pao', label: 'Phase Activation Order (PAO)', short: 'PAO' },
  { value: 'msa', label: 'MSA', short: 'MSA' },
  { value: 'invoice', label: 'Invoice', short: 'Invoice' },
  { value: 'payment_receipt', label: 'Payment receipt', short: 'Receipt' },
  { value: 'purchase_order', label: 'Purchase order', short: 'PO' },
  { value: 'nda', label: 'NDA', short: 'NDA' },
  { value: 'change_request', label: 'Change request (CRF)', short: 'CRF' },
  { value: 'other', label: 'Other', short: 'Other' },
]

export type Plan = Pick<Client, 'kickoff_date' | 'tentative_start' | 'onboarding_period_days'>
const iso = (date: Date) => format(date, 'yyyy-MM-dd')

export function periodOf(client: Pick<Client, 'onboarding_period_days'>): number {
  return client.onboarding_period_days && client.onboarding_period_days > 0 ? client.onboarding_period_days : 30
}

/** Day 1: the actual start, or the tentative start until work begins. */
export function startOf(client: Plan): string | null {
  return client.kickoff_date ?? client.tentative_start ?? null
}

/** The planned date of each marker: from the tentative start when one was set, else the actual start. */
export function plannedOn(client: Plan, key: ClientMarkerKey): string | null {
  const base = client.tentative_start ?? client.kickoff_date
  const marker = MARKERS.find(m => m.key === key)
  return base && marker ? iso(addDays(parseISO(base), marker.at(periodOf(client)))) : null
}

export function markerMap(markers: ClientMarker[] | null | undefined): Partial<Record<ClientMarkerKey, ClientMarker>> {
  return Object.fromEntries((markers ?? []).map(m => [m.marker, m]))
}

/** Day of the onboarding period (Day 1 is the start date), or null before it starts. */
export function onboardingDay(client: Plan, today = new Date()): number | null {
  const start = startOf(client)
  if (!start || start > iso(today)) return null
  return differenceInCalendarDays(today, parseISO(start)) + 1
}

/** Days left in the onboarding period; negative once it is over. */
export function daysLeft(client: Plan, today = new Date()): number | null {
  const day = onboardingDay(client, today)
  return day === null ? null : periodOf(client) - day
}

export type AccountStage = 'cancelled' | 'on_hold' | 'handed_over' | 'handover_due' | 'payment_due' | 'not_scheduled' | 'scheduled' | 'overdue' | 'ending_soon' | 'in_progress' | 'onboarded'
export type PhaseStage = Extract<AccountStage, 'not_scheduled' | 'scheduled' | 'payment_due' | 'in_progress' | 'ending_soon' | 'overdue' | 'onboarded'>

type StageInput = Plan & Pick<Client, 'hold_status' | 'is_handed_over'> & { markers?: ClientMarker[]; phases?: ClientPhase[]; phaseMarkers?: Record<string, ClientMarker[]> }

/** A phased account plans its work per phase; its own handover has no plan date of its own. */
const ownMarkers = (client: StageInput) => (client.phases?.length ? [] : MARKERS)

/** Where a paid plan stands against its dates. */
function runningStage(plan: Plan, today: Date): Extract<AccountStage, 'not_scheduled' | 'scheduled' | 'overdue' | 'ending_soon' | 'in_progress'> {
  const start = startOf(plan)
  if (!start) return 'not_scheduled'
  if (start > iso(today)) return 'scheduled'
  const left = daysLeft(plan, today) ?? 0
  if (left < 0) return 'overdue'
  if (left <= 3) return 'ending_soon'
  return 'in_progress'
}

/** Days before a phase's start when its payment is chased. */
const PAYMENT_LEAD_DAYS = 7

/** Where one phase stands: paid before it starts, then run on its own dates until Onboarding complete. */
export function phaseStage(phase: ClientPhase, phaseMarkers: ClientMarker[], today = new Date()): PhaseStage {
  const done = markerMap(phaseMarkers)
  if (done.onboarded) return 'onboarded'
  const plan = phaseAsPlan(phase, phaseMarkers)
  const start = startOf(plan)
  if (!start) return 'not_scheduled'
  if (!done.paid) return start <= iso(addDays(today, PAYMENT_LEAD_DAYS)) ? 'payment_due' : 'scheduled'
  return runningStage(plan, today)
}

/** The phase being worked on: the first one not yet onboarded. */
export function currentPhase(phases: ClientPhase[], phaseMarkers: Record<string, ClientMarker[]>): ClientPhase | null {
  return [...phases].sort((a, b) => a.position - b.position).find(p => !markerMap(phaseMarkers[p.id]).onboarded) ?? null
}

export function allPhasesOnboarded(phases: ClientPhase[], phaseMarkers: Record<string, ClientMarker[]>): boolean {
  return phases.length > 0 && phases.every(p => !!markerMap(phaseMarkers[p.id]).onboarded)
}

/** The stage, the phase it comes from (phased accounts), the dates it is measured on, and phases waiting on payment. */
export interface AccountStatus { stage: AccountStage; phase: ClientPhase | null; plan: Plan & { markers?: ClientMarker[] }; duePhases: ClientPhase[] }

/** Where an account stands. On hold and Cancelled are set by hand; everything else follows the plan, or for a phased account its current phase. */
export function accountStatus(client: StageInput, today = new Date()): AccountStatus {
  const phases = client.phases ?? []
  const idle = (stage: AccountStage): AccountStatus => ({ stage, phase: null, plan: client, duePhases: [] })
  if (client.hold_status === 'cancelled') return idle('cancelled')
  if (client.hold_status === 'on_hold') return idle('on_hold')
  const done = markerMap(client.markers)
  if (client.is_handed_over || done.handed_over) return idle('handed_over')
  if (!phases.length) return idle(done.paid ? runningStage(client, today) : 'payment_due')
  const pm = client.phaseMarkers ?? {}
  const duePhases = phases.filter(p => phaseStage(p, pm[p.id] ?? [], today) === 'payment_due')
  const current = currentPhase(phases, pm)
  if (!current) return { ...idle('handover_due'), duePhases }
  return { stage: phaseStage(current, pm[current.id] ?? [], today), phase: current, plan: phaseAsPlan(current, pm[current.id] ?? []), duePhases }
}

/** When the account was paid: its current phase's payment, or once every phase is done (no current phase), the first phase's. */
export function paidMarker(client: StageInput, today = new Date()): ClientMarker | undefined {
  const status = accountStatus(client, today)
  const own = markerMap(status.plan.markers ?? client.markers).paid
  if (own || status.phase || !client.phases?.length) return own
  const first = [...client.phases].sort((a, b) => a.position - b.position)[0]
  return markerMap(client.phaseMarkers?.[first.id]).paid
}

export function accountStage(client: StageInput, today = new Date()): AccountStage {
  return accountStatus(client, today).stage
}

export const STAGE_LABEL: Record<AccountStage, string> = {
  cancelled: 'Cancelled', on_hold: 'On hold', handed_over: 'Handed over', handover_due: 'Handover due', payment_due: 'Payment due', not_scheduled: 'Not scheduled',
  scheduled: 'Scheduled', overdue: 'Overdue', ending_soon: 'Ending soon', in_progress: 'In progress', onboarded: 'Onboarded',
}

export const STAGE_COLOR: Record<AccountStage, string> = {
  cancelled: 'bg-gray-100 text-gray-500', on_hold: 'bg-amber-50 text-amber-800', handed_over: 'bg-green-50 text-green-700',
  handover_due: 'bg-amber-50 text-amber-800', onboarded: 'bg-green-50 text-green-700',
  payment_due: 'bg-amber-50 text-amber-800', not_scheduled: 'bg-gray-100 text-gray-600', scheduled: 'bg-sky-50 text-sky-700',
  overdue: 'bg-red-50 text-red-700', ending_soon: 'bg-amber-50 text-amber-800', in_progress: 'bg-blue-50 text-blue-700',
}

/** A marker is late once its planned date has passed while the account is still being onboarded. */
export function lateMarkers(client: StageInput, today = new Date()): ClientMarkerKey[] {
  if (client.phases?.length) {
    // A phased account is late on its current phase's plan, once that phase is running.
    const status = accountStatus(client, today)
    if (!status.phase || !['in_progress', 'ending_soon', 'overdue'].includes(status.stage)) return []
    const done = markerMap(status.plan.markers)
    const now = iso(today)
    return PHASE_MARKERS.filter(m => !done[m.key]).map(m => m.key).filter(key => { const p = plannedOn(status.plan, key); return !!p && p < now })
  }
  const stage = accountStage(client, today)
  if (['cancelled', 'on_hold', 'handed_over', 'not_scheduled', 'scheduled'].includes(stage)) return []
  const done = markerMap(client.markers)
  const now = iso(today)
  return ownMarkers(client).filter(m => !done[m.key]).map(m => m.key).filter(key => { const p = plannedOn(client, key); return !!p && p < now })
}

export function isActive(stage: AccountStage): boolean {
  return stage !== 'handed_over' && stage !== 'cancelled'
}

/** Most urgent first. */
export function attentionRank(client: StageInput & { flagged?: boolean }, today = new Date()): number {
  const order: Record<AccountStage, number> = { overdue: 1, ending_soon: 2, payment_due: 3, handover_due: 3, in_progress: 4, onboarded: 4, scheduled: 5, not_scheduled: 6, on_hold: 7, handed_over: 8, cancelled: 9 }
  return (client.flagged ? 0 : 10) + order[accountStage(client, today)] + (lateMarkers(client, today).length ? -0.5 : 0)
}

export interface AccountTodo { key: string; text: string; detail?: string; due?: string | null; overdue?: boolean; href?: string }

/** What is still open: missing documents, an unconfirmed go-live date, and late markers. */
export function accountTodos({ client, documents, goLive, hasSignedScope, phases = [], phaseMarkers = {}, today = new Date() }: {
  client: StageInput
  documents: { doc_type: string; phase_id?: string | null }[]
  phases?: ClientPhase[]
  phaseMarkers?: Record<string, ClientMarker[]>
  goLive: string | null
  hasSignedScope: boolean
  today?: Date
}): AccountTodo[] {
  const todos: AccountTodo[] = []
  const now = iso(today)
  const start = startOf(client)
  const stage = accountStage(client, today)
  if (stage === 'cancelled' || stage === 'handed_over') return todos
  if (!documents.some(d => d.doc_type === 'cof') && !hasSignedScope) todos.push({ key: 'cof', text: 'Attach the signed COF', detail: 'Add it under Signed documents; it can fill in the account details', due: start, overdue: !!start && start < now, href: '#documents' })
  // Once payment is in, finance's first billing-cycle invoice belongs with the account.
  const paid = (client.markers ?? []).find(m => m.marker === 'paid' && !m.phase_id)
  if (paid && !documents.some(d => d.doc_type === 'invoice' || d.doc_type === 'payment_receipt')) todos.push({ key: 'invoice', text: 'Attach the first billing-cycle invoice', detail: 'Add it under Signed documents as Invoice', due: null, overdue: false, href: '#documents' })
  if (!documents.some(d => d.doc_type === 'scope') && !hasSignedScope) todos.push({ key: 'scope', text: 'Upload the signed scope document', detail: 'The scope governs what this onboarding covers', due: start, overdue: !!start && start < now, href: '#documents' })
  for (const p of phases) {
    if (phaseStage(p, phaseMarkers[p.id] ?? [], today) === 'payment_due') {
      const due = startOf(phaseAsPlan(p, []))
      todos.push({ key: `pay-${p.id}`, text: `Collect payment for ${p.name}`, detail: 'Due before the phase starts', due, overdue: !!due && due < now, href: '#plan' })
    }
    if (!documents.some(d => d.doc_type === 'pao' && d.phase_id === p.id)) todos.push({ key: `pao-${p.id}`, text: `Link the signed PAO for ${p.name}`, detail: 'Phase Activation Order', due: p.tentative_start ?? p.actual_start, overdue: !!(p.actual_start ?? p.tentative_start) && (p.actual_start ?? p.tentative_start)! < now, href: '#documents' })
  }
  if (!goLive && !phases.length) { const due = plannedOn(client, 'onboarded'); todos.push({ key: 'go-live', text: 'Confirm the go-live date', detail: 'Needed for the Go-Live Confirmation Report', due, overdue: !!due && due < now, href: '#go-live' }) }
  const done = markerMap(client.markers)
  for (const m of ownMarkers(client)) {
    if (done[m.key]) continue
    const due = plannedOn(client, m.key)
    if (due && due < now) todos.push({ key: m.key, text: m.label, detail: 'Late against the onboarding plan', due, overdue: true, href: '#plan' })
  }
  return todos
}

export function formatShort(date: string | null | undefined): string {
  return date ? format(parseISO(date), 'd MMM') : '—'
}

// ── Phased roll-outs ──

export const PHASE_ADDS = [{ value: 'stores_products', label: 'Stores + products' }, { value: 'stores', label: 'Stores' }, { value: 'products', label: 'Products' }] as const

/** A phase seen through the same plan fields as an account, so the account helpers apply to it. Each phase is paid for on its own. */
export function phaseAsPlan(phase: ClientPhase, phaseMarkers: ClientMarker[]) {
  return {
    kickoff_date: phase.actual_start, tentative_start: phase.tentative_start, onboarding_period_days: phase.onboarding_period_days,
    hold_status: null, is_handed_over: false, markers: phaseMarkers,
  }
}

/** Splits loaded markers into the account's own and each phase's, and sorts the phases. */
export function withPhases<T extends Client>(client: T): T & { phaseMarkers: Record<string, ClientMarker[]> } {
  const all = client.markers ?? []
  const phaseMarkers: Record<string, ClientMarker[]> = {}
  for (const m of all) if (m.phase_id) (phaseMarkers[m.phase_id] ??= []).push(m)
  return { ...client, markers: all.filter(m => !m.phase_id), phases: [...(client.phases ?? [])].sort((a, b) => a.position - b.position), phaseMarkers }
}

export const SCOPE_ROW_TYPES: { value: ScopeRowType; label: string; tile: string }[] = [
  { value: 'locations', label: 'Locations', tile: 'Locations' },
  { value: 'user_ids', label: 'User IDs', tile: 'User IDs' },
  { value: 'checklists', label: 'Checklist', tile: 'Checklists' },
  { value: 'audits', label: 'Audit', tile: 'Audits' },
  { value: 'vm_audits', label: 'VM audit', tile: 'VM audits' },
  { value: 'forms', label: 'Form', tile: 'Forms' },
  { value: 'workflows', label: 'Workflow', tile: 'Workflows' },
  { value: 'issue_types', label: 'Issue type', tile: 'Issue types' },
  { value: 'assets', label: 'Asset', tile: 'Assets' },
  { value: 'training', label: 'Training session', tile: 'Training modules' },
  { value: 'noticeboard', label: 'Noticeboard post', tile: 'Noticeboard posts' },
  { value: 'reports', label: 'Report', tile: 'Reports' },
  { value: 'other', label: 'Other', tile: 'Other' },
]

export const SCOPE_ROW_STATUSES = [
  { value: 'planned', label: 'Planned' }, { value: 'in_progress', label: 'In progress' },
  { value: 'delivered', label: 'Delivered' }, { value: 'dropped', label: 'Dropped' },
] as const

/** Rows to start from when an account has no scope sheet. */
export const STANDARD_SCOPE_ROWS: { label: string; row_type: ScopeRowType }[] = [
  { label: 'Store locations', row_type: 'locations' },
  { label: 'Location user IDs', row_type: 'user_ids' },
  { label: 'Admin / manager users', row_type: 'user_ids' },
  { label: 'Checklists', row_type: 'checklists' },
  { label: 'Audits', row_type: 'audits' },
  { label: 'Forms', row_type: 'forms' },
  { label: 'Training sessions', row_type: 'training' },
]
