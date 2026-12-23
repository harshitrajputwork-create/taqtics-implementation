/**
 * CSM workspace (private preview): the CSM book that lives in the Account_Billing Excel today, as accounts,
 * billing lines and monthly counts. Nothing is pulled from client accounts; usage stays in the internal
 * portal. An account linked to an implementation account also uses that account's notes, payments and the
 * billing job's store counts.
 *
 * Only what someone entered (or the sheet and tracker hold) is shown: no scores, no estimated dates, no
 * counts standing in for months nobody entered. "Needs attention" flags state a fact with its figures.
 */
import { invoicesOf, sumMoney, type CsmAdjustmentRow, type CsmInvoiceRow, type Invoice, type Money } from './csm-billing'

export type BookStatus = 'active' | 'hold' | 'churned'
export type BillingCycle = 'monthly' | 'quarterly' | 'half_yearly' | 'yearly'
export type ChurnReason = 'price' | 'low_adoption' | 'competitor' | 'stores_closed' | 'business_closed' | 'product_gap' | 'support' | 'budget' | 'other'

export type CsmAccountRow = {
  /** Entered by mistake: kept, but left out of every total. */
  archived?: boolean
  id: string
  client_id: string | null
  name: string
  master_id: string | null
  region: string | null
  account_manager: string | null
  size: string | null
  status: BookStatus
  store_count: number | null
  user_count: number | null
  billing_frequency: BillingCycle | null
  billing_unit: string | null
  spoc_name: string | null
  spoc_email: string | null
  spoc_phone: string | null
  loi_date: string | null
  live_date: string | null
  renewal_date: string | null
  churned_on: string | null
  churn_reason: ChurnReason | null
  churn_note: string | null
  churn_confirmed_via: string | null
  billed_till: string | null
  paid_till: string | null
  source: 'manual' | 'sheet'
  // From the CSM team's Accounts Master, as they entered it.
  /** The CSM named in the Accounts Master (may differ from the billing sheet's account manager). */
  csm_name?: string | null
  /** The CSM's own rating. */
  health?: Health | null
  /** Module in use: true = Yes, false = No; a module not listed was not entered. */
  modules?: Partial<Record<ModuleKey, boolean>> | null
  checklist_count?: number | null
  audit_count?: number | null
  spoc_level1?: string | null
  spoc_level2?: string | null
  spoc_level3?: string | null
  csm_remarks?: string | null
}
export type Health = 'good' | 'fair' | 'poor'
export const HEALTH_LABEL: Record<Health, string> = { good: 'Good', fair: 'Fair', poor: 'Poor' }
/** The modules the Accounts Master tracks, in its column order. */
export const MODULES = [
  { key: 'checklist', label: 'Task & Checklist' }, { key: 'audits', label: 'Audits' }, { key: 'action_point', label: 'Action Point' }, { key: 'vm', label: 'VM' },
  { key: 'ticket', label: 'Ticket' }, { key: 'assets', label: 'Assets' }, { key: 'learning', label: 'Learning' }, { key: 'bi_dashboard', label: 'BI Dashboard' },
] as const
export type ModuleKey = typeof MODULES[number]['key']
/** A dated step taken on an account at risk: the Accounts Master's ICU log. */
export type CsmIcuStep = { id: string; account_id: string; on_date: string | null; step: string; by_name: string | null; created_at: string }
export type CsmLineRow = {
  /** Entered by mistake: its counts are left out. */
  archived?: boolean
  id: string
  account_id: string
  label: string | null
  billing_entity: string | null
  status: BookStatus
  billing_type: 'store' | 'user' | 'fixed' | null
  billing_cycle: BillingCycle | null
  service_start: string | null
  account_manager: string | null
  rate: number | string | null
  /** The currency of the rate, when entered. */
  currency?: 'INR' | 'USD' | 'AED' | null
  rate_note: string | null
  position: number
}
export type CsmCountRow = {
  line_id: string
  month: string
  start_count: number | null
  mid_count: number | null
  start_note: string | null
  mid_note: string | null
  updated_by_name: string | null
  verified_by_name: string | null
  invoiced: boolean
  /** 'portal' when the count came from the operations portal; null or missing when someone typed it. */
  start_source?: 'portal' | null
  mid_source?: 'portal' | null
}
/** An account's operations-portal URL: https://{tenant}.taqtics.co on its cluster. */
export type CsmPortalLink = { account_id: string; cluster: string; tenant: string }
/** A portal URL's store count on a day (written by the store-count job). */
export type CsmPortalCount = { cluster: string; tenant: string; snapshot_date: string; functional: number }
// Implementation (tracker) data, used only for accounts linked to one.
export type CsmClientRow = {
  id: string
  name: string
  csm_name: string | null
  handed_over_to_kam: string | null
  is_handed_over: boolean
  hold_status: string | null
  flagged: boolean | null
  stores_subscribed: number | null
  mrr_usd: number | string | null
  modules: string[] | null
  account_url: string | null
}
export type CsmStoreCount = { client_id: string; snapshot_date: string; functional: number; non_functional: number; total: number }
export type CsmDocument = { client_id: string; doc_type: string; reference: string; signed_on: string; title: string | null }
export type CsmMarker = { client_id: string; phase_id: string | null; marker: string; done_on: string | null }
export type CsmNote = { client_id: string | null; created_at: string; author_name: string | null; content: string; is_blocker: boolean | null; blocker_resolved_at: string | null }
export type CsmGoLive = { client_id: string; confirmed_date: string | null }
export type CsmStatusEvent = { id: string; account_id: string; status: BookStatus; on_date: string; reason: ChurnReason | null; note: string | null; by_name: string | null; created_at: string }
export type SaveOutcome = 'open' | 'saved' | 'lost'
export type CsmSavePlan = { id: string; account_id: string; opened_on: string; risk: string | null; plan: string; due_on: string | null; outcome: SaveOutcome; closed_on: string | null; outcome_note: string | null; by_name: string | null }

export type CsmRaw = {
  accounts: CsmAccountRow[]
  lines: CsmLineRow[]
  counts: CsmCountRow[]
  clients: CsmClientRow[]
  storeCounts: CsmStoreCount[]
  documents: CsmDocument[]
  markers: CsmMarker[]
  notes: CsmNote[]
  goLive: CsmGoLive[]
  invoices: CsmInvoiceRow[]
  adjustments: CsmAdjustmentRow[]
  statusEvents?: CsmStatusEvent[]
  savePlans?: CsmSavePlan[]
  icuSteps?: CsmIcuStep[]
  /** Daily store counts from the operations portal's store-status download. */
  platformDays?: CsmPlatformDay[]
  /** Which portal URL(s) each account is, and the portal's counts for them. */
  portalLinks?: CsmPortalLink[]
  portalCounts?: CsmPortalCount[]
}

/** One day of an account's stores on the live platform, from the operations portal (Tenant statistics download). */
export type CsmPlatformDay = { account_id: string; day: string; functional: number; non_functional: number; added: number; removed: number; file_name: string | null }

export type RiskKey = 'health_poor' | 'count_missing' | 'billed_drop' | 'low_adoption' | 'no_contact' | 'unpaid' | 'hold' | 'flagged' | 'open_blocker' | 'renewal_soon' | 'owner_not_current' | 'overdue_invoice'
export type AccountPortal = { cluster: string; tenant: string; sharedWith: string[]; counts: { date: string; functional: number }[] }

/** Something that needs attention: a fact, with its figures in `detail`. */
export type Risk = { key: RiskKey; label: string; detail: string }

export type CsmLine = CsmLineRow & {
  months: { month: string; start: number | null; mid: number | null; note: string | null; updatedBy: string | null; verifiedBy: string | null; invoiced: boolean; startSource: 'portal' | null; midSource: 'portal' | null }[]
  latest: { month: string; count: number | null; note: string | null } | null
}

export type CsmAccount = {
  id: string
  row: CsmAccountRow
  /** Entered by mistake: the workspace leaves it out of every view but its own list. */
  archived: boolean
  name: string
  owner: string
  status: BookStatus
  region: string | null
  size: string | null
  linked: { id: string; name: string; accountUrl: string | null; modules: string[] } | null
  mrr: number | null
  lines: CsmLine[]
  billedSeries: { month: string; stores: number; users: number }[]
  /** What the account is billed on: stores, or users when every line is per user. */
  unit: 'stores' | 'users'
  billedStores: number | null
  billedUsers: number | null
  functional: number | null
  storeSeries: { date: string; functional: number }[]
  /** The account's operations-portal URLs, the other accounts that share each one, and its counts (oldest first). */
  portals: AccountPortal[]
  countMissing: number
  liveSince: string | null
  /** The renewal date, only when someone entered it. */
  renewal: string | null
  daysToRenewal: number | null
  /** The churn date, only when entered or logged. */
  churnDate: string | null
  /** The last month with a billed count above zero. */
  lastBilledMonth: string | null
  /** Go-live month when known, else the first month with a count. */
  startMonth: string | null
  /** The first count is in the sheet's first month, so the account may have started earlier. */
  startBeforeData: boolean
  /**
   * Churned accounts, for month-by-month analysis: the churn date's month when entered, else the first month
   * with no billing after the last count. Never shown as a churn date.
   */
  churnMonth: string | null
  statusEvents: CsmStatusEvent[]
  savePlans: CsmSavePlan[]
  /** The ICU log, newest first. */
  icuSteps: CsmIcuStep[]
  /** Platform store counts by day, oldest first. */
  platformDays: CsmPlatformDay[]
  lastNote: { at: string; by: string | null; text: string } | null
  documents: { type: string; reference: string; signedOn: string; title: string | null }[]
  invoices: Invoice[]
  adjustments: CsmAdjustmentRow[]
  /** Unpaid and still to collect, per currency. */
  outstanding: Money
  /** Past the due date and not disputed, per currency. */
  overdue: Money
  risks: Risk[]
}

export const STATUS_LABEL: Record<BookStatus, string> = { active: 'Active', hold: 'Hold', churned: 'Churned' }
/** What the team calls the monthly Green / Amber / Red call on an account. */
export const CYCLE_LABEL: Record<BillingCycle, string> = { monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', yearly: 'Yearly' }
export const CHURN_REASONS: { value: ChurnReason; label: string }[] = [
  { value: 'low_adoption', label: 'Low adoption' },
  { value: 'price', label: 'Price' },
  { value: 'budget', label: 'Budget cut' },
  { value: 'competitor', label: 'Moved to a competitor' },
  { value: 'product_gap', label: 'Missing feature' },
  { value: 'support', label: 'Support or service' },
  { value: 'stores_closed', label: 'Stores closed' },
  { value: 'business_closed', label: 'Business closed or sold' },
  { value: 'other', label: 'Other' },
]
export const churnReasonLabel = (reason: ChurnReason | null) => CHURN_REASONS.find(r => r.value === reason)?.label ?? 'Not given'
export const RISK_LABEL: Record<RiskKey, string> = {
  health_poor: 'CSM rated health Poor',
  count_missing: "This month's count not entered",
  billed_drop: 'Billed count went down',
  low_adoption: 'Fewer stores working than billed',
  no_contact: 'No tracker note in 30 days',
  unpaid: 'No payment marked in the tracker',
  hold: 'On hold',
  flagged: 'Flagged in the tracker',
  open_blocker: 'Open blocker in the tracker',
  renewal_soon: 'Renewal in the next 60 days',
  owner_not_current: 'Account manager is not in the current CSM team',
  overdue_invoice: 'Invoice past its due date',
}
/** The CSM team today (Yudi manages it). A live account owned by anyone else is flagged for reassignment. */
export const CURRENT_CSMS = ['Yudi', 'Nikhil', 'Akshatha Poojary', 'Ashish', 'Siddharth', 'Ajesh Prashant']

const DAY = 86_400_000
const dateOnly = (value: string) => value.slice(0, 10)
const daysBetween = (from: string, to: string) => Math.round((Date.parse(dateOnly(to)) - Date.parse(dateOnly(from))) / DAY)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const format = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
export const monthOf = (iso: string) => `${iso.slice(0, 7)}-01`

export function addMonths(iso: string, months: number): string {
  const d = new Date(`${dateOnly(iso)}T00:00:00Z`)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + months)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return d.toISOString().slice(0, 10)
}


const STATUS_ORDER: Record<BookStatus, number> = { active: 0, hold: 1, churned: 2 }

function groupBy<T>(rows: T[], key: (row: T) => string | null): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const row of rows) {
    const k = key(row)
    if (k) map.set(k, [...(map.get(k) ?? []), row])
  }
  return map
}

/**
 * Billed stores and users per month across an account's lines: only months with a count entered, each line
 * with its billed figure (the count on the 15th when entered, else the 1st). A month nobody counted is left out.
 */
export function billedByMonth(lines: CsmLine[], thisMonth: string): { month: string; stores: number; users: number }[] {
  const byMonth = new Map<string, { month: string; stores: number; users: number }>()
  for (const line of lines) for (const m of line.months) {
    const value = m.mid ?? m.start
    if (value === null || m.month > thisMonth) continue
    const row = byMonth.get(m.month) ?? { month: m.month, stores: 0, users: 0 }
    if (line.billing_type === 'user') row.users += value; else row.stores += value
    byMonth.set(m.month, row)
  }
  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month))
}

export function buildCsmAccounts(raw: CsmRaw, today: string): CsmAccount[] {
  const thisMonth = monthOf(today)
  const linesBy = groupBy(raw.lines, l => l.account_id)
  const countsBy = groupBy(raw.counts, c => c.line_id)
  const clients = new Map(raw.clients.map(c => [c.id, c]))
  const jobCounts = groupBy(raw.storeCounts, s => s.client_id)
  const portalKey = (p: { cluster: string; tenant: string }) => `${p.cluster}/${p.tenant}`
  const portalLinksBy = groupBy(raw.portalLinks ?? [], p => p.account_id)
  const accountsOnPortal = groupBy(raw.portalLinks ?? [], portalKey)
  const accountName = new Map(raw.accounts.map(a => [a.id, a.name]))
  const portalCountsBy = groupBy(raw.portalCounts ?? [], portalKey)
  const docs = groupBy(raw.documents, d => d.client_id)
  const markers = groupBy(raw.markers, m => m.client_id)
  const notes = groupBy(raw.notes, n => n.client_id)
  const goLive = new Map(raw.goLive.map(g => [g.client_id, g.confirmed_date]))
  const invoicesBy = groupBy(invoicesOf(raw.invoices, today), i => i.account_id)
  const adjustmentsBy = groupBy(raw.adjustments, a => a.account_id)
  const eventsBy = groupBy(raw.statusEvents ?? [], e => e.account_id)
  const plansBy = groupBy(raw.savePlans ?? [], p => p.account_id)
  const icuBy = groupBy(raw.icuSteps ?? [], p => p.account_id)
  const platformBy = groupBy(raw.platformDays ?? [], p => p.account_id)
  const firstDataMonth = raw.counts.reduce<string | null>((min, c) => (min === null || dateOnly(c.month) < min ? dateOnly(c.month) : min), null)

  return raw.accounts.map((row): CsmAccount => {
    const client = row.client_id ? clients.get(row.client_id) ?? null : null
    const lines: CsmLine[] = (linesBy.get(row.id) ?? []).filter(l => !l.archived).slice().sort((a, b) => a.position - b.position).map(line => {
      const months = (countsBy.get(line.id) ?? []).map(c => ({
        month: dateOnly(c.month), start: c.start_count, mid: c.mid_count, note: c.start_note ?? c.mid_note,
        updatedBy: c.updated_by_name, verifiedBy: c.verified_by_name, invoiced: c.invoiced,
        startSource: c.start_source ?? null, midSource: c.mid_source ?? null,
      })).sort((a, b) => a.month.localeCompare(b.month))
      const withValue = months.filter(m => m.start !== null || m.mid !== null || m.note)
      const last = withValue.at(-1)
      return { ...line, months, latest: last ? { month: last.month, count: last.mid ?? last.start, note: last.start === null && last.mid === null ? last.note : null } : null }
    })

    const billedSeries = billedByMonth(lines, thisMonth)
    const unit: 'stores' | 'users' = lines.length && lines.every(l => l.billing_type === 'user') ? 'users' : 'stores'
    const lastBilled = billedSeries.at(-1) ?? null
    const activeLines = lines.filter(l => l.status === 'active')
    const countMissing = row.status === 'active' ? activeLines.filter(l => !l.months.some(m => m.month === thisMonth && (m.start !== null || m.mid !== null || m.note))).length : 0

    const series = (client ? jobCounts.get(client.id) ?? [] : []).map(s => ({ date: dateOnly(s.snapshot_date), functional: s.functional })).sort((a, b) => a.date.localeCompare(b.date))
    const latestJob = series.at(-1) ?? null
    const accountNotes = (client ? notes.get(client.id) ?? [] : []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at))
    const lastNote = accountNotes[0] ?? null
    const invoices = (invoicesBy.get(row.id) ?? []).sort((a, b) => b.invoice_date.localeCompare(a.invoice_date))
    const paid = client ? (markers.get(client.id) ?? []).some(m => m.marker === 'paid' && !m.phase_id) : false

    const starts = lines.map(l => l.service_start).filter((d): d is string => !!d).sort()
    const liveSince = row.live_date ?? (client ? goLive.get(client.id) ?? null : null) ?? starts[0] ?? null
    const renewal = row.renewal_date
    const daysToRenewal = renewal ? daysBetween(today, renewal) : null
    const billedStores = lastBilled ? lastBilled.stores : row.store_count

    // Billed count now against three months before (stores, or users for accounts billed only per user).
    const before = lastBilled ? billedSeries.filter(m => m.month <= addMonths(lastBilled.month, -3)).at(-1) : null
    const dropped = lastBilled && before && lastBilled[unit] < before[unit] ? { from: before[unit], to: lastBilled[unit], since: before.month } : null

    const owner = row.account_manager?.trim() || lines.find(l => l.account_manager)?.account_manager?.trim() || client?.csm_name?.trim() || client?.handed_over_to_kam?.trim() || 'Unassigned'
    const risks: Risk[] = []
    const add = (key: RiskKey, detail: string) => risks.push({ key, label: RISK_LABEL[key], detail })
    if (row.status !== 'churned') {
      if (row.health === 'poor') add('health_poor', row.csm_remarks ? row.csm_remarks.slice(0, 160) : 'Health: Poor')
      const overdue = invoices.filter(i => i.state === 'overdue' && !i.disputed).sort((x, y) => (y.daysOverdue as number) - (x.daysOverdue as number))
      if (countMissing) add('count_missing', `${countMissing} of ${activeLines.length} billing ${activeLines.length === 1 ? 'line' : 'lines'} not counted for ${format(thisMonth)}`)
      if (dropped) add('billed_drop', `${dropped.from} to ${dropped.to} ${unit} since ${format(dropped.since)}`)
      if (latestJob && billedStores && latestJob.functional < billedStores) add('low_adoption', `${latestJob.functional} of ${billedStores} billed stores working on ${day(latestJob.date)}`)
      if (client && (!lastNote || daysBetween(lastNote.created_at, today) > 30)) add('no_contact', lastNote ? `Last note ${day(lastNote.created_at)}` : 'No notes yet')
      if (overdue.length) add('overdue_invoice', `${overdue.length === 1 ? overdue[0].invoice_no : `${overdue.length} invoices, oldest ${overdue[0].invoice_no}`}: ${overdue[0].daysOverdue} days past due`)
      else if (!invoices.length && client?.is_handed_over && !paid) add('unpaid', 'Handed over, no payment marked')
      if (row.status === 'hold') add('hold', 'Status is Hold')
      if (client?.flagged) add('flagged', 'Flagged on the implementation account')
      const blockers = accountNotes.filter(n => n.is_blocker && !n.blocker_resolved_at)
      if (blockers.length) add('open_blocker', `${blockers.length} open since ${day(blockers.at(-1)!.created_at)}`)
      if (daysToRenewal !== null && daysToRenewal >= 0 && daysToRenewal <= 60) add('renewal_soon', `Renews ${day(renewal as string)}`)
      if (!CURRENT_CSMS.includes(owner)) add('owner_not_current', owner)
    }
    const counted = lines.flatMap(l => l.months.filter(m => ((m.mid ?? m.start) ?? 0) > 0).map(m => m.month)).sort()
    const events = (eventsBy.get(row.id) ?? []).slice().sort((a, b) => b.on_date.localeCompare(a.on_date) || b.created_at.localeCompare(a.created_at))
    const churnEvent = events.find(e => e.status === 'churned')
    const churnDate = row.status === 'churned' ? row.churned_on ?? churnEvent?.on_date ?? null : null
    const lastBilledMonth = counted.at(-1) ?? null
    const churnMonth = row.status !== 'churned' ? null : churnDate ? monthOf(churnDate) : lastBilledMonth ? addMonths(lastBilledMonth, 1) : null
    const startMonth = liveSince ? monthOf(liveSince) : counted[0] ?? null
    const mrr = client?.mrr_usd === null || client?.mrr_usd === undefined || client.mrr_usd === '' ? null : Number(client.mrr_usd)

    return {
      id: row.id,
      row,
      archived: !!row.archived,
      name: row.name,
      owner,
      status: row.status,
      region: row.region,
      size: row.size,
      linked: client ? { id: client.id, name: client.name, accountUrl: client.account_url, modules: client.modules ?? [] } : null,
      mrr: mrr !== null && Number.isFinite(mrr) ? mrr : null,
      lines,
      billedSeries,
      unit,
      billedStores,
      billedUsers: lastBilled && lines.some(l => l.billing_type === 'user') ? lastBilled.users : row.user_count,
      functional: latestJob?.functional ?? null,
      storeSeries: series,
      portals: (portalLinksBy.get(row.id) ?? []).map(p => ({
        cluster: p.cluster, tenant: p.tenant,
        sharedWith: (accountsOnPortal.get(portalKey(p)) ?? []).filter(o => o.account_id !== row.id).map(o => accountName.get(o.account_id) ?? 'Another account').sort(),
        counts: (portalCountsBy.get(portalKey(p)) ?? []).map(c => ({ date: dateOnly(c.snapshot_date), functional: c.functional })).sort((a, b) => a.date.localeCompare(b.date)),
      })).sort((a, b) => a.tenant.localeCompare(b.tenant) || a.cluster.localeCompare(b.cluster)),
      countMissing,
      liveSince: liveSince ? dateOnly(liveSince) : null,
      renewal,
      daysToRenewal,
      churnDate,
      lastBilledMonth,
      startMonth,
      startBeforeData: !liveSince && !!startMonth && startMonth === firstDataMonth,
      churnMonth,
      statusEvents: events,
      savePlans: (plansBy.get(row.id) ?? []).slice().sort((a, b) => b.opened_on.localeCompare(a.opened_on)),
      platformDays: (platformBy.get(row.id) ?? []).slice().sort((a, b) => a.day.localeCompare(b.day)),
      icuSteps: (icuBy.get(row.id) ?? []).slice().sort((a, b) => (b.on_date ?? '').localeCompare(a.on_date ?? '') || b.created_at.localeCompare(a.created_at)),
      lastNote: lastNote ? { at: lastNote.created_at, by: lastNote.author_name, text: lastNote.content } : null,
      documents: (client ? docs.get(client.id) ?? [] : []).map(d => ({ type: d.doc_type, reference: d.reference, signedOn: dateOnly(d.signed_on), title: d.title })).sort((a, b) => b.signedOn.localeCompare(a.signedOn)),
      invoices,
      adjustments: (adjustmentsBy.get(row.id) ?? []).slice().sort((a, b) => (b.on_date ?? '').localeCompare(a.on_date ?? '')),
      outstanding: sumMoney(invoices.map(i => ({ currency: i.currency, amount: i.outstanding }))),
      overdue: sumMoney(invoices.filter(i => i.state === 'overdue' && !i.disputed).map(i => ({ currency: i.currency, amount: i.outstanding }))),
      risks,
    }
  }).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.risks.length - a.risks.length || a.name.localeCompare(b.name))
}

export type PortfolioSummary = {
  accounts: number
  /** Accounts with at least one thing that needs attention, and the stores they bill. */
  needAttention: number
  storesNeedingAttention: number
  hold: number
  billedStores: number
  billedUsers: number
  countsMissing: number
  renewalsIn90: number
  risks: { key: RiskKey; label: string; count: number }[]
}

/** The live book: pass accounts that have not churned. */
export function portfolioSummary(accounts: CsmAccount[]): PortfolioSummary {
  const riskCounts = new Map<RiskKey, number>()
  let needAttention = 0, storesNeedingAttention = 0, billedStores = 0, billedUsers = 0, countsMissing = 0, renewalsIn90 = 0, hold = 0
  for (const a of accounts) {
    if (a.risks.length) { needAttention++; storesNeedingAttention += a.billedStores ?? 0 }
    if (a.status === 'hold') hold++
    billedStores += a.billedStores ?? 0
    billedUsers += a.billedUsers ?? 0
    if (a.countMissing) countsMissing++
    if (a.daysToRenewal !== null && a.daysToRenewal >= 0 && a.daysToRenewal <= 90) renewalsIn90++
    for (const r of a.risks) riskCounts.set(r.key, (riskCounts.get(r.key) ?? 0) + 1)
  }
  const risks = [...riskCounts].map(([key, count]) => ({ key, label: RISK_LABEL[key], count })).sort((a, b) => b.count - a.count)
  return { accounts: accounts.length, needAttention, storesNeedingAttention, hold, billedStores, billedUsers, countsMissing, renewalsIn90, risks }
}

export type Breakdown = { key: string; count: number; stores: number }
export type ChurnSummary = {
  churned: CsmAccount[]
  storesLost: number
  byReason: Breakdown[]
  byOwner: Breakdown[]
  byRegion: Breakdown[]
  bySize: Breakdown[]
  byYear: Breakdown[]
  withReason: number
  avgMonthsToChurn: number | null
  rate: number | null
}

/** The last billed store count before an account churned. */
export function storesAtChurn(a: CsmAccount): number {
  const last = a.billedSeries.filter(m => m.stores > 0).at(-1)
  return last?.stores ?? a.row.store_count ?? 0
}

/** Churned accounts and the stores that left with them, by reason, CSM, region, size and year. */
export function churnSummary(accounts: CsmAccount[]): ChurnSummary {
  const churned = accounts.filter(a => a.status === 'churned').sort((a, b) => (b.churnDate ?? '').localeCompare(a.churnDate ?? '') || a.name.localeCompare(b.name))
  const tally = (keys: (a: CsmAccount) => string[]) => {
    const map = new Map<string, Breakdown>()
    for (const a of churned) for (const key of keys(a)) {
      const row = map.get(key) ?? { key, count: 0, stores: 0 }
      row.count++; row.stores += storesAtChurn(a)
      map.set(key, row)
    }
    return [...map.values()].sort((x, y) => y.count - x.count || y.stores - x.stores || x.key.localeCompare(y.key))
  }
  const months = churned.filter(a => a.liveSince && a.churnDate && a.churnDate >= a.liveSince).map(a => daysBetween(a.liveSince as string, a.churnDate as string) / 30.44)
  return {
    churned,
    storesLost: churned.reduce((sum, a) => sum + storesAtChurn(a), 0),
    byReason: tally(a => [churnReasonLabel(a.row.churn_reason)]),
    byOwner: tally(a => [a.owner]),
    byRegion: tally(a => [a.region?.trim() || 'Not set']),
    bySize: tally(a => [a.size?.trim() || 'Not set']),
    byYear: tally(a => [a.churnDate ? a.churnDate.slice(0, 4) : 'No churn date']).sort((x, y) => x.key.localeCompare(y.key)),
    withReason: churned.filter(a => a.row.churn_reason).length,
    avgMonthsToChurn: months.length ? Math.round(10 * months.reduce((s, m) => s + m, 0) / months.length) / 10 : null,
    rate: accounts.length ? churned.length / accounts.length : null,
  }
}

/** Accounts (not churned) renewing in the next `days` days, soonest first. */
export function upcomingRenewals(accounts: CsmAccount[], days = 90): CsmAccount[] {
  return accounts
    .filter(a => a.status !== 'churned' && a.daysToRenewal !== null && a.daysToRenewal >= 0 && a.daysToRenewal <= days)
    .sort((a, b) => (a.daysToRenewal as number) - (b.daysToRenewal as number))
}

const isIsoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The editable account fields, as the form sends them (all strings). */
export type AccountForm = {
  id?: string; name: string; clientId: string; region: string; accountManager: string; size: string; status: string
  storeCount: string; userCount: string; billingFrequency: string; billingUnit: string; spocName: string; spocEmail: string; spocPhone: string
  loiDate: string; liveDate: string; renewalDate: string; churnedOn: string; churnReason: string; churnNote: string; churnConfirmedVia: string; billedTill: string; paidTill: string
  archived?: boolean
  // Accounts Master fields; optional so a form without them leaves them empty.
  csmName?: string; health?: string; checklistCount?: string; auditCount?: string; spocLevel1?: string; spocLevel2?: string; spocLevel3?: string; csmRemarks?: string
  /** Per module: 'yes', 'no' or '' (not entered). */
  modules?: Partial<Record<string, string>>
}
export type AccountInput = Omit<CsmAccountRow, 'id' | 'master_id' | 'source'> & { id: string | null }

export function parseAccountInput(form: Partial<AccountForm>, today: string): AccountInput | { error: string } {
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null
  const date = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const whole = (v: unknown) => (typeof v === 'string' && v.trim() ? Number(v.trim()) : null)
  const name = text(form.name, 200)
  if (!name) return { error: 'Enter the account name.' }
  const id = typeof form.id === 'string' && form.id ? form.id : null
  if (id && !UUID.test(id)) return { error: 'Unknown account.' }
  // An account entered by mistake gives up its tracker link, so the real account can take it.
  const clientId = typeof form.clientId === 'string' && form.clientId && !form.archived ? form.clientId : null
  if (clientId && !UUID.test(clientId)) return { error: 'Pick a tracker account from the list.' }
  if (form.status !== 'active' && form.status !== 'hold' && form.status !== 'churned') return { error: 'Choose a status.' }
  const storeCount = whole(form.storeCount), userCount = whole(form.userCount)
  for (const n of [storeCount, userCount]) if (n !== null && (!Number.isInteger(n) || n < 0)) return { error: 'Store and user counts must be whole numbers.' }
  const checklistCount = whole(form.checklistCount), auditCount = whole(form.auditCount)
  for (const n of [checklistCount, auditCount]) if (n !== null && (!Number.isInteger(n) || n < 0)) return { error: 'Checklist and audit counts must be whole numbers.' }
  const health = form.health ? (form.health in HEALTH_LABEL ? form.health as Health : undefined) : null
  if (health === undefined) return { error: 'Choose Good, Fair or Poor.' }
  const modules: Partial<Record<ModuleKey, boolean>> = {}
  for (const m of MODULES) { const v = form.modules?.[m.key]; if (v === 'yes' || v === 'no') modules[m.key] = v === 'yes' }
  const frequency = typeof form.billingFrequency === 'string' && form.billingFrequency ? form.billingFrequency : null
  if (frequency && !(frequency in CYCLE_LABEL)) return { error: 'Choose a billing frequency.' }
  const dates = { loi_date: date(form.loiDate), live_date: date(form.liveDate), renewal_date: date(form.renewalDate), billed_till: date(form.billedTill), paid_till: date(form.paidTill), churned_on: date(form.churnedOn) }
  for (const v of Object.values(dates)) if (v && !isIsoDate(v)) return { error: 'Enter valid dates.' }
  const email = text(form.spocEmail, 320)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Enter a valid SPOC email.' }
  let churnReason: ChurnReason | null = null
  if (form.status === 'churned') {
    if (!dates.churned_on) return { error: 'Enter the date the account churned.' }
    if (dates.churned_on > today) return { error: 'The churn date cannot be in the future.' }
    churnReason = CHURN_REASONS.find(r => r.value === form.churnReason)?.value ?? null
    if (!churnReason) return { error: 'Choose why the account churned.' }
  } else dates.churned_on = null
  return {
    id, client_id: clientId, name, region: text(form.region, 100), account_manager: text(form.accountManager, 100), size: text(form.size, 50), status: form.status,
    store_count: storeCount, user_count: userCount, billing_frequency: frequency as BillingCycle | null, billing_unit: text(form.billingUnit, 100),
    spoc_name: text(form.spocName, 200), spoc_email: email, spoc_phone: text(form.spocPhone, 50), ...dates,
    churn_reason: churnReason, churn_note: form.status === 'churned' ? text(form.churnNote, 1000) : null, churn_confirmed_via: text(form.churnConfirmedVia, 200),
    archived: !!form.archived,
    csm_name: text(form.csmName, 100), health, modules, checklist_count: checklistCount, audit_count: auditCount,
    spoc_level1: text(form.spocLevel1, 300), spoc_level2: text(form.spocLevel2, 300), spoc_level3: text(form.spocLevel3, 300), csm_remarks: text(form.csmRemarks, 2000),
  }
}

export type IcuStepForm = { accountId: string; onDate: string; step: string }
export type IcuStepInput = { account_id: string; on_date: string | null; step: string }
export function parseIcuStepInput(f: Partial<IcuStepForm>, today: string): IcuStepInput | { error: string } {
  if (typeof f.accountId !== 'string' || !UUID.test(f.accountId)) return { error: 'Unknown account.' }
  const step = typeof f.step === 'string' ? f.step.trim() : ''
  if (!step) return { error: 'Write the step taken.' }
  if (step.length > 2000) return { error: 'Keep the step under 2,000 characters.' }
  const on = typeof f.onDate === 'string' && f.onDate.trim() ? f.onDate.trim() : null
  if (on && !isIsoDate(on)) return { error: 'Enter a valid date.' }
  if (on && on > today) return { error: 'The date cannot be in the future.' }
  return { account_id: f.accountId, on_date: on, step }
}

export type SavePlanForm = { id?: string; accountId: string; risk: string; plan: string; dueOn: string; outcome: string; outcomeNote: string }
export type SavePlanInput = { id: string | null; account_id: string; risk: string | null; plan: string; due_on: string | null; outcome: SaveOutcome; outcome_note: string | null }
export function parseSavePlanInput(f: Partial<SavePlanForm>): SavePlanInput | { error: string } {
  if (typeof f.accountId !== 'string' || !UUID.test(f.accountId)) return { error: 'Unknown account.' }
  const id = typeof f.id === 'string' && f.id ? f.id : null
  if (id && !UUID.test(id)) return { error: 'Unknown save plan.' }
  const plan = typeof f.plan === 'string' ? f.plan.trim().slice(0, 2000) : ''
  if (!plan) return { error: 'Write what you will do to keep the account.' }
  const due = typeof f.dueOn === 'string' && f.dueOn.trim() ? f.dueOn.trim() : null
  if (due && !isIsoDate(due)) return { error: 'Enter a valid due date.' }
  if (f.outcome !== 'open' && f.outcome !== 'saved' && f.outcome !== 'lost') return { error: 'Choose the outcome.' }
  const note = typeof f.outcomeNote === 'string' ? f.outcomeNote.trim().slice(0, 1000) : ''
  if (f.outcome !== 'open' && !note) return { error: 'Say what happened.' }
  return { id, account_id: f.accountId, risk: typeof f.risk === 'string' && f.risk.trim() ? f.risk.trim().slice(0, 200) : null, plan, due_on: due, outcome: f.outcome, outcome_note: note || null }
}

/** The status event to log when an account is added or its status changes; null when the status is unchanged. */
export function statusEventFor(before: BookStatus | null, after: AccountInput, today: string): Omit<CsmStatusEvent, 'id' | 'account_id' | 'by_name' | 'created_at'> | null {
  if (before === after.status) return null
  return { status: after.status, on_date: after.status === 'churned' ? after.churned_on ?? today : today, reason: after.status === 'churned' ? after.churn_reason : null, note: after.status === 'churned' ? after.churn_note : null }
}

/** Saving this plan would leave the account with two open save plans. */
export function secondOpenPlan(plans: Pick<CsmSavePlan, 'id' | 'account_id' | 'outcome'>[], input: Pick<SavePlanInput, 'id' | 'account_id' | 'outcome'>): boolean {
  return input.outcome === 'open' && plans.some(p => p.account_id === input.account_id && p.outcome === 'open' && p.id !== input.id)
}
export const SECOND_OPEN_PLAN = 'This account already has an open save plan: update that one, or close it first.'

/**
 * A churn from the sheet has no status history, and coming back clears the churn date. So when an account
 * whose current churn was never logged comes back, log that churn first: the churn date, else billed-till,
 * else the month after its last count.
 */
export function unloggedChurn(
  before: Pick<CsmAccountRow, 'status' | 'churned_on' | 'billed_till' | 'churn_reason' | 'churn_note'> | null,
  after: Pick<AccountInput, 'status'>, latestEvent: Pick<CsmStatusEvent, 'status'> | null, lastCounted: string | null,
): Omit<CsmStatusEvent, 'id' | 'account_id' | 'by_name' | 'created_at'> | null {
  if (before?.status !== 'churned' || after.status === 'churned' || latestEvent?.status === 'churned') return null
  const on = before.churned_on ?? before.billed_till ?? (lastCounted ? addMonths(monthOf(lastCounted), 1) : null)
  return on ? { status: 'churned', on_date: on, reason: before.churn_reason, note: before.churn_note ?? 'Logged when the account came back' } : null
}

/**
 * The CSM a signed-in person is, from their profile name: an exact match, else a unique first-name match.
 * Null when it matches nobody or more than one person, so the page asks instead of guessing.
 */
export function csmFor(fullName: string | null | undefined, team: string[] = CURRENT_CSMS): string | null {
  const name = fullName?.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!name) return null
  const exact = team.find(c => c.toLowerCase() === name)
  if (exact) return exact
  const first = name.split(' ')[0]
  const hits = team.filter(c => c.toLowerCase().split(/\s+/)[0] === first)
  return hits.length === 1 ? hits[0] : null
}

/** One change applied to several accounts at once. */
export type BulkForm = { ids: string[]; field: string; value: string; module?: string }
export type BulkPatch = { health: Health | null } | { account_manager: string } | { module: ModuleKey; value: boolean | null }
export type BulkInput = { ids: string[]; patch: BulkPatch }
export const BULK_LIMIT = 500
export function parseBulkInput(f: Partial<BulkForm>): BulkInput | { error: string } {
  const ids = Array.isArray(f.ids) ? [...new Set(f.ids)] : []
  if (!ids.length) return { error: 'Select at least one account.' }
  if (ids.length > BULK_LIMIT) return { error: `Select at most ${BULK_LIMIT} accounts at a time.` }
  if (ids.some(i => typeof i !== 'string' || !UUID.test(i))) return { error: 'Unknown account.' }
  const value = typeof f.value === 'string' ? f.value.trim() : ''
  if (f.field === 'health') {
    if (value && !(value in HEALTH_LABEL)) return { error: 'Choose Good, Fair or Poor.' }
    return { ids, patch: { health: (value || null) as Health | null } }
  }
  if (f.field === 'accountManager') {
    const name = value.slice(0, 100)
    if (!name) return { error: 'Choose the CSM to move them to.' }
    return { ids, patch: { account_manager: name } }
  }
  if (f.field === 'module') {
    const m = MODULES.find(x => x.key === f.module)
    if (!m) return { error: 'Choose a module.' }
    if (value && value !== 'yes' && value !== 'no') return { error: 'Choose Yes, No or Not entered.' }
    return { ids, patch: { module: m.key, value: value ? value === 'yes' : null } }
  }
  return { error: 'Choose what to change.' }
}
/** The account's modules with one module set, or removed when it is not entered. */
export function withModule(modules: Partial<Record<ModuleKey, boolean>> | null | undefined, key: ModuleKey, value: boolean | null) {
  const next = { ...(modules ?? {}) }
  if (value === null) delete next[key]
  else next[key] = value
  return next
}
