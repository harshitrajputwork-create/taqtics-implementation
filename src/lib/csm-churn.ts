/**
 * Churn analysis for the CSM workspace, from the billed counts, status history and save plans. Pure functions.
 * Only entered counts are used: a month nobody counted is "not counted", never filled in. A churned account
 * without a churn date is placed by its last billed month.
 */
import { addMonths, monthOf, type CsmAccount } from './csm'

export type Unit = 'stores' | 'users'
const seriesCache = new WeakMap<CsmAccount, Map<string, { stores: number; users: number }>>()
/**
 * Billed stores or users in a month, as entered. 0 before the first count and while churned; null when the
 * month was not counted (a gap, or a live account nobody counted yet).
 */
export function valueAt(a: CsmAccount, month: string, unit: Unit): number | null {
  if (a.status === 'churned' && a.churnMonth && month >= a.churnMonth) return 0
  let series = seriesCache.get(a)
  if (!series) { series = new Map(a.billedSeries.map(m => [m.month, m])); seriesCache.set(a, series) }
  const entry = series.get(month)
  if (entry) return entry[unit]
  const first = a.billedSeries[0]?.month
  // Not billed before the first count, nor while the status history says it was churned.
  return !first || month < first || churnedAt(a, month) ? 0 : null
}

/**
 * The account's status spells, oldest first: runs of the same status from the status history. Today's churn
 * starts in its churn month (so a corrected churn date moves it rather than adding a second churn), and a
 * churn from the sheet, which has no history, is its own spell.
 */
export function statusSpells(a: CsmAccount): { status: string; from: string }[] {
  const spells: { status: string; from: string }[] = []
  for (const e of [...a.statusEvents].reverse()) {
    const from = monthOf(e.on_date)
    if (spells.at(-1)?.status !== e.status) spells.push({ status: e.status, from })
  }
  if (a.status === 'churned' && a.churnMonth) {
    const last = spells.at(-1)
    if (last?.status === 'churned') last.from = a.churnMonth
    else spells.push({ status: 'churned', from: a.churnMonth })
    spells.sort((x, y) => x.from.localeCompare(y.from))
  }
  return spells
}

/** Whether the account was churned in a month: its status history when there is one, else its status today. */
export function churnedAt(a: CsmAccount, month: string): boolean {
  const spells = statusSpells(a)
  if (!spells.length) return a.status === 'churned'
  return spells.filter(s => s.from <= month).at(-1)?.status === 'churned'
}

/** Every month the account churned: churns it came back from, and today's churn. */
export function churnEpisodes(a: CsmAccount): string[] {
  return statusSpells(a).filter(s => s.status === 'churned').map(s => s.from)
}

/** Churned today, came back after churning, and churns in the last 12 months (a client can churn twice). */
export function churnCounts(accounts: CsmAccount[], thisMonth: string) {
  const yearAgo = addMonths(thisMonth, -12)
  return {
    current: accounts.filter(a => a.status === 'churned').length,
    cameBack: accounts.filter(a => a.status !== 'churned' && a.statusEvents.some(e => e.status === 'churned')).length,
    last12: accounts.reduce((n, a) => n + churnEpisodes(a).filter(m => m > yearAgo && m <= thisMonth).length, 0),
  }
}

// ---------------------------------------------------------------- month-by-month movement

export type MovementKind = 'back' | 'new' | 'growth' | 'shrink' | 'churned'
export const MOVEMENT_KINDS: MovementKind[] = ['back', 'new', 'growth', 'shrink', 'churned']
export const MOVEMENT_LABEL: Record<MovementKind, string> = { back: 'Came back', new: 'New', growth: 'Went up', shrink: 'Went down', churned: 'Churned' }
export type MovementMonth = { month: string; start: number; end: number } & Record<MovementKind, number> & {
  names: Record<MovementKind, { name: string; change: number }[]>
  /** Accounts left out because the month or the one before was not counted. */
  notCounted: string[]
}

/**
 * For each of the last `months` months, over accounts counted in both that month and the one before: billed
 * at the start, what was added (new, came back, went up) and lost (went down, churned), and billed at the end.
 * end = start + back + new + growth - shrink - churned.
 */
export function movement(accounts: CsmAccount[], thisMonth: string, unit: Unit, months = 12): MovementMonth[] {
  const out: MovementMonth[] = []
  for (let k = months - 1; k >= 0; k--) {
    const month = addMonths(thisMonth, -k)
    const prevMonth = addMonths(month, -1)
    const row: MovementMonth = { month, start: 0, end: 0, back: 0, new: 0, growth: 0, shrink: 0, churned: 0, names: { back: [], new: [], growth: [], shrink: [], churned: [] }, notCounted: [] }
    for (const a of accounts) {
      const prev = valueAt(a, prevMonth, unit), cur = valueAt(a, month, unit)
      if (prev === null || cur === null) { if (a.status !== 'churned' || prev !== null || cur !== null) row.notCounted.push(a.name); continue }
      row.start += prev; row.end += cur
      if (prev === cur) continue
      const kind: MovementKind = prev === 0 ? (churnEpisodes(a).some(m => m < month) ? 'back' : 'new') : cur === 0 && churnedAt(a, month) ? 'churned' : cur > prev ? 'growth' : 'shrink'
      row[kind] += Math.abs(cur - prev)
      row.names[kind].push({ name: a.name, change: cur - prev })
    }
    for (const kind of MOVEMENT_KINDS) row.names[kind].sort((x, y) => Math.abs(y.change) - Math.abs(x.change))
    out.push(row)
  }
  return out
}

export type Retention = { from: string; to: string; start: number; kept: number; end: number; gross: number | null; net: number | null; accounts: number; left: number; excluded: { name: string; value: number }[] }
/**
 * What was billed `months` ago against now. `kept` counts each account up to its old count (`gross` = kept /
 * start, ignoring growth); `net` = now / then, growth included. Accounts not counted this month are left out
 * and listed, since a missing count is not a loss.
 */
export function retention(accounts: CsmAccount[], thisMonth: string, unit: Unit, months = 12): Retention {
  const from = addMonths(thisMonth, -months)
  let start = 0, kept = 0, end = 0, count = 0, left = 0
  const excluded: Retention['excluded'] = []
  for (const a of accounts) {
    const s = valueAt(a, from, unit)
    if (!s) continue
    const e = valueAt(a, thisMonth, unit)
    if (e === null) { excluded.push({ name: a.name, value: s }); continue }
    count++; if (!e) left++
    start += s; kept += Math.min(s, e); end += e
  }
  return { from, to: thisMonth, start, kept, end, gross: start ? kept / start : null, net: start ? end / start : null, accounts: count, left, excluded: excluded.sort((x, y) => y.value - x.value) }
}

// ---------------------------------------------------------------- retention by start group

export type Cohort = { key: string; label: string; accounts: number; liveNow: number; at: { months: number; eligible: number; kept: number }[]; unknownChurn: number }
export const COHORT_CHECKPOINTS = [6, 12, 18, 24]
const half = (month: string) => `${month.slice(0, 4)} ${Number(month.slice(5, 7)) <= 6 ? 'Jan–Jun' : 'Jul–Dec'}`

/** Accounts grouped by the half-year they started billing, and the share still billing 6, 12, 18 and 24 months on. */
export function cohorts(accounts: CsmAccount[], thisMonth: string): Cohort[] {
  const map = new Map<string, Cohort & { sort: string }>()
  for (const a of accounts) {
    if (!a.startMonth) continue
    const before = a.startBeforeData
    const key = before ? 'before' : half(a.startMonth)
    const sort = before ? '0000' : `${a.startMonth.slice(0, 4)}${Number(a.startMonth.slice(5, 7)) <= 6 ? 1 : 2}`
    const c = map.get(key) ?? { key, sort, label: before ? 'Already billing when the sheet starts' : key, accounts: 0, liveNow: 0, at: COHORT_CHECKPOINTS.map(months => ({ months, eligible: 0, kept: 0 })), unknownChurn: 0 }
    c.accounts++
    if (a.status !== 'churned') c.liveNow++
    if (a.status === 'churned' && !a.churnMonth) c.unknownChurn++
    else if (!before) for (const point of c.at) {
      const target = addMonths(a.startMonth, point.months)
      if (target > thisMonth) continue
      point.eligible++
      if (!(a.status === 'churned' && a.churnMonth && a.churnMonth <= target)) point.kept++
    }
    map.set(key, c)
  }
  return [...map.values()].sort((x, y) => x.sort.localeCompare(y.sort)).map(({ sort: _sort, ...c }) => c)
}

// ---------------------------------------------------------------- save plans

export function savePlanSummary(accounts: CsmAccount[], today: string) {
  const plans = accounts.flatMap(a => a.savePlans.map(p => ({ ...p, accountName: a.name, owner: a.owner })))
  const saved = plans.filter(p => p.outcome === 'saved').length, lost = plans.filter(p => p.outcome === 'lost').length
  const open = plans.filter(p => p.outcome === 'open').sort((x, y) => (x.due_on ?? '9999').localeCompare(y.due_on ?? '9999'))
  return { plans, open, saved, lost, rate: saved + lost ? saved / (saved + lost) : null, late: open.filter(p => p.due_on && p.due_on < today).length }
}
