'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { Calendar, ExternalLink, Mail, NotebookPen, Phone, SquareCheck } from 'lucide-react'
import { linkHubspotDealAction, loadHubspotLogsAction, searchHubspotDealsAction, unlinkHubspotDealAction, type DealCandidate, type HubspotItem, type HubspotTabState } from '@/app/(app)/hubspot-actions'
import HubspotCreateDeal from './HubspotCreateDeal'
import HubspotProgress from './HubspotProgress'

type Accent = 'blue' | 'purple'
type Kind = 'client' | 'trial'
const ACCENT: Record<Accent, { solid: string; text: string; ring: string }> = {
  blue: { solid: 'bg-blue-600 hover:bg-blue-700', text: 'text-blue-700', ring: 'focus:ring-blue-500' },
  purple: { solid: 'bg-purple-600 hover:bg-purple-700', text: 'text-purple-700', ring: 'focus:ring-purple-500' },
}
const TYPE: Record<HubspotItem['type'], { label: string; Icon: typeof Mail }> = {
  note: { label: 'Note', Icon: NotebookPen }, email: { label: 'Email', Icon: Mail }, call: { label: 'Call', Icon: Phone },
  meeting: { label: 'Meeting', Icon: Calendar }, task: { label: 'Task', Icon: SquareCheck },
}
const ghost = 'px-2.5 py-1 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-40'
const dealLine = (d: DealCandidate) => [d.pipelineLabel && d.stageLabel ? `${d.pipelineLabel} / ${d.stageLabel}` : d.stageLabel ?? d.pipelineLabel, d.ownerName, d.amount ? `$${d.amount}` : null].filter(Boolean).join(' · ')

const failedText = (kinds: string[]) => { const t = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]}` : kinds[0]; return t[0].toUpperCase() + t.slice(1) }

function ExternalLinkText({ href, children, className }: { href: string; children: React.ReactNode; className: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 text-xs font-medium hover:underline ${className}`}>{children}<ExternalLink className="w-3 h-3" aria-hidden="true" /></a>
}

function DealPicker({ initial, accent, busy, onLink, onCancel }: {
  initial: DealCandidate[]; accent: Accent; busy: boolean; onLink: (id: string) => void; onCancel?: () => void
}) {
  const [query, setQuery] = useState('')
  const [deals, setDeals] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  useEffect(() => {
    if (!query.trim()) { seq.current++; setDeals(initial); setError(null); return }
    const mine = ++seq.current
    const timer = setTimeout(async () => {
      const r = await searchHubspotDealsAction(query)
      if (mine !== seq.current) return
      if ('error' in r) setError(r.error); else { setError(null); setDeals(r) }
    }, 300)
    return () => clearTimeout(timer)
  }, [query, initial])
  return (
    <div className="space-y-2">
      <label className="block text-xs text-gray-600">Search HubSpot deals
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Deal name" className={`mt-1 block w-full text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 bg-white ${ACCENT[accent].ring}`} />
      </label>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      {deals.length === 0 && !error && <p className="text-xs text-gray-400">No deals found.</p>}
      <ul className="space-y-1.5">
        {deals.map(d => (
          <li key={d.id} className="flex items-center gap-3 rounded-lg border border-gray-100 px-3 py-2">
            <div className="min-w-0 flex-1"><p className="text-sm font-medium text-gray-900 truncate">{d.name}</p><p className="text-xs text-gray-500 truncate">{dealLine(d)}</p></div>
            <button type="button" disabled={busy} onClick={() => onLink(d.id)} className={ghost}>Link</button>
          </li>
        ))}
      </ul>
      {onCancel && <button type="button" onClick={onCancel} className={ghost}>Cancel</button>}
    </div>
  )
}

function ItemCard({ item, accent }: { item: HubspotItem; accent: Accent }) {
  const [open, setOpen] = useState(false)
  const { label, Icon } = TYPE[item.type]
  const text = open ? item.full : item.preview
  return (
    <li className="rounded-lg border border-gray-100 px-3 py-2">
      <div className="flex items-center gap-1.5 flex-wrap text-xs">
        <Icon className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
        <span className="font-semibold text-gray-900">{label}</span>
        {item.ownerName && <span className="text-gray-500">by {item.ownerName}</span>}
        <span className="ml-auto text-[11px] text-gray-400" suppressHydrationWarning>{format(parseISO(item.at), 'd MMM yyyy, h:mm a')}</span>
      </div>
      {item.title && <p className="text-sm font-medium text-gray-900 mt-0.5 break-words">{item.title}</p>}
      {text && <p className="text-sm text-gray-700 mt-0.5 whitespace-pre-wrap break-words">{text}</p>}
      <div className="flex items-center gap-3 mt-1">
        {item.full !== item.preview && <button type="button" onClick={() => setOpen(!open)} className={`text-xs font-medium hover:underline ${ACCENT[accent].text}`}>{open ? 'Show less' : 'Show more'}</button>}
        <ExternalLinkText href={item.url} className={ACCENT[accent].text}>Open in HubSpot</ExternalLinkText>
      </div>
    </li>
  )
}

/** The account's HubSpot deal and its activity, read live from HubSpot. */
export default function HubspotLogs({ kind, accountId, accountName, accent, hubspotLinked, onCount }: {
  kind: Kind; accountId: string; accountName: string; accent: Accent; hubspotLinked: boolean; onCount?: (count: number | null) => void
}) {
  const router = useRouter()
  const latest = useRef(0)
  const wasLinked = useRef(hubspotLinked)
  wasLinked.current = hubspotLinked
  const [data, setData] = useState<HubspotTabState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<'view' | 'change' | 'create'>('view')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const mine = ++latest.current
    setError(null); setData(null)
    const r = await loadHubspotLogsAction(kind, accountId)
    if (mine !== latest.current) return
    if ('error' in r) { setError(r.error); setMode('view'); onCount?.(null) } else {
      // an auto-link just happened: refresh so the page's "In HubSpot" markers appear
      if (r.status === 'linked' && !wasLinked.current) router.refresh()
      setData(r); setMode('view'); onCount?.(r.status === 'linked' ? r.items.length : null) }
  }, [kind, accountId, onCount, router])
  useEffect(() => { load() }, [load])

  async function act(run: () => Promise<{ error?: string }>) {
    setBusy(true); setError(null)
    try {
      const r = await run()
      if (r.error) { setError(r.error); return }
      router.refresh(); await load()
    } catch { setError('Something went wrong. Try again.') } finally { setBusy(false) }
  }
  const link = (dealId: string) => act(() => linkHubspotDealAction(kind, accountId, dealId))
  const unlink = () => { if (window.confirm('Unlink this deal? Notes already sent stay in HubSpot.')) act(() => unlinkHubspotDealAction(kind, accountId)) }
  const unlinkButton = <button type="button" disabled={busy} onClick={unlink} className={ghost}>Unlink</button>

  if (mode === 'create') return <HubspotCreateDeal kind={kind} accountId={accountId} accent={accent} onCancel={() => setMode('view')} onDone={() => { router.refresh(); return load() }} />
  if (error && !data) return (
    <div role="alert" className="py-4 text-center space-y-2">
      <p className="text-sm text-gray-700">{error}</p>
      <div className="flex justify-center gap-2"><button type="button" onClick={load} className={ghost}>Try again</button>{hubspotLinked && unlinkButton}</div>
    </div>
  )
  if (!data) return <HubspotProgress accent={accent} steps={['Finding the deal…', 'Reading notes…', 'Reading emails and calls…', 'Reading meetings and tasks…']} />
  if (data.status === 'not_connected') return <p className="text-sm text-gray-500 text-center py-5">HubSpot is not connected. An admin adds the HubSpot key in Vercel.</p>

  const linked = data.status === 'linked' ? data : null
  if (!linked || mode === 'change') return (
    <div className="space-y-3">
      <p className="text-sm text-gray-700">{linked ? `Pick another deal for ${accountName}.` : 'No HubSpot deal is linked to this account yet.'}</p>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <DealPicker initial={data.status === 'unlinked' ? data.candidates : []} accent={accent} busy={busy} onLink={link} onCancel={linked ? () => setMode('view') : undefined} />
      {!linked && <button type="button" onClick={() => setMode('create')} className={`px-3 py-1.5 text-xs font-semibold text-white rounded-lg ${ACCENT[accent].solid}`}>Create in HubSpot</button>}
    </div>
  )
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap rounded-lg bg-gray-50 px-3 py-2">
        <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-gray-900 truncate">{linked.deal.name}</p><p className="text-xs text-gray-500 truncate">{dealLine(linked.deal)}</p></div>
        <ExternalLinkText href={linked.deal.url} className={ACCENT[accent].text}>Open in HubSpot</ExternalLinkText>
        <button type="button" disabled={busy} onClick={() => setMode('change')} className={ghost}>Change</button>
        {unlinkButton}
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      {linked.failedKinds.length > 0 && <p className="text-xs text-gray-500">{failedText(linked.failedKinds)} could not be loaded from HubSpot.</p>}
      {linked.items.length === 0 && <p className="text-xs text-gray-400 text-center py-5">Nothing logged on this deal in HubSpot yet.</p>}
      <ul className="space-y-1.5">{linked.items.map(i => <ItemCard key={i.id} item={i} accent={accent} />)}</ul>
      {linked.more && <p className="text-center"><ExternalLinkText href={linked.allUrl} className={ACCENT[accent].text}>See the rest in HubSpot</ExternalLinkText></p>}
    </div>
  )
}
