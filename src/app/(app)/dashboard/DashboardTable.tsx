'use client'

import Select from '@/components/ui/Select'
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import type { Client, ClientStatus, StoreCount } from '@/lib/types'
import StatusBadge from '@/components/StatusBadge'
import { formatDate, daysSince, getInitials, formatOverdue } from '@/lib/utils'
import { Search, SearchX, X, ExternalLink, PanelsTopLeft, Table2, ArrowRight, Clock } from 'lucide-react'
import { RiskIcon, HandoverIcon, ClientIcon } from '@/components/icons'
import { TicketSizeBadge } from '../clients/[id]/ClientMetaEditor'
import MultiFilter, { unique } from '@/components/MultiFilter'
import { countryList } from '@/lib/countries'
import QuickMarkDone from './QuickMarkDone'
import AccountFlag, { FlagComment } from '@/components/AccountFlag'
import NotePreview, { type NoteSummary } from '@/components/NotePreview'
import { Flag } from 'lucide-react'

interface EnrichedClient extends Client { _effectiveStatus: ClientStatus; _isAuto: boolean; _overdueDays: number }
interface Props { clients: EnrichedClient[]; handedOverClients?: EnrichedClient[]; isAdmin: boolean; isVisitor: boolean; userId: string | null; storeCounts?: Record<string, StoreCount>; latestNotes?: Record<string, NoteSummary> }
const STATUS_LABELS: Record<string, string> = { on_track: 'On track', at_risk: 'At risk', blocked_on_client: 'Blocked', handed_over: 'Handed over' }
function progress(c: Client) {
  const total = c.plan_steps?.length ?? 0
  const done = c.plan_steps?.filter(s => s.status === 'done').length ?? 0
  return { total, done, percent: total ? Math.round(done / total * 100) : 0 }
}
function nextStep(c: Client) { return [...(c.plan_steps ?? [])].sort((a, b) => a.step_order - b.step_order).find(s => s.status !== 'done') }
function ownerName(c: Client) { return c.owner?.full_name || c.owner?.email || 'Unassigned' }
function Progress({ client }: { client: Client }) {
  const p = progress(client)
  return <div className="portfolio-progress"><div className="flex justify-between gap-3 mb-2 text-xs"><span>{p.done} / {p.total} tasks</span><span className="font-medium text-slate-700">{p.percent}%</span></div><div role="progressbar" aria-label={`${client.name} completion`} aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100} className="h-1.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-blue-600 rounded-full" style={{ width: `${p.percent}%` }} /></div></div>
}
/** Functional stores from the latest 1st/15th snapshot, with its date. */
function StoreCountCell({ count }: { count?: StoreCount }) {
  if (!count) return <span className="text-sm text-slate-400" title="No store count recorded yet">—</span>
  return <div title={`${count.functional} functional, ${count.non_functional} non-functional as of ${formatDate(count.snapshot_date)}`}><p className="text-sm font-semibold text-slate-900">{count.functional}</p><p className="text-xs text-slate-500 whitespace-nowrap mt-0.5">{format(parseISO(count.snapshot_date), 'd MMM')}</p></div>
}
export default function DashboardTable({ clients, handedOverClients = [], isAdmin, isVisitor, userId, storeCounts = {}, latestNotes = {} }: Props) {
  const router = useRouter()
  const [tab, setTab] = useState<'active' | 'handed_over'>('active')
  const [view, setView] = useState<'table' | 'cards'>('table')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const [attention, setAttention] = useState(false)
  const [flaggedOnly, setFlaggedOnly] = useState(false)
  const [statusF, setStatusF] = useState<string[]>([])
  const [countryF, setCountryF] = useState<string[]>([])
  const [sizeF, setSizeF] = useState<string[]>([])
  const [spocF, setSpocF] = useState<string[]>([])
  const [ownerF, setOwnerF] = useState<string[]>([])
  const [kamF, setKamF] = useState<string[]>([])
  const canQuick = (c: Client) => !isVisitor && (isAdmin || c.owner_id === userId)
  const source = tab === 'active' ? clients : handedOverClients
  const kamCounts = handedOverClients.reduce<Record<string, number>>((counts, c) => { const name = c.handed_over_to_kam || 'Unassigned'; counts[name] = (counts[name] ?? 0) + 1; return counts }, {})
  const attentionCount = clients.filter(c => c._effectiveStatus !== 'on_track').length
  const flaggedCount = source.filter(c => c.flagged).length
  const clear = () => { setQuery(''); setAttention(false); setFlaggedOnly(false); setStatusF([]); setCountryF([]); setSizeF([]); setSpocF([]); setOwnerF([]); setKamF([]) }
  const filtered = source.filter(c => {
    const text = [c.name, c.industry, c.country, c.sales_spoc, ownerName(c), c.handed_over_to_kam, ...(c.modules ?? [])].join(' ').toLowerCase()
    if (!text.includes(query.trim().toLowerCase())) return false
    if (ownerF.length && !ownerF.includes(ownerName(c))) return false
    if (flaggedOnly && !c.flagged) return false
    if (tab === 'handed_over') return !kamF.length || kamF.includes(c.handed_over_to_kam || 'Unassigned')
    return (!attention || c._effectiveStatus !== 'on_track') && (!statusF.length || statusF.includes(STATUS_LABELS[c._effectiveStatus] ?? c._effectiveStatus)) && (!countryF.length || countryList(c.country).some(country => countryF.includes(country))) && (!sizeF.length || sizeF.includes(c.ticket_size ?? '')) && (!spocF.length || spocF.includes(c.sales_spoc ?? ''))
  }).sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name)
    if (sort === 'progress') return progress(b).percent - progress(a).percent
    if (sort === 'kickoff') return (a.kickoff_date ?? '9999').localeCompare(b.kickoff_date ?? '9999')
    return (b.last_activity_at ?? b.created_at).localeCompare(a.last_activity_at ?? a.created_at)
  })
  const hasFilters = !!(query.trim() || ownerF.length || flaggedOnly || (tab === 'active' ? attention || statusF.length || countryF.length || sizeF.length || spocF.length : kamF.length))
  const cards = (mobile: boolean) => <div className={mobile ? 'portfolio-cards mobile-cards' : 'portfolio-cards desktop-cards'}>{filtered.map(c => {
    const next = nextStep(c)
    return <article key={c.id} className="portfolio-card">
      <div className="flex items-start justify-between gap-3"><Link href={`/clients/${c.id}`} className="flex items-center gap-3 min-w-0"><span className="company-avatar">{getInitials(c.name)}</span><div className="min-w-0"><h3 className="font-semibold text-slate-900 truncate">{c.name}</h3><p className="text-xs text-slate-500 mt-1">{c.industry || 'Industry not set'}</p><FlagComment state={c} className="mt-1" /></div></Link><AccountFlag kind="client" id={c.id} name={c.name} state={c} canEdit={!isVisitor} /><StatusBadge status={c._effectiveStatus} size="sm" overdueDays={c._overdueDays} /></div>
      <div className="flex gap-1.5 flex-wrap mt-4 min-h-6">{c.modules?.map(m => <span key={m} className="portfolio-tag">{m}</span>)}<TicketSizeBadge size={c.ticket_size} /></div>
      <div className="my-5"><Progress client={c} /></div>
      <div className="card-next"><span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">{c.is_handed_over ? 'Handover' : 'Next task'}</span><p className="text-sm text-slate-800 mt-1">{c.is_handed_over ? `${c.handed_over_to_kam || 'Account manager unassigned'} · ${formatDate(c.handover_date)}` : next?.step_name || (c.plan_steps?.length ? 'All tasks done' : 'No tasks')}</p></div>
      <div className="flex items-center justify-between gap-3 mt-4"><span className="flex items-center gap-2 text-xs text-slate-600"><span className="person-avatar">{getInitials(ownerName(c))}</span>{ownerName(c)}</span><Link href={`/clients/${c.id}`} aria-label={`Open ${c.name}`} className="card-open"><ArrowRight className="w-4 h-4" /></Link></div>
    </article>
  })}</div>
  return <section className="portfolio-panel">
    <div className="portfolio-heading"><div><h2 className="text-base font-semibold text-slate-900">Client portfolio</h2></div><span className="text-xs text-slate-500">{clients.length + handedOverClients.length} accounts</span></div>
    <div className="portfolio-tabs" aria-label="Client portfolio">
      <button aria-pressed={tab === 'active'} data-selected={tab === 'active'} onClick={() => setTab('active')}><ClientIcon className="w-4 h-4" />Active<span>{clients.length}</span></button>
      <button aria-pressed={tab === 'handed_over'} data-selected={tab === 'handed_over'} onClick={() => setTab('handed_over')}><HandoverIcon className="w-4 h-4" />Handed over<span>{handedOverClients.length}</span></button>
      {tab === 'active' && <button className="attention-tab" aria-pressed={attention} onClick={() => setAttention(!attention)}><RiskIcon className="w-4 h-4" />Needs attention<span>{attentionCount}</span></button>}
      <button className="attention-tab flag-tab" aria-pressed={flaggedOnly} onClick={() => setFlaggedOnly(!flaggedOnly)} title="Accounts flagged with a blocker for the scrum"><Flag className="w-4 h-4 text-red-600" fill={flaggedOnly ? 'currentColor' : 'none'} aria-hidden="true" />Flagged<span>{flaggedCount}</span></button>
    </div>
    <div className="portfolio-toolbar"><label className="portfolio-search"><Search className="w-4 h-4 text-slate-400" /><input aria-label="Search portfolio" placeholder="Search clients, owners or modules…" value={query} onChange={e => setQuery(e.target.value)} />{query && <button aria-label="Clear search" onClick={() => setQuery('')}><X className="w-3.5 h-3.5" /></button>}</label><div className="flex items-center gap-2"><Select aria-label="Sort clients" value={sort} onChange={e => setSort(e.target.value)}><option value="recent">Recent activity</option><option value="name">Name A–Z</option><option value="progress">Most complete</option><option value="kickoff">Earliest kickoff</option></Select><div className="portfolio-view"><button aria-label="Table view" aria-pressed={view === 'table'} onClick={() => setView('table')}><Table2 className="w-4 h-4" /></button><button aria-label="Card view" aria-pressed={view === 'cards'} onClick={() => setView('cards')}><PanelsTopLeft className="w-4 h-4" /></button></div></div></div>
    <div className="portfolio-filters">
      {tab === 'handed_over' && Object.entries(kamCounts).map(([name, count]) => <span className="portfolio-tag" key={name}>{name} · {count}</span>)}
      {tab === 'active' ? <><MultiFilter label="Status" options={unique(clients.map(c => STATUS_LABELS[c._effectiveStatus]))} selected={statusF} onChange={setStatusF} /><MultiFilter label="Country" options={unique(clients.flatMap(c => countryList(c.country)))} selected={countryF} onChange={setCountryF} /><MultiFilter label="Ticket size" options={unique(clients.map(c => c.ticket_size))} selected={sizeF} onChange={setSizeF} /><MultiFilter label="Sales SPOC" options={unique(clients.map(c => c.sales_spoc))} selected={spocF} onChange={setSpocF} /></> : <MultiFilter label="Account manager" options={unique(handedOverClients.map(c => c.handed_over_to_kam || 'Unassigned'))} selected={kamF} onChange={setKamF} />}
      <MultiFilter label="Owner" options={unique(source.map(ownerName))} selected={ownerF} onChange={setOwnerF} />
      {hasFilters && <button onClick={clear} className="text-xs text-blue-600 flex items-center gap-1"><X className="w-3 h-3" />Reset</button>}<span className="ml-auto text-xs text-slate-500">{filtered.length} of {source.length}</span>
    </div>
    {filtered.length === 0 ? <div className="portfolio-empty"><SearchX className="w-7 h-7 mx-auto text-slate-400 mb-3" /><h3 className="font-medium text-slate-800">{hasFilters ? 'No matching clients' : tab === 'handed_over' ? 'No handovers yet' : 'No active clients'}</h3><p className="text-sm text-slate-500 mt-1">{hasFilters ? 'Try a different search or reset the filters.' : tab === 'handed_over' ? 'Completed account handovers will appear here.' : 'Create a client to start onboarding.'}</p>{hasFilters && <button onClick={clear} className="mt-4 text-blue-600 text-sm font-medium">Reset filters</button>}</div> : <>
      {view === 'cards' ? cards(false) : <div className="portfolio-table desktop-table overflow-x-auto"><table className="w-full">{tab === 'active' ? <thead><tr><th>Client</th><th>Sales SPOC</th><th>Owner</th><th>Progress</th><th>Days in</th><th>Last activity</th><th>Functional stores</th><th>Status</th><th>Notes</th><th><span className="sr-only">Account link</span></th></tr></thead> : <thead><tr><th>Client</th><th>Functional stores</th><th>Sales SPOC</th><th>Owner</th><th>Account manager</th><th>Handed over on</th><th>Notes</th><th><span className="sr-only">Account link</span></th></tr></thead>}<tbody>{filtered.map(c => {
        const next = nextStep(c)
        const days = daysSince(c.last_activity_at ?? c.created_at)
        const daysIn = daysSince(c.kickoff_date)
        const link = c.account_url && <a href={c.account_url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${c.name} account`} className="card-open"><ExternalLink className="w-4 h-4" /></a>
        const client = <div className="flex items-center gap-3"><span className="company-avatar">{getInitials(c.name)}</span><div><div className="flex items-center gap-1"><Link className="font-semibold text-slate-900 hover:text-blue-600" href={`/clients/${c.id}`}>{c.name}</Link><AccountFlag kind="client" id={c.id} name={c.name} state={c} canEdit={!isVisitor} /></div><p className="text-xs text-slate-500 mt-1">{[c.industry, c.country].filter(Boolean).join(' · ')}</p><FlagComment state={c} className="mt-1" /><div className="flex items-center gap-1 mt-1"><TicketSizeBadge size={c.ticket_size} />{c.company_size && <span className="text-xs text-slate-500">{c.company_size}</span>}</div></div></div>
        // The whole row opens the client, as in the original tracker; links and buttons inside keep their own action.
        const open = (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('a,button,[role=dialog],[role=tooltip]')) router.push(`/clients/${c.id}`) }
        const notes = <NotePreview href={`/clients/${c.id}#notes`} heading="Latest note" note={latestNotes[c.id] ?? null} />
        if (tab === 'handed_over') return <tr key={c.id} onClick={open} className="cursor-pointer"><td>{client}</td><td><StoreCountCell count={storeCounts[c.id]} /></td><td className="text-sm text-slate-600">{c.sales_spoc || '—'}</td><td className="text-sm text-slate-600 whitespace-nowrap">{ownerName(c)}</td><td><span className="text-xs font-medium bg-violet-50 text-violet-700 border border-violet-200 px-2 py-0.5 rounded-full whitespace-nowrap">{c.handed_over_to_kam || 'Unassigned'}</span></td><td className="text-sm text-slate-600 whitespace-nowrap">{formatDate(c.handover_date)}</td><td>{notes}</td><td>{link}</td></tr>
        return <tr key={c.id} onClick={open} className="cursor-pointer"><td>{client}</td><td className="text-sm text-slate-600">{c.sales_spoc || '—'}</td><td><span className="flex items-center gap-2 text-xs text-slate-600"><span className="person-avatar">{getInitials(ownerName(c))}</span>{ownerName(c)}</span></td><td className="next-step-cell"><Progress client={c} /><div className="flex items-center gap-2 mt-2"><span className="text-xs text-slate-600 truncate max-w-[160px]" title={next?.step_name}>{next?.step_name || (c.plan_steps?.length ? 'All tasks done' : 'No tasks')}</span>{canQuick(c) && next && <QuickMarkDone key={next.id} clientId={c.id} stepId={next.id} stepName={next.step_name} />}</div></td><td className="text-sm whitespace-nowrap" title={c.kickoff_date ? `Kickoff ${formatDate(c.kickoff_date)}` : undefined}>{daysIn != null ? <span className={daysIn > 30 ? 'text-red-600 font-semibold' : 'text-slate-600'}>{daysIn}d</span> : <span className="text-xs text-slate-500">Not started</span>}</td><td><span className={`flex items-center gap-1 text-xs whitespace-nowrap ${days != null && days >= 3 ? 'text-amber-700 font-medium' : 'text-slate-500'}`}>{days != null && days >= 3 && <Clock className="w-3.5 h-3.5" aria-hidden="true" />}{days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days != null ? `${days}d ago` : 'No activity'}</span></td><td><StoreCountCell count={storeCounts[c.id]} /></td><td><div className="flex items-center gap-1.5"><StatusBadge status={c._effectiveStatus} size="sm" />{c._isAuto && <span className="text-xs text-slate-400">auto</span>}</div>{c._overdueDays > 0 && (c._effectiveStatus === 'at_risk' || c._effectiveStatus === 'blocked_on_client') && <p className="text-xs text-red-500 mt-1 whitespace-nowrap">{formatOverdue(c._overdueDays)}</p>}</td><td>{notes}</td><td>{link}</td></tr>
      })}</tbody></table></div>}
      {cards(true)}
    </>}
    <div className="portfolio-footer"><span>Progress is based on completed plan tasks.</span></div>
  </section>
}


