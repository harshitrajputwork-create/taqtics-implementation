/**
 * The quarter report the CSM manager asks for: store growth, more stores or users on existing clients
 * (upselling), modules or services sold to existing clients (cross-selling), and overall growth. Every figure
 * compares entered counts: the month before the quarter against its last month. Money only where the billing
 * line has a rate and currency entered, kept per currency (nothing is converted).
 */
import { addMonths, type CsmAccount } from './csm'
import { valueAt } from './csm-churn'
import { billable, type Currency, type CsmAdjustmentRow } from './csm-billing'

export type Money = Partial<Record<Currency, number>>
export type QuarterKind = 'new' | 'back' | 'up' | 'down' | 'closed' | 'same' | 'not_counted'
export const QUARTER_KIND_LABEL: Record<QuarterKind, string> = {
  new: 'New client', back: 'Came back', up: 'More stores or users', down: 'Fewer stores or users', closed: 'Closed', same: 'No change', not_counted: 'Not counted',
}
export type QuarterRow = {
  account: CsmAccount
  kind: QuarterKind
  unit: 'stores' | 'users'
  start: number | null
  end: number | null
  change: number | null
  /** Monthly billing from rates entered on the lines; null when a counted line has no rate or currency. */
  billingStart: Money | null
  billingEnd: Money | null
  /**
   * Stores added and removed on the live platform during the quarter, from the operations portal download.
   * `covers` is false when the file starts inside the quarter: stores that existed on its first day are not counted as added.
   */
  platform: { added: number; removed: number; from: string; to: string; covers: boolean } | null
}
export type QuarterReport = {
  from: string; to: string; before: string; last: string
  rows: QuarterRow[]
  crossSells: (CsmAdjustmentRow & { accountName: string; owner: string })[]
  totals: {
    storesStart: number; storesEnd: number; usersStart: number; usersEnd: number
    accountsStart: number; accountsEnd: number
    byKind: Record<QuarterKind, number>
    /** Billing change on accounts with rates entered for both months, per currency. */
    billingChange: Money; billingCounted: number; billingMissing: number
    platformAdded: number; platformRemoved: number; platformAccounts: number
  }
}

export const quarterStart = (month: string) => {
  const m = Number(month.slice(5, 7))
  return `${month.slice(0, 4)}-${String(m - ((m - 1) % 3)).padStart(2, '0')}-01`
}
export const quarterName = (start: string) => `Q${Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1} ${start.slice(0, 4)}`

const add = (m: Money, c: Currency, v: number) => { m[c] = (m[c] ?? 0) + v }

/** The account's monthly billing in a month from its lines' rates; null when a counted line has no rate. */
export function billingAt(a: CsmAccount, month: string): Money | null {
  const out: Money = {}
  for (const l of a.lines) {
    const count = billable(l.months.find(m => m.month === month) ?? null) ?? 0
    if (count <= 0) continue
    const rate = l.rate === null || l.rate === '' ? null : Number(l.rate)
    if (rate === null || !Number.isFinite(rate) || !l.currency) return null
    add(out, l.currency, l.billing_type === 'fixed' ? rate : rate * count)
  }
  return out
}
export function moneyChange(start: Money, end: Money): Money {
  const out: Money = {}
  for (const c of new Set([...Object.keys(start), ...Object.keys(end)]) as Set<Currency>) {
    const v = (end[c] ?? 0) - (start[c] ?? 0)
    if (v) out[c] = Math.round(v * 100) / 100
  }
  return out
}

export function quarterReport(accounts: CsmAccount[], from: string): QuarterReport {
  const before = addMonths(from, -1), last = addMonths(from, 2), next = addMonths(from, 3)
  const byKind = Object.fromEntries((Object.keys(QUARTER_KIND_LABEL) as QuarterKind[]).map(k => [k, 0])) as QuarterReport['totals']['byKind']
  const totals: QuarterReport['totals'] = { storesStart: 0, storesEnd: 0, usersStart: 0, usersEnd: 0, accountsStart: 0, accountsEnd: 0, byKind, billingChange: {}, billingCounted: 0, billingMissing: 0, platformAdded: 0, platformRemoved: 0, platformAccounts: 0 }
  const rows: QuarterRow[] = []
  for (const a of accounts) {
    if (a.archived) continue
    const unit = a.unit
    const vals = { stores: [valueAt(a, before, 'stores'), valueAt(a, last, 'stores')], users: [valueAt(a, before, 'users'), valueAt(a, last, 'users')] }
    const [start, end] = vals[unit]
    // Not a client in either month: not part of this quarter.
    if (start === 0 && end === 0) continue
    // A client missing a count in either month is listed, but left out of every total rather than half-counted.
    if (start !== null && end !== null) {
      for (const u of ['stores', 'users'] as const) {
        totals[u === 'stores' ? 'storesStart' : 'usersStart'] += vals[u][0] ?? 0
        totals[u === 'stores' ? 'storesEnd' : 'usersEnd'] += vals[u][1] ?? 0
      }
      if (start > 0) totals.accountsStart++
      if (end > 0) totals.accountsEnd++
    }
    const billedBefore = a.billedSeries.some(m => m.month < from && m.stores + m.users > 0)
    const kind: QuarterKind = start === null || end === null ? 'not_counted'
      : start === 0 ? (billedBefore ? 'back' : 'new')
      : end === 0 ? 'closed' : end > start ? 'up' : end < start ? 'down' : 'same'
    const change = start === null || end === null ? null : end - start
    byKind[kind]++
    const billingStart = kind === 'not_counted' ? null : billingAt(a, before)
    const billingEnd = kind === 'not_counted' ? null : billingAt(a, last)
    if (billingStart && billingEnd) {
      totals.billingCounted++
      for (const [c, v] of Object.entries(moneyChange(billingStart, billingEnd)) as [Currency, number][]) add(totals.billingChange, c, v)
    } else if (kind !== 'not_counted') totals.billingMissing++
    let platform: QuarterRow['platform'] = null
    const days = a.platformDays.filter(d => d.day >= from && d.day < next)
    if (days.length) {
      const first = a.platformDays[0].day
      platform = { added: days.reduce((s, d) => s + d.added, 0), removed: days.reduce((s, d) => s + d.removed, 0), from: days[0].day, to: days.at(-1)!.day, covers: first < from }
      totals.platformAdded += platform.added; totals.platformRemoved += platform.removed; totals.platformAccounts++
    }
    rows.push({ account: a, kind, unit, start, end, change, billingStart, billingEnd, platform })
  }
  rows.sort((x, y) => (y.change ?? 0) - (x.change ?? 0) || x.account.name.localeCompare(y.account.name))
  const crossSells = accounts.filter(a => !a.archived).flatMap(a => a.adjustments
    .filter(j => j.kind === 'cross_sell' && j.on_date && j.on_date >= from && j.on_date < next)
    .map(j => ({ ...j, accountName: a.name, owner: a.owner })))
    .sort((x, y) => (x.on_date ?? '').localeCompare(y.on_date ?? ''))
  return { from, to: next, before, last, rows, crossSells, totals }
}
