// The trial summary for the closure call: what the prospect's team did during the trial and what the
// checks found, built from the live submissions. Submissions by anyone@taqtics.co are left out.
import { istDay } from './ist'

export type SummarySubmission = {
  received_at: string
  form_id: string | null
  process_title: string | null
  store_name: string | null
  user_name: string | null
  user_email: string | null
  compliance: number | null
  non_compliances: number | null
  action_points: number | null
  /** Taqtics' filingStatus: ON_TIME, LATE, … */
  filing: string | null
  /** Minutes the checklist took, from Taqtics' timeTaken. */
  minutes: number | null
  internal?: boolean
}

export type DayRow = { day: string; submissions: number; stores: number; avgCompliance: number | null }
export type StoreRow = { store: string; submissions: number; avgCompliance: number | null; nonCompliances: number; lastAt: string }
export type FormRow = { form: string; formId: string | null; submissions: number; avgCompliance: number | null; onTimePct: number | null; avgMinutes: number | null }

export type TrialSummary = {
  submissions: number
  stores: number
  users: number
  forms: number
  activeDays: number
  avgCompliance: number | null
  onTimePct: number | null
  nonCompliances: number
  actionPoints: number
  avgMinutes: number | null
  /** Average compliance in the first half of the active days against the second half; null with under 2 active days. */
  trend: { firstHalf: number | null; secondHalf: number | null; days: [string, string] } | null
  days: DayRow[]
  storeRows: StoreRow[]
  formRows: FormRow[]
  firstAt: string | null
  lastAt: string | null
}

const avg = (values: (number | null | undefined)[]): number | null => {
  const nums = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  return nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null
}
const pct = (part: number, whole: number) => whole ? Math.round((part / whole) * 100) : null
const groupBy = <T,>(rows: T[], key: (r: T) => string) => {
  const map = new Map<string, T[]>()
  for (const r of rows) map.set(key(r), [...(map.get(key(r)) ?? []), r])
  return map
}

/** Every day from the first to the last (inclusive), so days with no submissions show as gaps, not missing rows. */
function daysBetween(first: string, last: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(`${first}T00:00:00Z`); t <= Date.parse(`${last}T00:00:00Z`) && out.length < 120; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

/** Numeric columns can arrive as text ("80", "0"); anything that isn't a finite number becomes null. */
const num = (v: unknown): number | null => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isFinite(n) ? n : null }

export function summarizeTrial(all: SummarySubmission[], window?: { start: string | null; end: string | null }): TrialSummary {
  const rows = all.filter(r => !r.internal)
    .map(r => ({ ...r, compliance: num(r.compliance), non_compliances: num(r.non_compliances), action_points: num(r.action_points), minutes: num(r.minutes) })).sort((a, b) => a.received_at.localeCompare(b.received_at))
  const timed = rows.filter(r => r.filing)
  const byDay = groupBy(rows, r => istDay(r.received_at))
  const firstDay = rows.length ? istDay(rows[0].received_at) : null
  const lastDay = rows.length ? istDay(rows[rows.length - 1].received_at) : null
  // The table runs over the trial period when it is known, otherwise over the days with submissions.
  const from = [window?.start, firstDay].filter(Boolean).sort()[0] ?? null
  const to = [window?.end, lastDay].filter(Boolean).sort().reverse()[0] ?? null
  const days: DayRow[] = from && to ? daysBetween(from, to).map(day => {
    const list = byDay.get(day) ?? []
    return { day, submissions: list.length, stores: new Set(list.map(r => r.store_name).filter(Boolean)).size, avgCompliance: avg(list.map(r => r.compliance)) }
  }) : []

  const active = [...byDay.keys()].sort()
  let trend: TrialSummary['trend'] = null
  if (active.length >= 2) {
    const half = Math.ceil(active.length / 2)
    const first = new Set(active.slice(0, half))
    trend = {
      firstHalf: avg(rows.filter(r => first.has(istDay(r.received_at))).map(r => r.compliance)),
      secondHalf: avg(rows.filter(r => !first.has(istDay(r.received_at))).map(r => r.compliance)),
      days: [active[0], active[active.length - 1]],
    }
  }

  const storeRows: StoreRow[] = [...groupBy(rows.filter(r => r.store_name), r => r.store_name!).entries()].map(([store, list]) => ({
    store, submissions: list.length, avgCompliance: avg(list.map(r => r.compliance)),
    nonCompliances: list.reduce((n, r) => n + (r.non_compliances ?? 0), 0), lastAt: list[list.length - 1].received_at,
  })).sort((a, b) => b.submissions - a.submissions || (b.avgCompliance ?? -1) - (a.avgCompliance ?? -1) || a.store.localeCompare(b.store))

  const formRows: FormRow[] = [...groupBy(rows, r => (r.form_id || r.process_title || 'Checklist').trim()).values()].map(list => {
    const t = list.filter(r => r.filing)
    return {
      form: list[list.length - 1].process_title || list[list.length - 1].form_id || 'Checklist', formId: list[0].form_id,
      submissions: list.length, avgCompliance: avg(list.map(r => r.compliance)),
      onTimePct: pct(t.filter(r => r.filing === 'ON_TIME').length, t.length), avgMinutes: avg(list.map(r => r.minutes)),
    }
  }).sort((a, b) => b.submissions - a.submissions || a.form.localeCompare(b.form))

  return {
    submissions: rows.length,
    stores: new Set(rows.map(r => r.store_name).filter(Boolean)).size,
    users: new Set(rows.map(r => (r.user_email || r.user_name || '').toLowerCase()).filter(Boolean)).size,
    forms: formRows.length,
    activeDays: active.length,
    avgCompliance: avg(rows.map(r => r.compliance)),
    onTimePct: pct(timed.filter(r => r.filing === 'ON_TIME').length, timed.length),
    nonCompliances: rows.reduce((n, r) => n + (r.non_compliances ?? 0), 0),
    actionPoints: rows.reduce((n, r) => n + (r.action_points ?? 0), 0),
    avgMinutes: avg(rows.map(r => r.minutes)),
    trend, days, storeRows, formRows,
    firstAt: rows[0]?.received_at ?? null,
    lastAt: rows[rows.length - 1]?.received_at ?? null,
  }
}

/** Plain-words findings for the summary's "What We Saw" list. Only facts the numbers support. */
export function summaryFindings(s: TrialSummary): string[] {
  if (!s.submissions) return []
  const out: string[] = []
  out.push(`${s.submissions} ${s.submissions === 1 ? 'checklist was' : 'checklists were'} submitted across ${s.stores || 'your'} ${s.stores === 1 ? 'store' : 'stores'} by ${s.users} ${s.users === 1 ? 'person' : 'people'} over ${s.activeDays} ${s.activeDays === 1 ? 'day' : 'days'}.`)
  if (s.avgCompliance !== null) out.push(`Average compliance was ${s.avgCompliance}%.`)
  if (s.trend && s.trend.firstHalf !== null && s.trend.secondHalf !== null && Math.abs(s.trend.secondHalf - s.trend.firstHalf) >= 1) {
    const up = s.trend.secondHalf > s.trend.firstHalf
    out.push(`Compliance ${up ? 'rose' : 'fell'} from ${s.trend.firstHalf}% in the first half of the trial to ${s.trend.secondHalf}% in the second.`)
  }
  if (s.nonCompliances) out.push(`The checks flagged ${s.nonCompliances} ${s.nonCompliances === 1 ? 'non-compliance' : 'non-compliances'}${s.actionPoints ? `, and ${s.actionPoints} ${s.actionPoints === 1 ? 'action point was' : 'action points were'} raised to fix them` : ''}.`)
  if (s.onTimePct !== null) out.push(`${s.onTimePct}% of checklists were submitted on time.`)
  const ranked = s.storeRows.filter(r => r.avgCompliance !== null)
  if (ranked.length >= 2) {
    const best = [...ranked].sort((a, b) => b.avgCompliance! - a.avgCompliance!)[0]
    const worst = [...ranked].sort((a, b) => a.avgCompliance! - b.avgCompliance!)[0]
    if (best.avgCompliance! - worst.avgCompliance! >= 5) out.push(`${best.store} scored highest (${best.avgCompliance}%); ${worst.store} has the most room to improve (${worst.avgCompliance}%).`)
  }
  return out
}
