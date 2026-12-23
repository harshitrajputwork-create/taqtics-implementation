'use client'

import { useMemo, useState, useTransition } from 'react'
import type { CsmAccount } from '@/lib/csm'
import { CHANGE_WORDS, changeSummary, changesFor, clientText, periodStart, summaryWords, tenantKey, type OpsStoreChange, type PortalStore } from '@/lib/csm-counts'
import Select from '@/components/ui/Select'
import type { CsmActions } from './types'
import { card, chip, day, head, input, label, plural, secondaryButton, th } from './ui'

const shift = (iso: string, days: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10) }
const monthStart = (iso: string, back = 0) => { const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 10) }
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`

/**
 * Which stores the account added, deleted or switched, and when: from the operations portal through the account's
 * portal URLs. Copy it for the client, or download it, when they ask why a count changed.
 */
export default function StoreChanges({ a, changes, today, loadStoreList }: { a: CsmAccount; changes: OpsStoreChange[]; today: string; loadStoreList: CsmActions['loadStoreList'] }) {
  const keys = useMemo(() => a.portals.map(tenantKey), [a.portals])
  const countDays = useMemo(() => [...new Set(a.portals.flatMap(p => p.counts.map(c => c.date)))].sort().reverse(), [a.portals])
  const latest = countDays[0] ?? null
  const ranges = [
    ...(latest ? [{ id: 'count', text: `Last count (${day(latest)})`, from: shift(periodStart(latest), 1), to: latest }] : []),
    { id: 'month', text: 'This month', from: monthStart(today), to: today },
    { id: 'last', text: 'Last month', from: monthStart(today, 1), to: shift(monthStart(today), -1) },
    { id: 'three', text: 'Last 3 months', from: monthStart(today, 2), to: today },
  ]
  const [from, setFrom] = useState(monthStart(today, 2))
  const [to, setTo] = useState(today)
  const [copied, setCopied] = useState('')
  const list = useMemo(() => from && to && from <= to ? changesFor(changes, keys, shift(from, -1), to) : [], [changes, keys, from, to])
  const anyRecorded = useMemo(() => changes.some(c => keys.includes(tenantKey(c))), [changes, keys])
  const many = a.portals.length > 1
  const shared = a.portals.filter(p => p.sharedWith.length)

  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); setCopied(what) } catch { setCopied('') }
    setTimeout(() => setCopied(''), 2500)
  }
  function download() {
    const rows = [['Date', 'Change', 'Store', 'Stores', 'Portal URL'], ...list.map(c => [c.change_date, CHANGE_WORDS[c.change], c.store_name, c.stores, c.tenant])]
    const blob = new Blob([rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n'], { type: 'text/csv' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${a.name.replace(/[^\w-]+/g, ' ').trim()} store changes ${from} to ${to}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <div className={card}>
      <div className={head}>
        <p className="text-sm font-semibold text-gray-900">Store changes</p>
        <span className="text-[11px] text-gray-500">Each store added, deleted or switched, by day, from the operations portal. Copy it for the client when they ask why a count changed.</span>
      </div>
      {!a.portals.length ? <p className="px-4 py-4 text-xs text-gray-500">Link the account to its portal URL (under Portal URLs above) to see its store changes.</p> : <>
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-gray-100 text-xs">
          <div className="flex flex-wrap items-center gap-0.5 rounded-lg bg-gray-100 p-0.5">
            {ranges.map(r => <button key={r.id} type="button" onClick={() => { setFrom(r.from); setTo(r.to) }} className={chip(from === r.from && to === r.to)}>{r.text}</button>)}
          </div>
          <label className="flex items-center gap-1 text-gray-600">From <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} className={`${input} !w-36`} /></label>
          <label className="flex items-center gap-1 text-gray-600">to <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} className={`${input} !w-36`} /></label>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" disabled={!from || !to} onClick={() => copy(clientText(a.name, list, shift(from, -1), to), 'changes')} className={secondaryButton}>{copied === 'changes' ? 'Copied' : 'Copy for the client'}</button>
            <button type="button" disabled={!list.length} onClick={download} className={secondaryButton}>Download CSV</button>
          </span>
        </div>
        <div className="px-4 py-2 text-xs text-gray-700 border-b border-gray-100">
          <b className="font-medium text-gray-900">{summaryWords(changeSummary(list))}</b> from {day(from)} to {day(to)}
          {many && <span className="text-gray-500"> · across {a.portals.map(p => p.tenant).join(', ')}</span>}
          {shared.map(p => <span key={tenantKey(p)} className="block text-[11px] text-indigo-700">{p.tenant} is also linked to {p.sharedWith.join(', ')}, so its changes cover those accounts too.</span>)}
        </div>
        {list.length ? (
          <div className="overflow-x-auto max-h-[50vh] overflow-y-auto"><table className="w-full text-xs">
            <thead className="bg-gray-50 sticky top-0"><tr><th className={th}>Date</th><th className={th}>Change</th><th className={th}>Store</th>{many && <th className={th}>Portal URL</th>}</tr></thead>
            <tbody>{list.map(c => (
              <tr key={`${tenantKey(c)}/${c.change_date}/${c.store_name}/${c.change}`} className="border-t border-gray-100">
                <td className="px-3 py-1 whitespace-nowrap text-gray-700">{day(c.change_date)}</td>
                <td className={`px-3 py-1 whitespace-nowrap ${c.change === 'removed' ? 'text-red-700' : c.change.startsWith('added') ? 'text-emerald-700' : 'text-amber-700'}`}>{CHANGE_WORDS[c.change]}</td>
                <td className="px-3 py-1 text-gray-900">{c.store_name}{c.stores > 1 && <span className="text-gray-500"> ({c.stores} stores with this name)</span>}</td>
                {many && <td className="px-3 py-1 text-gray-500">{c.tenant}</td>}
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="px-4 py-4 text-xs text-gray-500">{anyRecorded
          ? `No store was added, deleted or switched between ${day(from)} and ${day(to)}.`
          : 'No store changes saved yet. They are saved with each fetch from the portal (1st, 15th or Fetch now), going back 35 days from that fetch.'}</p>}
        <StoreList a={a} countDays={countDays} loadStoreList={loadStoreList} copy={copy} copied={copied} />
      </>}
    </div>
  )
}

/** The account's stores by name on a count day, as saved with that count. */
function StoreList({ a, countDays, loadStoreList, copy, copied }: { a: CsmAccount; countDays: string[]; loadStoreList: CsmActions['loadStoreList']; copy: (text: string, what: string) => void; copied: string }) {
  const [url, setUrl] = useState(a.portals[0] ? tenantKey(a.portals[0]) : '')
  const portal = a.portals.find(p => tenantKey(p) === url)
  const days = portal ? [...portal.counts.map(c => c.date)].sort().reverse() : countDays
  const [picked, setPicked] = useState('')
  const on = picked && days.includes(picked) ? picked : days[0] ?? ''
  const [stores, setStores] = useState<{ key: string; list: PortalStore[] } | null>(null)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const shownKey = `${url}/${on}`
  const shown = stores?.key === shownKey ? stores.list : null
  const working = shown?.filter(s => s.status === 'functional') ?? [], notWorking = shown?.filter(s => s.status === 'non_functional') ?? []

  function show() {
    if (!portal || !on) return
    setError('')
    start(async () => {
      const res = await loadStoreList({ cluster: portal.cluster, tenant: portal.tenant, day: on })
      if (res.error || !res.stores) { setError(res.error ?? 'Could not read the store list.'); return }
      setStores({ key: shownKey, list: res.stores })
    })
  }
  const text = () => [`Stores for ${a.name} on ${day(on)}, from the Taqtics platform:`, '', `Functional (${working.length}):`, ...working.map(s => s.name), '', `Non-functional (${notWorking.length}):`, ...notWorking.map(s => s.name)].join('\n')

  if (!days.length) return null
  return (
    <div className="px-4 py-3 border-t border-gray-100 space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <p className={label}>Stores on a count day</p>
        {a.portals.length > 1 && <Select aria-label="Portal URL" value={url} onChange={e => { setUrl(e.target.value); setPicked('') }} className="text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white">
          {a.portals.map(p => <option key={tenantKey(p)} value={tenantKey(p)}>{p.tenant}</option>)}
        </Select>}
        <Select aria-label="Count day" value={on} onChange={e => setPicked(e.target.value)} className="text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white">
          {days.map(d => <option key={d} value={d}>{day(d)}</option>)}
        </Select>
        <button type="button" disabled={pending || !portal} onClick={show} className={secondaryButton}>{pending ? 'Loading…' : 'Show stores'}</button>
        {shown && <button type="button" onClick={() => copy(text(), 'list')} className={secondaryButton}>{copied === 'list' ? 'Copied' : 'Copy list'}</button>}
        {error && <span role="alert" className="text-[11px] text-red-700">{error}</span>}
      </div>
      {shown && (
        <div className="grid gap-3 sm:grid-cols-2">
          {([['Functional', working], ['Non-functional', notWorking]] as const).map(([title, rows]) => (
            <div key={title}>
              <p className="font-medium text-gray-900">{title} ({plural(rows.length, 'store')})</p>
              <ul className="mt-1 max-h-60 overflow-y-auto text-gray-700">{rows.map((s, i) => <li key={`${s.name}-${i}`}>{s.name}</li>)}</ul>
              {!rows.length && <p className="text-gray-400">None</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
