'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { ArrowDown, ArrowUp, ChevronRight, ExternalLink, Plus, Search, X } from 'lucide-react'
import MultiFilter from '@/components/MultiFilter'
import { anySelected, compareSortValues, filterOptions, matchesColumns, nextSort, type ColumnFilter, type ColumnSelection, type ColumnSort, type SortValue } from '@/lib/column-filters'
import ColumnPicker from '@/components/ColumnPicker'
import AccountFlag, { FlagComment } from '@/components/AccountFlag'
import NotePreview from '@/components/NotePreview'
import { newestNote, type NoteSummary } from '@/lib/latest-note'
import { latestHubspotNotesAction } from '../hubspot-actions'
import { TicketSizeBadge } from '../clients/[id]/ClientMetaEditor'
import { countryList } from '@/lib/countries'
import { subdomainOf } from '@/lib/utils'
import { formatUsd } from '@/lib/trials'
import {
  MARKERS, STAGE_COLOR, STAGE_LABEL, accountStage, accountStatus, paidMarker, type AccountStage, phaseAsPlan, attentionRank, daysLeft, formatShort, isActive, lateMarkers, markerMap, onboardingDay, periodOf, startOf,
} from '@/lib/implementations'
import MarkerBoxes, { MarkerHeadings, PhaseMarkerStack, accountTarget } from '../clients/MarkerBoxes'
import PhaseRows from '../clients/PhaseRows'
import AddAccountPanel from './AddAccountPanel'
import type { Client, ClientMarker, ConfigOption, Profile } from '@/lib/types'

export interface AccountRow extends Client { go_live: string | null; live_stores: number | null; phaseMarkers: Record<string, ClientMarker[]> }

type CardKey = 'active' | 'payment_due' | 'at_risk' | 'overdue' | 'blocked' | 'ending_soon' | 'handover_due' | 'phased' | 'handed_over' | 'all'

const CARDS: { key: CardKey; label: string; dot: string; test: (c: AccountRow) => boolean }[] = [
  { key: 'active', label: 'Active', dot: 'bg-blue-600', test: c => isActive(accountStage(c)) },
  { key: 'payment_due', label: 'Payment due', dot: 'bg-amber-500', test: c => { const s = accountStatus(c); return s.stage === 'payment_due' || s.duePhases.length > 0 } },
  { key: 'at_risk', label: 'At risk', dot: 'bg-red-500', test: c => ['in_progress', 'ending_soon'].includes(accountStage(c)) && lateMarkers(c).length > 0 },
  { key: 'overdue', label: 'Overdue', dot: 'bg-red-600', test: c => accountStage(c) === 'overdue' },
  { key: 'blocked', label: 'Blocked', dot: 'bg-red-600', test: c => !!c.flagged },
  { key: 'ending_soon', label: 'Ending soon', dot: 'bg-amber-500', test: c => accountStage(c) === 'ending_soon' },
  { key: 'handover_due', label: 'Handover due', dot: 'bg-amber-500', test: c => { const s = accountStage(c); return c.phases?.length ? s === 'handover_due' : s === 'overdue' || (isActive(s) && !!markerMap(c.markers).onboarded) } },
  { key: 'phased' as CardKey, label: 'Phased', dot: 'bg-blue-500', test: (c: AccountRow) => (c.phases?.length ?? 0) > 0 },
  { key: 'handed_over', label: 'Handed over', dot: 'bg-green-600', test: c => accountStage(c) === 'handed_over' },
  { key: 'all', label: 'All accounts', dot: 'bg-gray-400', test: () => true },
]

const ownerName = (c: Client) => c.owner?.full_name ?? c.owner?.email ?? null

const month = (date: string | null | undefined, none = 'Not set') => date ? format(parseISO(date), 'MMM yyyy') : none
const PROGRESS: Record<AccountStage, string> = {
  cancelled: 'Cancelled', on_hold: 'On hold', handed_over: 'Done', payment_due: 'Not started', not_scheduled: 'Not scheduled',
  scheduled: 'Scheduled', overdue: 'In progress', ending_soon: 'In progress', in_progress: 'In progress', onboarded: 'In progress', handover_due: 'In progress',
}
const RUNNING: AccountStage[] = ['in_progress', 'ending_soon', 'overdue']

/** What each column can be filtered by; the toolbar's Status, Sales reps, Impl reps and Countries share these. */
const FILTERS: Record<string, ColumnFilter<AccountRow>> = {
  account: { label: 'Account', values: c => [c.name] },
  country: { label: 'Country', values: c => countryList(c.country).length ? countryList(c.country) : ['Not set'] },
  stores: { label: 'Stores', values: c => [c.stores_subscribed != null ? String(c.stores_subscribed) : 'Not set'] },
  ticket: { label: 'Ticket size', values: c => [c.ticket_size ?? 'Not set'], order: ['Small', 'Medium', 'Large', 'Enterprise', 'Not set'] },
  paid: { label: 'Paid on', values: c => [month(paidMarker(c)?.done_on, 'Not yet')] },
  period: { label: 'Onboarding period', values: c => [`${periodOf(planOf(c))} days`] },
  start: { label: 'Start', values: c => [month(startOf(planOf(c)))] },
  progress: { label: 'Progress', values: c => [PROGRESS[accountStage(c)]], order: ['Not started', 'Not scheduled', 'Scheduled', 'In progress', 'Done', 'On hold', 'Cancelled'] },
  daysLeft: {
    label: 'Days left',
    values: c => { const left = daysLeft(planOf(c)); return [!RUNNING.includes(accountStage(c)) || left === null ? 'Not running' : left < 0 ? 'Over' : left <= 7 ? '0–7 days' : '8 days or more'] },
    order: ['Over', '0–7 days', '8 days or more', 'Not running'],
  },
  markers: {
    label: 'Markers',
    values: c => { const done = markerMap(c.markers); const ticked = MARKERS.filter(m => done[m.key]).map(m => m.label); return ticked.length ? ticked : ['None ticked'] },
    order: [...MARKERS.map(m => m.label), 'None ticked'],
  },
  goLive: { label: 'Go-live confirmed', values: c => [month(c.go_live)] },
  status: { label: 'Status', values: c => [STAGE_LABEL[accountStage(c)]], order: Object.values(STAGE_LABEL) },
  sales: { label: 'Sales', values: c => [c.sales_spoc ?? 'Not set'] },
  impl: { label: 'Impl', values: c => [ownerName(c) ?? 'Unassigned'] },
  subdomain: { label: 'Subdomain', values: c => [subdomainOf(c.account_url) ?? 'None'] },
}

/** The dates an account's progress is measured on: its own, or for a phased account its current phase's. */
const planOf = (c: AccountRow) => accountStatus(c).plan

const TICKET_ORDER = ['Small', 'Medium', 'Large', 'Enterprise']
const rank = (list: string[], value: string | null | undefined) => (value && list.includes(value) ? list.indexOf(value) : null)

/** What each column sorts by when its header is clicked. */
const SORTS: Record<string, (c: AccountRow) => SortValue> = {
  account: c => c.name,
  country: c => c.country,
  stores: c => c.stores_subscribed,
  ticket: c => rank(TICKET_ORDER, c.ticket_size),
  paid: c => paidMarker(c)?.done_on,
  period: c => periodOf(planOf(c)),
  start: c => startOf(planOf(c)),
  progress: c => { const plan = planOf(c); const day = onboardingDay(plan); return RUNNING.includes(accountStage(c)) && day !== null ? day / periodOf(plan) : null },
  daysLeft: c => (RUNNING.includes(accountStage(c)) ? daysLeft(planOf(c)) : null),
  markers: c => { const done = markerMap(c.markers); return MARKERS.filter(m => done[m.key]).length },
  goLive: c => c.go_live,
  status: c => rank(Object.keys(STAGE_LABEL), accountStage(c)),
  sales: c => c.sales_spoc,
  impl: c => ownerName(c),
  subdomain: c => subdomainOf(c.account_url),
}

// Table columns in order; null ones (flag, account) are always shown.
const COLUMNS = [null, null, 'Country', 'Stores', 'Ticket size', 'Paid on', 'Onboarding period', 'Start', 'Progress', 'Days left', 'Markers', 'Go-live confirmed', 'Status', 'Sales', 'Impl', 'Subdomain']

export default function ImplementationsTable({ clients, latestNotes, configOptions, members, currentUserId, isAdmin, isVisitor }: {
  clients: AccountRow[]
  latestNotes: Record<string, NoteSummary>
  configOptions: ConfigOption[]
  members: Profile[]
  currentUserId: string | null
  isAdmin: boolean
  isVisitor: boolean
}) {
  const router = useRouter()
  const addPanel = useRef<HTMLDivElement>(null)
  const [adding, setAdding] = useState(false)
  // The hover shows the newer of the team note and the HubSpot note; HubSpot's arrive after the page.
  const [hubspotNotes, setHubspotNotes] = useState<Record<string, NoteSummary>>({})
  useEffect(() => {
    let live = true
    latestHubspotNotesAction('client').then(notes => { if (live) setHubspotNotes(notes) }, () => {})
    return () => { live = false }
  }, [])
  const [card, setCard] = useState<CardKey>('active')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<ColumnSelection>({})
  const [sort, setSort] = useState<ColumnSort>(null)
  const anyFilter = anySelected(picked)
  const pick = (key: string) => (values: string[]) => {
    setPicked(prev => ({ ...prev, [key]: values }))
    // Picking statuses searches every account, not just the card shown.
    if (key === 'status' && values.length) setCard('all')
  }
  const canEdit = (c: Client) => !isVisitor && (isAdmin || c.owner_id === currentUserId)

  const counts = useMemo(() => Object.fromEntries(CARDS.map(c => [c.key, clients.filter(c.test).length])) as Record<CardKey, number>, [clients])
  const mrrOnboarding = clients.filter(c => isActive(accountStage(c))).reduce((sum, c) => sum + Number(c.mrr_usd ?? 0), 0)

  const filtered = useMemo(() => {
    const test = CARDS.find(c => c.key === card)?.test ?? (() => true)
    const query = search.trim().toLowerCase()
    return clients.filter(c => {
      if (!test(c)) return false
      if (query && ![c.name, c.industry, c.country, c.sales_spoc, ownerName(c), subdomainOf(c.account_url), ...(c.modules ?? [])].join(' ').toLowerCase().includes(query)) return false
      return matchesColumns(c, FILTERS, picked)
    }).sort((a, b) => (sort ? compareSortValues(SORTS[sort.key](a), SORTS[sort.key](b), sort.dir) : 0)
      || attentionRank(a) - attentionRank(b) || (daysLeft(a) ?? 999) - (daysLeft(b) ?? 999) || a.name.localeCompare(b.name))
  }, [clients, card, search, picked, sort])

  const filterOf = (key: string, label = FILTERS[key].label, compact = true) => <MultiFilter compact={compact} label={label} options={filterOptions(clients, FILTERS[key])} selected={picked[key] ?? []} onChange={pick(key)} />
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
  const th ='text-left text-[10px] font-semibold text-gray-500 uppercase tracking-wider px-2.5 py-2.5 align-bottom whitespace-nowrap'

  function openAdd() {
    setAdding(true)
    requestAnimationFrame(() => addPanel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div className="mr-auto">
          <h1 className="text-2xl font-semibold text-gray-900">Implementations</h1>
        </div>
        <label className="relative">
          <span className="sr-only">Search accounts</span>
          <Search aria-hidden="true" className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search accounts…" className="pl-8 pr-3 py-2 text-sm border border-gray-200 bg-white rounded-lg w-64" />
        </label>
        {!isVisitor && <button type="button" onClick={openAdd} className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700"><Plus className="w-4 h-4" aria-hidden="true" />Add account</button>}
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 mb-3">
        {CARDS.map(c => (
          <button key={c.key} type="button" onClick={() => setCard(c.key)} aria-pressed={card === c.key}
            className={`trial-card text-left rounded-lg border px-3 py-2 transition-colors ${card === c.key ? 'border-blue-500 bg-blue-50/60 ring-1 ring-blue-400' : 'border-gray-200 bg-white'}`}>
            <span className={`block text-xl font-semibold ${['overdue', 'blocked', 'at_risk'].includes(c.key) && counts[c.key] ? 'text-red-600' : ['payment_due', 'ending_soon', 'handover_due'].includes(c.key) && counts[c.key] ? 'text-amber-700' : 'text-gray-900'}`}>{counts[c.key]}</span>
            <span className="flex items-center gap-1.5 text-[11px] text-gray-600 whitespace-nowrap"><span className={`w-1.5 h-1.5 shrink-0 rounded-full ${c.dot}`} aria-hidden="true" />{c.label}</span>
          </button>
        ))}
        <div className="rounded-lg border border-gray-200 bg-white px-3 py-2" title="Monthly value of accounts still onboarding">
          <span className="block text-xl font-semibold text-gray-900">USD {mrrOnboarding.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>
          <span className="text-[11px] text-gray-600 whitespace-nowrap">MRR onboarding</span>
        </div>
      </div>

      <div className="flex items-center gap-2 mb-3 flex-wrap">
        {filterOf('status', 'Status', false)}
        {filterOf('sales', 'Sales reps', false)}
        {filterOf('impl', 'Impl reps', false)}
        {filterOf('country', 'Countries', false)}
        <ColumnPicker tableClass="impl-table" storageKey="columns:implementations" columns={COLUMNS} />
        {anyFilter && <button onClick={() => setPicked({})} className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 px-2 py-1.5"><X className="w-3 h-3" />Clear filters</button>}
        <span className="text-xs text-gray-500">{filtered.length} of {clients.length} accounts · sorted by {sort ? `${FILTERS[sort.key].label.toLowerCase()}${sort.dir === 1 ? '' : ', descending'}` : 'what needs attention'}</span>
        <span className="ml-auto flex items-center gap-3 text-[11px] text-gray-500">
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-green-700" aria-hidden="true" />Done</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded border border-gray-300 bg-white" aria-hidden="true" />Pending</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded border border-red-300 bg-red-50" aria-hidden="true" />Late</span>
        </span>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-gray-400 text-sm">{search || anyFilter || card !== 'all' ? 'No accounts match these filters.' : 'No accounts yet. Use Add account to start one.'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="impl-table w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className={`${th} w-8`}><span className="sr-only">Flag</span></th>
                  <th className={th}>{head('account', 'Account')}</th>
                  <th className={th}>{head('country', 'Country')}</th>
                  <th className={`${th} text-right`}>{head('stores', 'Stores', true)}</th>
                  <th className={th}>{head('ticket', <>Ticket<span className="block">size</span></>)}</th>
                  <th className={th}>{head('paid', <>Paid<span className="block">on</span></>)}</th>
                  <th className={th}>{head('period', <>Onboard.<span className="block">period</span></>)}</th>
                  <th className={th}>{head('start', 'Start')}</th>
                  <th className={th}>{head('progress', 'Progress')}</th>
                  <th className={th}>{head('daysLeft', <>Days<span className="block">left</span></>)}</th>
                  <th className={th}>{head('markers', <MarkerHeadings />)}</th>
                  <th className={th}>{head('goLive', <>Go-live<span className="block">confirmed</span></>)}</th>
                  <th className={th}>{head('status', 'Status')}</th>
                  <th className={th}>{head('sales', 'Sales')}</th>
                  <th className={th}>{head('impl', 'Impl')}</th>
                  <th className={th}>{head('subdomain', 'Subdomain')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map(c => {
                  const status = accountStatus(c)
                  const { stage, plan } = status
                  const day = onboardingDay(plan)
                  const left = daysLeft(plan)
                  const period = periodOf(plan)
                  const paid = paidMarker(c)
                  const laterDue = status.duePhases.filter(p => p.id !== status.phase?.id)
                  const sub = subdomainOf(c.account_url)
                  const note = newestNote(latestNotes[c.id], hubspotNotes[c.id])
                  const running = ['in_progress', 'ending_soon', 'overdue'].includes(stage)
                  const start = startOf(plan)
                  const phases = c.phases ?? []
                  const phasesDone = phases.filter(ph => markerMap(c.phaseMarkers[ph.id]).onboarded).length
                  return (
                    <Fragment key={c.id}>
                    <tr
                      onClick={e => { if (!(e.target as HTMLElement).closest('a,button,[role=dialog],[role=tooltip]')) router.push(`/clients/${c.id}`) }}
                      className={`cursor-pointer group text-sm ${c.flagged ? 'bg-red-50/50 hover:bg-red-50' : 'hover:bg-blue-50/30'}`}>
                      <td className="pl-2.5 py-2.5"><AccountFlag kind="client" id={c.id} name={c.name} state={c} canEdit={!isVisitor} /></td>
                      <td className="px-2.5 py-2.5 min-w-[170px]">
                        <NotePreview href={`/clients/${c.id}`} heading="Latest note" note={note} label={`Open ${c.name}`} className="font-semibold text-gray-900 hover:text-blue-700">{c.name}</NotePreview>
                        <p className="text-xs text-gray-500">{c.industry || '—'}</p>
                        {phases.length > 0 && <button type="button" onClick={() => setOpen(prev => ({ ...prev, [c.id]: !prev[c.id] }))} aria-expanded={!!open[c.id]} className="flex items-center gap-0.5 text-xs font-medium text-blue-700 hover:underline"><ChevronRight className={`w-3.5 h-3.5 transition-transform ${open[c.id] ? 'rotate-90' : ''}`} aria-hidden="true" />Phased · {phasesDone}/{phases.length} done</button>}
                        <FlagComment state={c} className="mt-0.5" />
                      </td>
                      <td className="px-2.5 py-2.5 text-gray-700">{c.country ?? '—'}</td>
                      <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                        <span className="font-semibold text-gray-900">{c.stores_subscribed ?? '—'}</span>
                        {c.live_stores != null && <span className="block text-[11px] text-gray-500">{c.live_stores} live</span>}
                      </td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        {c.ticket_size
                          ? <span title={formatUsd(c.mrr_usd) ? `MRR ${formatUsd(c.mrr_usd)}` : 'MRR not set'} className="cursor-help"><TicketSizeBadge size={c.ticket_size} /></span>
                          : <span className="text-gray-400" title={formatUsd(c.mrr_usd) ? `MRR ${formatUsd(c.mrr_usd)}` : undefined}>—</span>}
                      </td>
                      <td className={`px-2.5 py-2.5 whitespace-nowrap ${paid ? 'text-gray-700' : 'font-semibold text-amber-700'}`}>{paid ? formatShort(paid.done_on) : 'Not yet'}</td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap text-gray-700">{period} days</td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap text-gray-700">{start ? formatShort(start) : <span className="text-gray-400">Not set</span>}{!c.kickoff_date && c.tentative_start && <span className="block text-[11px] text-gray-500">tentative</span>}</td>
                      <td className="px-2.5 py-2.5">
                        {running && day !== null ? (
                          <span className="flex items-center gap-2 min-w-[130px]">
                            <span className="h-1.5 w-12 rounded-full bg-gray-100 overflow-hidden shrink-0"><span className={`block h-full rounded-full ${stage === 'overdue' ? 'bg-red-600' : stage === 'ending_soon' ? 'bg-amber-500' : 'bg-blue-600'}`} style={{ width: `${Math.min(100, Math.max(6, Math.round(day / period * 100)))}%` }} /></span>
                            <span className="text-xs text-gray-600 whitespace-nowrap">Day {day}/{period}</span>
                          </span>
                        ) : stage === 'handed_over' ? <span className="flex items-center gap-2"><span className="h-1.5 w-12 rounded-full bg-green-700" /><span className="text-xs text-gray-600">Done</span></span>
                          : stage === 'scheduled' && start ? <span className="text-xs text-gray-500 whitespace-nowrap">Starts {formatShort(start)}</span> : <span className="text-gray-400">—</span>}
                      </td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        {running && left !== null ? (left < 0 ? <span className="font-semibold text-red-600">{-left} days over</span> : <span className={`font-semibold ${stage === 'ending_soon' ? 'text-amber-700' : 'text-gray-900'}`}>{left} {left === 1 ? 'day' : 'days'}</span>) : <span className="text-gray-400">—</span>}
                      </td>
                      <td className="px-2.5 py-2.5">{phases.length ? <PhaseMarkerStack handedOver={c.is_handed_over || !!markerMap(c.markers).handed_over} rows={phases.map(ph => { const plan = phaseAsPlan(ph, c.phaseMarkers[ph.id] ?? []); return { name: ph.name, plan, markers: plan.markers } })} /> : <MarkerBoxes target={accountTarget(c)} canEdit={canEdit(c)} />}</td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap">{c.go_live ? format(new Date(`${c.go_live}T00:00:00`), 'd MMM') : <span className="text-gray-400">Set date</span>}</td>
                      <td className="px-2.5 py-2.5"><span className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${STAGE_COLOR[stage]}`}>{status.phase ? `${status.phase.name} · ` : ''}{STAGE_LABEL[stage]}</span>{laterDue.map(p => <span key={p.id} className="mt-0.5 flex w-fit text-[10px] font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap bg-amber-50 text-amber-800">{p.name} payment due</span>)}</td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap text-gray-700">{c.sales_spoc ?? '—'}</td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap text-gray-700">{c.owner?.full_name?.split(' ')[0] ?? ownerName(c) ?? '—'}</td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        {c.account_url && sub
                          ? <NotePreview href={c.account_url} external heading="Latest note" note={note} label={`Open ${sub} in a new tab`} className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700">{sub}<ExternalLink className="w-3 h-3" aria-hidden="true" /></NotePreview>
                          : <span className="text-gray-400">—</span>}
                      </td>
                    </tr>
                    {open[c.id] && <PhaseRows client={c} phases={phases} phaseMarkers={c.phaseMarkers} canEdit={canEdit(c)} />}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!isVisitor && <AddAccountPanel ref={addPanel} open={adding} onOpenChange={setAdding} configOptions={configOptions} members={members} currentUserId={currentUserId} />}
    </div>
  )
}
