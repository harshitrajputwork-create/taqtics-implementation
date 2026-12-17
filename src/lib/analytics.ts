import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { Client, ClientMarker, TrialAccount, TrialUseCase } from '@/lib/types'
import { FILLED_ON_HANDOVER, MARKERS, PHASE_MARKERS, accountStage, isActive, markerMap, phaseAsPlan, plannedOn, withPhases } from '@/lib/implementations'
import { TRIAL_MILESTONES, milestoneMap, trialLength, trialStage } from '@/lib/trials'

export type AnalyticsTrial = TrialAccount & { use_cases?: TrialUseCase[] }
export type AnalyticsClient = ReturnType<typeof withPhases<Client>>
export interface Blocker { kind: 'trial' | 'onboarding'; accountId: string; accountName: string; content: string; author: string | null; at: string }

export interface Filters {
  period: '30' | '90' | '180' | '365' | 'all'
  sales: string[]
  impl: string[]
  sizes: string[]
  products: string[]
  outcome: 'any' | 'open' | 'completed' | 'converted' | 'lost_stalled'
  countries: string[]
  sectors: string[]
}

export const EMPTY_FILTERS: Filters = { period: 'all', sales: [], impl: [], sizes: [], products: [], outcome: 'any', countries: [], sectors: [] }
export const SIZES = ['Small', 'Medium', 'Large', 'Enterprise']

const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const days = (a: string, b: string) => differenceInCalendarDays(parseISO(b), parseISO(a))
const countriesOf = (v: string | null | undefined) => (v ?? '').split(',').map(s => s.trim()).filter(Boolean)
export const ownerOf = (a: { owner?: { full_name: string | null; email: string } | null }) => a.owner?.full_name?.split(' ')[0] ?? a.owner?.email ?? 'Unassigned'
const mrr = (v: number | null | undefined) => Number(v ?? 0)

/** Products a trial shows: its modules and the modules of its use cases. */
export function trialProducts(t: AnalyticsTrial): string[] {
  return [...new Set([...(t.modules ?? []), ...(t.use_cases ?? []).map(u => u.module).filter((m): m is string => !!m)])]
}
/** Products an onboarding covers: the account's modules and those of its phases. */
export function clientProducts(c: AnalyticsClient): string[] {
  return [...new Set([...(c.modules ?? []), ...(c.phases ?? []).flatMap(p => p.modules)])]
}

export type Outcome = 'open' | 'completed' | 'converted' | 'lost_stalled'
export function outcomeOf(t: TrialAccount): Outcome {
  if (t.status === 'Converted' || t.status === 'Closed - Won') return 'converted'
  if (t.status === 'Lost' || t.status === 'Closed - Lost' || t.status === 'Stalled') return 'lost_stalled'
  if (t.status === 'Completed') return 'completed'
  return 'open'
}
export const OUTCOME_LABEL: Record<Outcome, string> = { open: 'Active', completed: 'Completed (deciding)', converted: 'Won', lost_stalled: 'Lost / stalled' }

function inPeriod(date: string | null | undefined, period: Filters['period'], today: Date): boolean {
  if (period === 'all') return true
  if (!date) return false
  return days(date.slice(0, 10), iso(today)) <= Number(period)
}
const any = (selected: string[], values: string[]) => !selected.length || values.some(v => selected.includes(v))

export function filterTrials(trials: AnalyticsTrial[], f: Filters, today = new Date()): AnalyticsTrial[] {
  return trials.filter(t => inPeriod(t.created_at, f.period, today)
    && any(f.sales, [t.sales_spoc ?? '']) && any(f.impl, [ownerOf(t)]) && any(f.sizes, [t.company_size ?? ''])
    && any(f.products, trialProducts(t)) && (f.outcome === 'any' || outcomeOf(t) === f.outcome)
    && any(f.countries, countriesOf(t.country)) && any(f.sectors, [t.industry ?? '']))
}
export function filterClients(clients: AnalyticsClient[], f: Filters, today = new Date()): AnalyticsClient[] {
  return clients.filter(c => inPeriod(c.created_at, f.period, today)
    && any(f.sales, [c.sales_spoc ?? '']) && any(f.impl, [ownerOf(c)]) && any(f.sizes, [c.ticket_size ?? ''])
    && any(f.products, clientProducts(c)) && any(f.countries, countriesOf(c.country)) && any(f.sectors, [c.industry ?? '']))
}

// ── Trials ──

/** Days a finished or running trial went past its period; 0 when on time, null before it starts. */
export function trialDaysLate(t: TrialAccount, today = new Date()): number | null {
  if (!t.trial_start_date) return null
  const end = t.trial_end_date ?? (['Active', 'Stalled'].includes(t.status) ? iso(today) : null)
  if (!end) return null
  return Math.max(0, days(t.trial_start_date, end) - trialLength(t))
}

/** When each trial milestone is due: configured and trained early, use by Day 2, the catch-up halfway, the closure call before the end. */
export function milestoneDue(t: TrialAccount, key: string): string | null {
  if (!t.trial_start_date) return null
  const len = trialLength(t)
  const offset = { configured: 0, trained: 1, used: 2, catch_up: Math.min(Math.max(0, len - 1), Math.ceil(len / 2)), closure_call: Math.max(0, len - 1), ended: len }[key] ?? 0
  return iso(addDays(parseISO(t.trial_start_date), offset))
}

export function trialKpis(trials: AnalyticsTrial[], today = new Date()) {
  const converted = trials.filter(t => outcomeOf(t) === 'converted')
  const lostStalled = trials.filter(t => outcomeOf(t) === 'lost_stalled')
  const closed = converted.length + lostStalled.length
  const open = trials.filter(t => outcomeOf(t) === 'open' || outcomeOf(t) === 'completed')
  const started = trials.filter(t => trialDaysLate(t, today) !== null)
  const late = started.filter(t => (trialDaysLate(t, today) ?? 0) > 0)
  return {
    requested: trials.length, open: trials.length - closed,
    conversion: closed ? converted.length / closed : null, won: converted.length, closed,
    wonMrr: converted.reduce((s, t) => s + mrr(t.mrr_usd), 0), wonCount: converted.length,
    lostMrr: lostStalled.reduce((s, t) => s + mrr(t.mrr_usd), 0), lost: lostStalled.filter(t => t.status !== 'Stalled').length, stalled: lostStalled.filter(t => t.status === 'Stalled').length,
    pipeline: open.reduce((s, t) => s + mrr(t.mrr_usd), 0), pipelineCount: open.length,
    lateShare: started.length ? late.length / started.length : null,
  }
}

export function trialFunnel(trials: AnalyticsTrial[], today = new Date()) {
  const has = (t: TrialAccount, key: string) => !!milestoneMap(t.milestones)[key as keyof ReturnType<typeof milestoneMap>]
  const steps: [string, (t: AnalyticsTrial) => boolean][] = [
    ['Requested', () => true],
    ['Started', t => !!t.trial_start_date && t.trial_start_date <= iso(today)],
    ['Configured', t => has(t, 'configured')],
    ['Users trained', t => has(t, 'trained')],
    ['In use (submissions)', t => has(t, 'used')],
    ['Catch-up meeting held', t => has(t, 'catch_up')],
    ['Closure call done', t => has(t, 'closure_call')],
    ['Trial completed', t => has(t, 'ended') || t.status === 'Completed' || outcomeOf(t) === 'converted'],
    ['Won', t => outcomeOf(t) === 'converted'],
  ]
  return steps.map(([label, test]) => ({ label, count: trials.filter(test).length }))
}

/** Won out of closed (won, lost or stalled) for each value of a dimension. */
export function conversionBy(trials: AnalyticsTrial[], keys: (t: AnalyticsTrial) => string[], order?: string[]) {
  const map = new Map<string, { total: number; won: number; closed: number }>()
  for (const t of trials) for (const k of keys(t)) {
    const row = map.get(k) ?? { total: 0, won: 0, closed: 0 }
    row.total++
    if (outcomeOf(t) === 'converted') { row.won++; row.closed++ } else if (outcomeOf(t) === 'lost_stalled') row.closed++
    map.set(k, row)
  }
  const rows = [...map.entries()].map(([key, r]) => ({ key, ...r, rate: r.closed ? r.won / r.closed : null }))
  return order ? order.map(k => rows.find(r => r.key === k) ?? { key: k, total: 0, won: 0, closed: 0, rate: null }) : rows.sort((a, b) => b.total - a.total)
}

export function mrrBySize(trials: AnalyticsTrial[]) {
  return SIZES.map(size => {
    const mine = trials.filter(t => t.company_size === size)
    const sum = (o: Outcome[]) => mine.filter(t => o.includes(outcomeOf(t))).reduce((s, t) => s + mrr(t.mrr_usd), 0)
    return { size, won: sum(['converted']), open: sum(['open', 'completed']), lost: sum(['lost_stalled']) }
  })
}

export function startedPerMonth(trials: AnalyticsTrial[]) {
  const map = new Map<string, { started: number; converted: number }>()
  for (const t of trials) {
    if (!t.trial_start_date) continue
    const key = t.trial_start_date.slice(0, 7)
    const row = map.get(key) ?? { started: 0, converted: 0 }
    row.started++
    if (outcomeOf(t) === 'converted') row.converted++
    map.set(key, row)
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, r]) => ({ month, label: format(parseISO(`${month}-01`), 'MMM yyyy'), ...r }))
}

// ── Onboardings ──

/** Days late for each marker of an account (or its phases): done after plan, or open past plan. */
export function markerDelays(c: AnalyticsClient, today = new Date()): { key: string; late: number | null }[] {
  const now = iso(today)
  const targets = c.phases?.length
    ? c.phases.map(p => phaseAsPlan(p, c.phaseMarkers[p.id] ?? []))
    : [{ ...c, markers: c.markers ?? [] }]
  const out: { key: string; late: number | null }[] = []
  for (const t of targets) {
    const done = markerMap(t.markers as ClientMarker[])
    // Phases own their Paid and end at Onboarding complete.
    for (const m of c.phases?.length ? PHASE_MARKERS : MARKERS) {
      const planned = plannedOn(t, m.key)
      if (!planned) continue
      // A date filled in on the handover is not when the work was done.
      if (done[m.key]?.done_by_name === FILLED_ON_HANDOVER) continue
      const actual = done[m.key]?.done_on
      if (actual) out.push({ key: m.key, late: Math.max(0, days(planned, actual)) })
      else if (planned < now && isActive(accountStage(c, today))) out.push({ key: m.key, late: days(planned, now) })
    }
  }
  return out
}

export function onboardingKpis(clients: AnalyticsClient[], today = new Date()) {
  const active = clients.filter(c => isActive(accountStage(c, today)))
  const overdue = active.filter(c => accountStage(c, today) === 'overdue')
  return { live: active.length, liveMrr: active.reduce((s, c) => s + mrr(c.mrr_usd), 0), overdue: overdue.length, overdueShare: active.length ? overdue.length / active.length : null }
}

// ── Delays & blockers ──

export function trialMilestoneDelays(trials: AnalyticsTrial[], today = new Date()) {
  const now = iso(today)
  return TRIAL_MILESTONES.filter(m => m.key !== 'ended').map(m => {
    let total = 0, late = 0, count = 0
    for (const t of trials) {
      const due = milestoneDue(t, m.key)
      if (!due || due > now) continue
      const done = milestoneMap(t.milestones)[m.key]?.done_on
      const running = ['running', 'ending_soon', 'overdue'].includes(trialStage(t, today))
      if (!done && !running) continue
      count++
      const d = done ? days(due, done) : days(due, now)
      if (d > 0) { late++; total += d }
    }
    return { label: m.label, late, count, avg: late ? total / late : 0 }
  })
}

export function onboardingMarkerDelays(clients: AnalyticsClient[], today = new Date()) {
  const all = clients.flatMap(c => markerDelays(c, today))
  return MARKERS.filter(m => m.key !== 'paid').map(m => {
    const mine = all.filter(d => d.key === m.key)
    const late = mine.filter(d => (d.late ?? 0) > 0)
    return { label: m.label, late: late.length, count: mine.length, avg: late.length ? late.reduce((s, d) => s + (d.late ?? 0), 0) / late.length : 0 }
  })
}

export const BLOCKER_THEMES: { theme: string; pattern: RegExp }[] = [
  { theme: 'Client data or inputs pending', pattern: /data|input|list|share|sent|matrix|sheet|details|information/i },
  { theme: 'Commercial / budget', pattern: /quote|price|pricing|budget|commercial|invoice|payment|po\b|approval of the quote|cfo/i },
  { theme: 'Client ownership and adoption', pattern: /owner|adoption|resign|logging|nobody|travel|escalat|push|not using|usage/i },
  { theme: 'IT, SSO or integration', pattern: /\bit\b|sso|firewall|whitelist|integration|api|ad group|network|device|tablet/i },
  { theme: 'Training', pattern: /train|trainer|session/i },
  { theme: 'Taqtics side', pattern: /taqtics|our side|internal|bug|product team|feature/i },
]
export function blockerTheme(text: string): string {
  return BLOCKER_THEMES.find(t => t.pattern.test(text))?.theme ?? 'Other'
}
export function blockerThemes(blockers: Blocker[]) {
  const rows = [...BLOCKER_THEMES.map(t => t.theme), 'Other'].map(theme => {
    const mine = blockers.filter(b => blockerTheme(b.content) === theme)
    return { theme, trials: mine.filter(b => b.kind === 'trial').length, onboardings: mine.filter(b => b.kind === 'onboarding').length, total: mine.length }
  })
  return rows.filter(r => r.total > 0).sort((a, b) => b.total - a.total)
}

export function mostDelayed(trials: AnalyticsTrial[], clients: AnalyticsClient[], today = new Date()) {
  const rows = [
    ...clients.map(c => ({ id: c.id, name: c.name, kind: 'Onboarding' as const, href: `/clients/${c.id}`, days: markerDelays(c, today).reduce((s, d) => s + (d.late ?? 0), 0) })),
    ...trials.map(t => {
      const now = iso(today)
      const total = TRIAL_MILESTONES.reduce((s, m) => {
        const due = milestoneDue(t, m.key)
        if (!due || due > now) return s
        const done = milestoneMap(t.milestones)[m.key]?.done_on
        const running = ['running', 'ending_soon', 'overdue'].includes(trialStage(t, today))
        if (!done && !running) return s
        return s + Math.max(0, done ? days(due, done) : days(due, now))
      }, 0)
      return { id: t.id, name: t.name, kind: 'Trial' as const, href: `/trial/${t.id}`, days: total }
    }),
  ]
  return rows.filter(r => r.days > 0).sort((a, b) => b.days - a.days).slice(0, 10)
}

// ── Reps and products ──

export function repRows(trials: AnalyticsTrial[], clients: AnalyticsClient[], blockers: Blocker[], keyOf: (a: { sales_spoc?: string | null; owner?: { full_name: string | null; email: string } | null }) => string, today = new Date()) {
  const keys = [...new Set([...trials.map(keyOf), ...clients.map(keyOf)])].filter(Boolean)
  return keys.map(key => {
    const mine = trials.filter(t => keyOf(t) === key)
    const onb = clients.filter(c => keyOf(c) === key)
    const k = trialKpis(mine, today)
    const lates = mine.map(t => trialDaysLate(t, today)).filter((d): d is number => d !== null)
    const ids = new Set([...mine.map(t => t.id), ...onb.map(c => c.id)])
    return {
      key, trials: mine.length, won: k.won, closed: k.closed, conversion: k.conversion, wonMrr: k.wonMrr, pipeline: k.pipeline,
      avgLate: lates.length ? lates.reduce((s, d) => s + d, 0) / lates.length : 0,
      onboardings: onb.length, onboardingMrr: onb.reduce((s, c) => s + mrr(c.mrr_usd), 0),
      overdue: onb.filter(c => accountStage(c, today) === 'overdue').length,
      blockers: blockers.filter(b => ids.has(b.accountId)).length,
      bySize: Object.fromEntries(SIZES.map(s => [s, mine.filter(t => t.company_size === s).length])) as Record<string, number>,
      trialMrr: mine.reduce((s, t) => s + mrr(t.mrr_usd), 0),
    }
  }).sort((a, b) => (b.conversion ?? -1) - (a.conversion ?? -1) || b.trials - a.trials)
}

export function productRows(trials: AnalyticsTrial[], clients: AnalyticsClient[], today = new Date()) {
  const products = [...new Set([...trials.flatMap(trialProducts), ...clients.flatMap(clientProducts)])].sort()
  return products.map(product => {
    const mine = trials.filter(t => trialProducts(t).includes(product))
    const cases = mine.flatMap(t => (t.use_cases ?? []).filter(u => u.module === product))
    const live = cases.filter(u => u.status !== 'dropped')
    const k = trialKpis(mine, today)
    const onb = clients.filter(c => clientProducts(c).includes(product))
    return {
      product, trials: mine.length, share: trials.length ? mine.length / trials.length : 0, useCases: cases.length,
      adoption: live.length ? live.filter(u => u.status === 'in_use').length / live.length : null, dropped: cases.filter(u => u.status === 'dropped').length,
      conversion: k.conversion, won: k.won, closed: k.closed, wonMrr: k.wonMrr, pipeline: k.pipeline,
      onboardings: onb.length, stores: onb.reduce((s, c) => s + (c.stores_subscribed ?? 0), 0), onboardingMrr: onb.reduce((s, c) => s + mrr(c.mrr_usd), 0),
      overdue: onb.filter(c => accountStage(c, today) === 'overdue').length,
      status: Object.fromEntries(['in_use', 'shared', 'configured', 'to_build', 'dropped'].map(s => [s, cases.filter(u => u.status === s).length])) as Record<string, number>,
    }
  }).sort((a, b) => b.trials - a.trials || b.onboardings - a.onboardings)
}

export function conversionByProductCount(trials: AnalyticsTrial[]) {
  const map = new Map<number, AnalyticsTrial[]>()
  for (const t of trials) { const n = trialProducts(t).length; map.set(n, [...(map.get(n) ?? []), t]) }
  return [...map.entries()].sort(([a], [b]) => a - b).map(([n, list]) => {
    const k = trialKpis(list)
    return { n, trials: list.length, won: k.won, closed: k.closed, rate: k.conversion, avgMrr: list.length ? list.reduce((s, t) => s + mrr(t.mrr_usd), 0) / list.length : 0 }
  })
}

// ── Explore ──

export type Dataset = 'trials' | 'onboardings'
export const DIMENSIONS: { key: string; label: string; trial: (t: AnalyticsTrial) => string[]; client: (c: AnalyticsClient) => string[] }[] = [
  { key: 'sales', label: 'Sales rep', trial: t => [t.sales_spoc ?? 'Not set'], client: c => [c.sales_spoc ?? 'Not set'] },
  { key: 'impl', label: 'Impl rep', trial: t => [ownerOf(t)], client: c => [ownerOf(c)] },
  { key: 'size', label: 'Account size', trial: t => [t.company_size ?? 'Not set'], client: c => [c.ticket_size ?? 'Not set'] },
  { key: 'country', label: 'Country', trial: t => countriesOf(t.country).length ? countriesOf(t.country) : ['Not set'], client: c => countriesOf(c.country).length ? countriesOf(c.country) : ['Not set'] },
  { key: 'sector', label: 'Sector', trial: t => [t.industry ?? 'Not set'], client: c => [c.industry ?? 'Not set'] },
  { key: 'product', label: 'Product', trial: t => trialProducts(t).length ? trialProducts(t) : ['None'], client: c => clientProducts(c).length ? clientProducts(c) : ['None'] },
  { key: 'status', label: 'Status', trial: t => [OUTCOME_LABEL[outcomeOf(t)]], client: c => [accountStage(c)] },
  { key: 'month', label: 'Start month', trial: t => [t.trial_start_date ? format(parseISO(t.trial_start_date), 'MMM yyyy') : 'Not started'], client: c => [(c.kickoff_date ?? c.tentative_start) ? format(parseISO((c.kickoff_date ?? c.tentative_start) as string), 'MMM yyyy') : 'Not started'] },
]

export function pivot<T extends { id: string; mrr_usd?: number | null }>(items: T[], rowsOf: (x: T) => string[], colsOf: (x: T) => string[], measure: 'count' | 'mrr') {
  const rows = [...new Set(items.flatMap(rowsOf))].sort()
  const cols = [...new Set(items.flatMap(colsOf))].sort((a, b) => (SIZES.indexOf(a) + 1 || 99) - (SIZES.indexOf(b) + 1 || 99) || a.localeCompare(b))
  const cell = (r: string, c: string) => items.filter(x => rowsOf(x).includes(r) && colsOf(x).includes(c))
  const value = (list: T[]) => (measure === 'count' ? list.length : list.reduce((s, x) => s + mrr(x.mrr_usd), 0))
  return { rows, cols, cell, value }
}

