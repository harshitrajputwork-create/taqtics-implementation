'use client'

import { countryList } from '@/lib/countries'
import {
  QUIET_DAYS, STAGE_COLOR, STAGE_LABEL, attentionRank, closureDue, trialSetupGaps, formatUsd, isPlanning, isQuietFinished, isRunning, noUsageYet, quietDays, sentimentOf,
  ENDED, TRIAL_MILESTONES, endedSummary, milestoneMap, trialDays, trialDaysLeft, trialLength, trialStage, type TrialStage,
} from '@/lib/trials'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { differenceInCalendarDays, format, formatDistanceToNowStrict, parseISO } from 'date-fns'
import { ArrowDown, ArrowUp, ChevronDown, Plus, ExternalLink, X, Search, Settings2 } from 'lucide-react'
import { TrialIcon } from '@/components/icons'
import { subdomainOf } from '@/lib/utils'
import { TICKET_SIZE_COLOR, TRIAL_TICKET_BANDS } from '@/lib/ticket-size'
import MultiFilter from '@/components/MultiFilter'
import { anySelected, compareSortValues, filterOptions, matchesColumns, nextSort, type ColumnFilter, type ColumnSelection, type ColumnSort, type SortValue } from '@/lib/column-filters'
import ColumnPicker from '@/components/ColumnPicker'
import AccountFlag, { FlagComment } from '@/components/AccountFlag'
import NotePreview from '@/components/NotePreview'
import { newestNote, type NoteSummary } from '@/lib/latest-note'
import AnchoredPopover from '@/components/AnchoredPopover'
import { latestHubspotNotesAction } from '../hubspot-actions'
import MilestoneBoxes, { MilestoneHeadings } from './MilestoneBoxes'
import AddTrialPanel from './AddTrialPanel'
import type { TrialAccount, ConfigOption, Profile, SubmissionStats } from '@/lib/types'

interface Props {
  initialTrials: TrialAccount[]
  /** The newest team note on each trial, by trial id. */
  latestNotes?: Record<string, NoteSummary>
  /** When each trial last changed, by trial id; null when unknown (then no trial is hidden as quiet). */
  lastChanged?: Record<string, string> | null
  configOptions: ConfigOption[]
  members: Profile[]
  isVisitor: boolean
  currentUserId?: string | null
}

type CardKey = 'all' | 'running' | 'planning' | 'ending_soon' | 'overdue' | 'blocked' | 'no_usage' | 'quiet' | 'closure_due' | 'completed' | 'converted' | 'closed'

const CARDS: { key: CardKey; label: string; dot: string; test: (t: TrialAccount) => boolean }[] = [
  { key: 'all', label: 'All trials', dot: 'bg-gray-400', test: () => true },
  { key: 'running', label: 'Running now', dot: 'bg-purple-500', test: t => isRunning(t) },
  { key: 'planning', label: 'Planning', dot: 'bg-sky-500', test: t => isPlanning(t) },
  { key: 'ending_soon', label: 'Ending soon', dot: 'bg-amber-500', test: t => trialStage(t) === 'ending_soon' },
  { key: 'overdue', label: 'Overdue', dot: 'bg-red-500', test: t => trialStage(t) === 'overdue' },
  { key: 'blocked', label: 'Blocked', dot: 'bg-red-600', test: t => !!t.flagged },
  { key: 'no_usage', label: 'No usage yet', dot: 'bg-amber-500', test: t => noUsageYet(t) },
  { key: 'quiet', label: 'Quiet', dot: 'bg-slate-500', test: t => quietDays(t, t.submissions?.last_at) !== null },
  { key: 'closure_due', label: 'Closure due', dot: 'bg-amber-500', test: t => closureDue(t) },
  { key: 'completed', label: 'Completed', dot: 'bg-blue-500', test: t => t.status === 'Completed' },
  { key: 'converted', label: 'Won / converted', dot: 'bg-green-600', test: t => t.status === 'Converted' || t.status === 'Closed - Won' },
  { key: 'closed', label: 'Lost / stalled', dot: 'bg-gray-400', test: t => t.status === 'Lost' || t.status === 'Closed - Lost' || t.status === 'Stalled' },
]

/** Running trials with no client submission for more than 4 days. */
function QuietTag({ trial }: { trial: TrialAccount }) {
  const days = quietDays(trial, trial.submissions?.last_at)
  if (days === null) return null
  return <span suppressHydrationWarning title={`No client submission for ${days} days`} className="block mt-1 text-[11px] font-semibold text-slate-600">Quiet · {days}d</span>
}

/** What an active trial still needs set up, in one small line; hover for what to do. */
function SetupTag({ trial }: { trial: TrialAccount }) {
  if (trial.form_id_count == null) return null
  const gaps = trialSetupGaps(trial, trial.form_id_count)
  if (!gaps.length) return null
  return <span title={gaps.map(g => `${g.label}: ${g.hint}`).join('\n')} className="block mt-1 text-[11px] font-medium text-amber-700 whitespace-nowrap">Pending · {gaps.map(g => g.label).join(', ')}</span>
}

/** Live submissions: total, today's in green, and when the last one came in. */
function SubmissionCell({ stats }: { stats?: SubmissionStats | null }) {
  if (!stats?.total) return <span className="text-sm text-gray-400" title="No submissions received yet">—</span>
  const last = stats.last_at ? formatDistanceToNowStrict(parseISO(stats.last_at), { addSuffix: true }) : null
  return (
    <span suppressHydrationWarning title={`${stats.total} submissions · ${stats.week} in the last 7 days${last ? ` · last ${last}` : ''}`}>
      <span className="text-sm"><span className="font-semibold text-gray-900">{stats.total}</span>{stats.today > 0 && <span className="font-semibold text-green-700"> +{stats.today}</span>}</span>
      {last && <span className="block text-[11px] text-gray-500" suppressHydrationWarning>{last}</span>}
    </span>
  )
}

const ownerName = (t: TrialAccount) => t.owner?.full_name ?? t.owner?.email ?? null
const shortDate = (value: string) => format(parseISO(value), 'd MMM')

const PROGRESS: Record<TrialStage, string> = {
  not_scheduled: 'Not scheduled', planned: 'Not started', running: 'In progress', ending_soon: 'In progress', overdue: 'In progress',
  completed: 'Done', converted: 'Converted', stalled: 'On hold', lost: 'Ended', closed_won: 'Done', closed_lost: 'Done',
}

/** What each column can be filtered by; the toolbar's Status, Sales reps, Impl reps, Countries and Ticket sizes share these. */
const FILTERS: Record<string, ColumnFilter<TrialAccount>> = {
  account: { label: 'Account', values: t => [t.name] },
  country: { label: 'Country', values: t => countryList(t.country).length ? countryList(t.country) : ['Not set'] },
  stores: { label: 'Stores', values: t => [t.stores_in_trial != null || t.total_stores != null ? `${t.stores_in_trial ?? '—'} / ${t.total_stores ?? '—'}` : 'Not set'] },
  ticket: { label: 'Ticket size', values: t => [t.company_size ?? 'Not set'], order: ['Small', 'Medium', 'Large', 'Enterprise', 'Not set'] },
  period: { label: 'Trial period', values: t => [`${trialLength(t)} days`] },
  start: { label: 'Start', values: t => [t.trial_start_date ? format(parseISO(t.trial_start_date), 'MMM yyyy') : 'Not set'] },
  progress: { label: 'Progress', values: t => [PROGRESS[trialStage(t)]], order: ['Not scheduled', 'Not started', 'In progress', 'Done', 'Converted', 'On hold', 'Ended'] },
  daysLeft: {
    label: 'Days left',
    values: t => { const left = trialDaysLeft(t); return [ENDED.includes(t.status) ? 'Ended' : !['running', 'ending_soon', 'overdue'].includes(trialStage(t)) || left === null ? 'Not running' : left < 0 ? 'Over' : left <= 2 ? '0–2 days' : '3 days or more'] },
    order: ['Over', '0–2 days', '3 days or more', 'Ended', 'Not running'],
  },
  milestones: {
    label: 'Milestones',
    values: t => { const done = milestoneMap(t.milestones); const ticked = TRIAL_MILESTONES.filter(m => done[m.key]).map(m => m.label); return ticked.length ? ticked : ['None ticked'] },
    order: [...TRIAL_MILESTONES.map(m => m.label), 'None ticked'],
  },
  status: { label: 'Status', values: t => [STAGE_LABEL[trialStage(t)]], order: Object.values(STAGE_LABEL) },
  feedback: { label: 'Feedback', values: t => [sentimentOf(t.client_sentiment)?.label ?? 'Not set'] },
  sales: { label: 'Sales', values: t => [t.sales_spoc ?? 'Not set'] },
  impl: { label: 'Impl', values: t => [ownerName(t) ?? 'Unassigned'] },
  subdomain: { label: 'Subdomain', values: t => [subdomainOf(t.trial_url) ?? 'None'] },
  submissions: {
    label: 'Submissions',
    values: t => [!t.submissions?.total ? 'None yet' : t.submissions.today ? 'Today' : t.submissions.week ? 'This week' : 'Earlier'],
    order: ['Today', 'This week', 'Earlier', 'None yet'],
  },
}

const TICKET_ORDER = ['Small', 'Medium', 'Large', 'Enterprise']
const rank = (list: string[], value: string | null | undefined) => (value && list.includes(value) ? list.indexOf(value) : null)
const runningNow = (t: TrialAccount) => ['running', 'ending_soon', 'overdue'].includes(trialStage(t))

/** What each column sorts by when its header is clicked. */
const SORTS: Record<string, (t: TrialAccount) => SortValue> = {
  account: t => t.name,
  country: t => t.country,
  stores: t => t.stores_in_trial,
  ticket: t => rank(TICKET_ORDER, t.company_size),
  period: t => trialLength(t),
  start: t => t.trial_start_date,
  progress: t => { const days = trialDays(t); return runningNow(t) && days !== null ? days / trialLength(t) : null },
  daysLeft: t => (runningNow(t) ? trialDaysLeft(t) : null),
  milestones: t => { const done = milestoneMap(t.milestones); return TRIAL_MILESTONES.filter(m => done[m.key]).length },
  status: t => rank(Object.keys(STAGE_LABEL), trialStage(t)),
  feedback: t => sentimentOf(t.client_sentiment)?.label,
  sales: t => t.sales_spoc,
  impl: t => ownerName(t),
  subdomain: t => subdomainOf(t.trial_url),
  submissions: t => t.submissions?.total ?? null,
}

/** The note behind the name: the sales remark on a Completed or Closed - Won trial, the lost remark on a Lost or Closed - Lost one, otherwise the newest note here or in HubSpot. */
function noteFor(t: TrialAccount, latest: Record<string, NoteSummary>, hubspot: Record<string, NoteSummary>): { heading: string; note: NoteSummary | null } {
  if ((t.status === 'Completed' || t.status === 'Closed - Won') && t.sales_remark) return { heading: 'Sales remark', note: { text: t.sales_remark } }
  if ((t.status === 'Lost' || t.status === 'Closed - Lost') && t.lost_reason) return { heading: 'Lost remark', note: { text: t.lost_reason } }
  return { heading: 'Latest note', note: newestNote(latest[t.id], hubspot[t.id]) }
}

const SHOW_QUIET_KEY = 'trials:show-quiet'

/** The list's Settings menu: shows the finished trials that are hidden for being quiet. */
function ListSettings({ quietCount, showQuiet, onChange }: { quietCount: number; showQuiet: boolean; onChange: (show: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const hiding = !showQuiet && quietCount > 0
  return (
    <div className="relative">
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(o => !o)}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border transition-colors ${showQuiet ? 'bg-purple-50 border-purple-300 text-purple-700 font-medium' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
        <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
        Settings{hiding && <span className="text-xs">· {quietCount} hidden</span>}
        <ChevronDown className="w-3 h-3 opacity-50" aria-hidden="true" />
      </button>
      {open && (
        <AnchoredPopover anchor={trigger} onClose={() => setOpen(false)} id={panelId} label="List settings" width={300} className="bg-white border border-gray-200 rounded-xl shadow-lg p-1">
          <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg hover:bg-gray-50 cursor-pointer">
            <input type="checkbox" checked={showQuiet} onChange={e => onChange(e.target.checked)} className="mt-0.5 rounded border-gray-300 text-purple-600 focus:ring-purple-500" />
            <span>
              <span className="block text-sm text-gray-800">Show quiet finished trials ({quietCount})</span>
              <span className="block text-xs text-gray-500 mt-0.5">Completed, Lost, Closed - Lost or Stalled with no change for over {QUIET_DAYS} days.</span>
            </span>
          </label>
        </AnchoredPopover>
      )}
    </div>
  )
}

function Progress({ t, stage }: { t: TrialAccount; stage: TrialStage }) {
  const days = trialDays(t)
  const length = trialLength(t)
  if (stage === 'not_scheduled') return <span className="text-sm text-gray-400">—</span>
  if (stage === 'planned') return <span className="text-sm text-gray-500 whitespace-nowrap">Starts {shortDate(t.trial_start_date as string)}</span>
  const ended = !['running', 'ending_soon', 'overdue'].includes(stage)
  const pct = days === null ? 0 : Math.min(100, Math.round(days / length * 100))
  const bar = stage === 'overdue' ? 'bg-red-600' : stage === 'ending_soon' ? 'bg-amber-500' : ['completed', 'converted', 'closed_won'].includes(stage) ? 'bg-green-700' : 'bg-purple-500'
  return (
    <div className="flex items-center gap-2 min-w-[140px]">
      <div className="h-1.5 w-14 rounded-full bg-gray-100 overflow-hidden shrink-0"><div className={`h-full rounded-full ${bar}`} style={{ width: `${ended ? 100 : Math.max(pct, 6)}%` }} /></div>
      <span className="text-xs text-gray-600 whitespace-nowrap">{ended ? PROGRESS[stage] : `Day ${days}/${length}`}</span>
    </div>
  )
}

export default function TrialDashboardClient({ initialTrials, latestNotes = {}, lastChanged = null, configOptions, members, isVisitor, currentUserId = null }: Props) {
  const router = useRouter()
  const [showQuiet, setShowQuiet] = useState(false)
  const [hubspotNotes, setHubspotNotes] = useState<Record<string, NoteSummary>>({})
  useEffect(() => {
    try { setShowQuiet(localStorage.getItem(SHOW_QUIET_KEY) === '1') } catch { /* private window: keep them hidden */ }
    // HubSpot is slower than the page, so its notes join the hover once they arrive.
    let live = true
    latestHubspotNotesAction('trial').then(notes => { if (live) setHubspotNotes(notes) }, () => {})
    return () => { live = false }
  }, [])
  function changeShowQuiet(show: boolean) {
    setShowQuiet(show)
    try { localStorage.setItem(SHOW_QUIET_KEY, show ? '1' : '0') } catch { /* not remembered */ }
  }
  // Completed, Lost, Closed - Lost and Stalled trials with no change for over QUIET_DAYS days leave the list unless Settings shows them.
  const quietIds = useMemo(() => new Set(lastChanged ? initialTrials.filter(t => isQuietFinished(t, lastChanged[t.id])).map(t => t.id) : []), [initialTrials, lastChanged])
  const trials = useMemo(() => showQuiet ? initialTrials : initialTrials.filter(t => !quietIds.has(t.id)), [initialTrials, quietIds, showQuiet])
  const addPanel = useRef<HTMLDivElement>(null)
  const [adding, setAdding] = useState(false)
  // Opens on every trial, most urgent first.
  const [card, setCard] = useState<CardKey>('all')
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<ColumnSelection>({})
  const [sort, setSort] = useState<ColumnSort>(null)
  const anyFilter = anySelected(picked)
  const pick = (key: string) => (values: string[]) => {
    setPicked(prev => ({ ...prev, [key]: values }))
    // Picking statuses searches every trial, not just the card shown.
    if (key === 'status' && values.length) setCard('all')
  }

  const counts = useMemo(() => Object.fromEntries(CARDS.map(c => [c.key, trials.filter(c.test).length])) as Record<CardKey, number>, [trials])
  const storesInTrial = trials.filter(t => isRunning(t)).reduce((sum, t) => sum + (t.stores_in_trial ?? 0), 0)

  const filtered = useMemo(() => {
    const test = CARDS.find(c => c.key === card)?.test ?? (() => true)
    const query = search.trim().toLowerCase()
    return trials.filter(t => {
      if (!test(t)) return false
      if (query && ![t.name, t.country, t.industry, t.sales_spoc, ownerName(t), subdomainOf(t.trial_url), ...(t.modules ?? [])].join(' ').toLowerCase().includes(query)) return false
      return matchesColumns(t, FILTERS, picked)
    }).sort((a, b) => (sort ? compareSortValues(SORTS[sort.key](a), SORTS[sort.key](b), sort.dir) : 0)
      || attentionRank(a) - attentionRank(b) || (trialDaysLeft(a) ?? 999) - (trialDaysLeft(b) ?? 999) || (a.trial_start_date ?? '9999').localeCompare(b.trial_start_date ?? '9999') || a.name.localeCompare(b.name))
  }, [trials, card, search, picked, sort])

  const showFeedback = card === 'completed'
  const filterOf = (key: string, label = FILTERS[key].label, compact = true) => <MultiFilter compact={compact} label={label} options={filterOptions(trials, FILTERS[key])} selected={picked[key] ?? []} onChange={pick(key)} accentColor="purple" />
  // A header's label with its filter icon beside it.
  const head = (key: string, content: React.ReactNode, right = false) => {
    const dir = sort?.key === key ? sort.dir : null
    return (
      <div className={`flex items-end gap-1 ${right ? 'justify-end' : ''}`}>
        <button type="button" onClick={() => setSort(s => nextSort(s, key))} aria-label={`Sort by ${FILTERS[key].label}${dir ? (dir === 1 ? ', sorted ascending' : ', sorted descending') : ''}`}
          className={`!min-h-0 inline-flex items-end gap-0.5 text-left hover:text-gray-900 ${dir ? 'text-gray-900' : ''}`}>
          <span>{content}</span>{dir === 1 ? <ArrowUp className="w-3 h-3 shrink-0" aria-hidden="true" /> : dir === -1 ? <ArrowDown className="w-3 h-3 shrink-0" aria-hidden="true" /> : null}
        </button>
        {filterOf(key)}
      </div>
    )
  }
  const th = 'text-left text-[10px] font-semibold text-gray-500 uppercase tracking-wider px-3 py-3 align-bottom'

  function openAdd() {
    setAdding(true)
    requestAnimationFrame(() => addPanel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  return (
    <div className="w-full" data-tour="trial-dashboard">
      <div className="flex flex-wrap items-end gap-3 mb-5">
        <div className="flex items-center gap-3 mr-auto">
          <div className="w-10 h-10 bg-purple-50 rounded-xl flex items-center justify-center"><TrialIcon aria-hidden="true" className="w-5 h-5 text-purple-500" /></div>
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">Free trials</h1>
          </div>
        </div>
        <label className="relative">
          <span className="sr-only">Search trials</span>
          <Search aria-hidden="true" className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search trials…" className="pl-8 pr-3 py-2 text-sm border border-gray-200 bg-white rounded-lg w-64" />
        </label>
        {!isVisitor && <button type="button" onClick={openAdd} className="inline-flex items-center gap-1.5 px-4 py-2 bg-purple-600 text-white text-sm font-semibold rounded-lg hover:bg-purple-700"><Plus className="w-4 h-4" aria-hidden="true" />Add trial</button>}
      </div>

      {/* Summary cards; each one filters the list. */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 mb-4">
        {CARDS.map(c => (
          <button key={c.key} type="button" onClick={() => setCard(c.key)} aria-pressed={card === c.key}
            className={`trial-card text-left rounded-lg border px-3 py-2 transition-colors ${card === c.key ? 'border-purple-500 bg-purple-50/60 ring-1 ring-purple-400' : 'border-gray-200 bg-white hover:border-gray-300'}`}>
            <span className={`block text-xl font-semibold ${['overdue', 'blocked'].includes(c.key) && counts[c.key] ? 'text-red-600' : ['ending_soon', 'no_usage', 'closure_due'].includes(c.key) && counts[c.key] ? 'text-amber-700' : 'text-gray-900'}`}>{counts[c.key]}</span>
            <span className="flex items-center gap-1.5 text-[11px] text-gray-600 whitespace-nowrap"><span className={`w-1.5 h-1.5 shrink-0 rounded-full ${c.dot}`} aria-hidden="true" />{c.label}</span>
          </button>
        ))}
        <div className="rounded-lg border border-gray-200 bg-white px-3 py-2" title="Stores in trial across running trials">
          <span className="block text-xl font-semibold text-gray-900">{storesInTrial}</span>
          <span className="text-[11px] text-gray-600 whitespace-nowrap">Stores in trial</span>
        </div>
      </div>

      <div className="flex items-center gap-2 mb-3 flex-wrap">
        {filterOf('status', 'Status', false)}
        {filterOf('sales', 'Sales reps', false)}
        {filterOf('impl', 'Impl reps', false)}
        {filterOf('country', 'Countries', false)}
        {filterOf('ticket', 'Ticket sizes', false)}
        {/* Table columns in order; null ones (flag, account) are always shown. Feedback shows only on Completed. */}
        <ColumnPicker tableClass="trial-table" storageKey="columns:trials" accentColor="purple"
          columns={[null, null, 'Country', 'Submissions', 'Stores', 'Ticket size', 'Trial period', 'Start', 'Progress', 'Days left', 'Milestones', 'Status', ...(showFeedback ? ['Feedback'] : []), 'Sales', 'Impl', 'Subdomain']} />
        <ListSettings quietCount={quietIds.size} showQuiet={showQuiet} onChange={changeShowQuiet} />
        {anyFilter && <button onClick={() => setPicked({})} className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 px-2 py-1.5"><X className="w-3 h-3" />Clear filters</button>}
        <span className="text-xs text-gray-500">{filtered.length} of {trials.length} trials · sorted by {sort ? `${FILTERS[sort.key].label.toLowerCase()}${sort.dir === 1 ? '' : ', descending'}` : 'what needs attention'}</span>
        <span className="ml-auto flex items-center gap-3 text-[11px] text-gray-500">
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-green-700" aria-hidden="true" />Done</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded border border-gray-300 bg-white" aria-hidden="true" />Pending</span>
        </span>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-gray-400 text-sm"><TrialIcon aria-hidden="true" className="w-8 h-8 mx-auto mb-3 text-purple-400" />{search || anyFilter || card !== 'all' ? 'No trials match these filters.' : 'No trial accounts yet. Use Add trial to start tracking one.'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="trial-table w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className={`${th} w-8`}><span className="sr-only">Flag</span></th>
                  <th className={th}>{head('account', 'Account')}</th>
                  <th className={th}>{head('country', 'Country')}</th>
                  <th className={`${th} text-right`}>{head('submissions', <>Submis&shy;sions<span className="block font-normal normal-case tracking-normal">total / today</span></>, true)}</th>
                  <th className={`${th} text-right`}>{head('stores', <>Stores<span className="block font-normal normal-case tracking-normal">trial / total</span></>, true)}</th>
                  <th className={th}>{head('ticket', <>Ticket<span className="block">size</span></>)}</th>
                  <th className={th}>{head('period', <>Trial<span className="block">period</span></>)}</th>
                  <th className={th}>{head('start', 'Start')}</th>
                  <th className={th}>{head('progress', 'Progress')}</th>
                  <th className={th}>{head('daysLeft', <>Days<span className="block">left</span></>)}</th>
                  <th className={th}>{head('milestones', <MilestoneHeadings />)}</th>
                  <th className={th}>{head('status', 'Status')}</th>
                  {showFeedback && <th className={th}>{head('feedback', 'Feedback')}</th>}
                  <th className={th}>{head('sales', 'Sales')}</th>
                  <th className={th}>{head('impl', 'Impl')}</th>
                  <th className={th}>{head('subdomain', 'Subdomain')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map(t => {
                  const stage = trialStage(t)
                  const left = trialDaysLeft(t)
                  const sub = subdomainOf(t.trial_url)
                  const note = noteFor(t, latestNotes, hubspotNotes)
                  const sentiment = sentimentOf(t.client_sentiment)
                  const fleet = t.stores_in_trial != null && t.total_stores ? Math.round(t.stores_in_trial / t.total_stores * 100) : null
                  const running = ['running', 'ending_soon', 'overdue'].includes(stage)
                  return (
                    <tr key={t.id}
                      onClick={e => { if (!(e.target as HTMLElement).closest('a,button,[role=dialog],[role=tooltip]')) router.push(`/trial/${t.id}`) }}
                      className={`transition-colors cursor-pointer group ${t.flagged ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-purple-50/40'}`}>
                      <td className="pl-3 py-3"><AccountFlag kind="trial" id={t.id} name={t.name} state={t} canEdit={!isVisitor} /></td>
                      <td className="px-3 py-3 min-w-[180px]">
                        <NotePreview href={`/trial/${t.id}`} heading={note.heading} note={note.note} mentionClassName="text-purple-700" label={`Open ${t.name}`} className="font-semibold text-gray-900 hover:text-purple-700">{t.name}</NotePreview>
                        <p className="text-xs text-gray-500">{t.industry || '—'}</p>
                        <FlagComment state={t} className="mt-0.5" />
                      </td>
                      <td className="px-3 py-3 text-sm text-gray-700 min-w-[8.5rem]">{t.country ?? '—'}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap"><SubmissionCell stats={t.submissions} /></td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        {t.stores_in_trial != null || t.total_stores != null ? <>
                          <span className="text-sm"><span className="font-semibold text-gray-900">{t.stores_in_trial ?? '—'}</span><span className="text-gray-500"> / {t.total_stores ?? '—'}</span></span>
                          {fleet !== null && <span className="block text-[11px] text-gray-500">{fleet}% of fleet</span>}
                        </> : <span className="text-sm text-gray-400">—</span>}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {/* The monthly value shows on hover: the trial's MRR if set, otherwise the size's band. */}
                        {t.company_size
                          ? <span title={formatUsd(t.mrr_usd) ? `MRR ${formatUsd(t.mrr_usd)}` : TRIAL_TICKET_BANDS[t.company_size]} className={`cursor-help text-[11px] font-semibold px-2 py-0.5 rounded-full border ${TICKET_SIZE_COLOR[t.company_size] ?? 'bg-gray-100 text-gray-600'}`}>{t.company_size}</span>
                          : <span className="text-sm text-gray-400" title={formatUsd(t.mrr_usd) ? `MRR ${formatUsd(t.mrr_usd)}` : undefined}>—</span>}
                      </td>
                      <td className="px-3 py-3 text-sm text-gray-700 whitespace-nowrap">{trialLength(t)} days</td>
                      <td className="px-3 py-3 text-sm text-gray-700 whitespace-nowrap">
                        {t.trial_start_date ? shortDate(t.trial_start_date) : <span className="text-gray-400">Not set</span>}
                        {stage === 'planned' && t.trial_start_date && <span className="block text-[11px] text-gray-500">in {differenceInCalendarDays(parseISO(t.trial_start_date), new Date())}d</span>}
                      </td>
                      <td className="px-3 py-3"><Progress t={t} stage={stage} /></td>
                      <td className="px-3 py-3 text-sm whitespace-nowrap">
                        {running && left !== null ? (left < 0 ? <span className="font-semibold text-red-600">{-left} {left === -1 ? 'day' : 'days'} over</span> : <span className={stage === 'ending_soon' ? 'font-semibold text-amber-700' : 'font-semibold text-gray-900'}>{left} {left === 1 ? 'day' : 'days'}</span>) : ENDED.includes(t.status) ? <span className="text-gray-700">{endedSummary(t).text}{endedSummary(t).detail && <span className="block text-[11px] text-gray-500">{endedSummary(t).detail}</span>}</span> : <span className="text-gray-400">—</span>}
                      </td>
                      <td className="px-3 py-3"><MilestoneBoxes trialId={t.id} trialName={t.name} milestones={t.milestones} canEdit={!isVisitor} /></td>
                      <td className="px-3 py-3"><span className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${STAGE_COLOR[stage]}`}>{STAGE_LABEL[stage]}</span><QuietTag trial={t} /><SetupTag trial={t} /></td>
                      {showFeedback && <td className="px-3 py-3">{sentiment ? <span className="inline-flex items-center gap-1.5 text-sm text-gray-700 whitespace-nowrap" title={`Client was ${sentiment.label.toLowerCase()} with the trial`}><span className="text-lg leading-none" aria-hidden="true">{sentiment.face}</span>{sentiment.label}</span> : <span className="text-sm text-gray-400">—</span>}</td>}
                      <td className="px-3 py-3 text-sm text-gray-700 whitespace-nowrap">{t.sales_spoc ?? '—'}</td>
                      <td className="px-3 py-3 text-sm text-gray-700 whitespace-nowrap">{t.owner?.full_name?.split(' ')[0] ?? ownerName(t) ?? '—'}</td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {t.trial_url && sub
                          ? <NotePreview href={t.trial_url} external heading={note.heading} note={note.note} mentionClassName="text-purple-700" label={`Open ${sub} in a new tab`} className="inline-flex items-center gap-1 text-xs font-medium text-purple-600 hover:text-purple-700">{sub}<ExternalLink className="w-3 h-3" aria-hidden="true" /></NotePreview>
                          : <span className="text-sm text-gray-400">—</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!isVisitor && <AddTrialPanel ref={addPanel} open={adding} onOpenChange={setAdding} configOptions={configOptions} members={members} currentUserId={currentUserId} />}
    </div>
  )
}
