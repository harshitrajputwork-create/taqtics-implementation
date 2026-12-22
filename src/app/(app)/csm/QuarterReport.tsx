'use client'

import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addMonths, monthOf, type CsmAccount } from '@/lib/csm'
import { CURRENCIES } from '@/lib/csm-billing'
import { QUARTER_KIND_LABEL, moneyChange, quarterName, quarterReport, quarterStart, type Money, type QuarterKind, type QuarterRow } from '@/lib/csm-quarter'
import { downloadCsv } from '@/lib/utils'
import { Kpi, card, day, head, mon, plural, secondaryButton, th } from './ui'

const sign = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
/** Each currency on its own, with its sign; nothing converted. */
const signedMoney = (m: Money) => CURRENCIES.filter(c => m[c]).map(c => `${c} ${sign(m[c] as number)}`).join(' · ')
const unitWord = (r: QuarterRow) => (r.unit === 'users' ? 'users' : 'stores')

function BillingCell({ r }: { r: QuarterRow }) {
  if (!r.billingStart || !r.billingEnd) return <span className="text-gray-400">Rate not entered</span>
  const change = signedMoney(moneyChange(r.billingStart, r.billingEnd))
  return <span className="text-gray-800 whitespace-nowrap">{change || 'No change'}</span>
}
function PlatformCell({ r }: { r: QuarterRow }) {
  if (!r.platform) return <span className="text-gray-400">Not uploaded</span>
  return <span className="text-gray-700 whitespace-nowrap" title={`${day(r.platform.from)} to ${day(r.platform.to)}`}>+{r.platform.added} · −{r.platform.removed}{!r.platform.covers && <span className="text-[10px] text-amber-700"> (file starts {day(r.platform.from)})</span>}</span>
}

function RowsTable({ rows, empty, onOpen, before, last }: { rows: QuarterRow[]; empty: string; onOpen: (id: string) => void; before: string; last: string }) {
  if (!rows.length) return <p className="px-4 py-4 text-xs text-gray-500">{empty}</p>
  return (
    <div className="overflow-x-auto"><table className="w-full text-xs">
      <thead className="bg-gray-50"><tr>
        <th className={th}>Client</th><th className={th}>Account manager</th><th className={`${th} text-right`}>{mon(before)}</th><th className={`${th} text-right`}>{mon(last)}</th><th className={`${th} text-right`}>Change</th>
        <th className={th}>Monthly billing change</th><th className={th}>On the platform (added · removed)</th>
      </tr></thead>
      <tbody>{rows.map(r => (
        <tr key={r.account.id} className="border-t border-gray-100">
          <td className="px-3 py-1.5"><button type="button" onClick={() => onOpen(r.account.id)} className="text-left font-medium text-gray-900 hover:underline">{r.account.name}</button>
            {r.kind === 'back' && <span className="ml-1 text-[10px] text-gray-500">came back</span>}</td>
          <td className="px-3 py-1.5 text-gray-700 whitespace-nowrap">{r.account.owner}</td>
          <td className="px-3 py-1.5 text-right text-gray-700">{r.start ?? 'Not counted'}</td>
          <td className="px-3 py-1.5 text-right text-gray-700">{r.end ?? 'Not counted'}</td>
          <td className="px-3 py-1.5 text-right font-medium text-gray-900 whitespace-nowrap">{r.change === null ? '—' : `${sign(r.change)} ${unitWord(r)}`}</td>
          <td className="px-3 py-1.5"><BillingCell r={r} /></td>
          <td className="px-3 py-1.5"><PlatformCell r={r} /></td>
        </tr>
      ))}</tbody>
    </table></div>
  )
}

export default function QuarterReport({ accounts, today, onOpen }: { accounts: CsmAccount[]; today: string; onOpen: (id: string) => void }) {
  const current = quarterStart(monthOf(today))
  const [from, setFrom] = useState(current)
  // The first quarter with any count entered: going further back shows nothing.
  const first = useMemo(() => quarterStart(accounts.flatMap(a => a.billedSeries.filter(m => m.stores + m.users > 0).map(m => m.month)).sort()[0] ?? current), [accounts, current])
  const q = useMemo(() => quarterReport(accounts, from), [accounts, from])
  const t = q.totals
  const of = (...kinds: QuarterKind[]) => q.rows.filter(r => kinds.includes(r.kind))
  const growth = of('new', 'back', 'up').filter(r => r.unit === 'stores')
  const storesAdded = growth.reduce((n, r) => n + (r.change ?? 0), 0)
  const upsell = of('up')
  const down = of('down', 'closed')
  const notCounted = of('not_counted')
  const unfinished = from === current

  function exportCsv() {
    downloadCsv(`csm-${quarterName(from).replace(' ', '-')}.csv`, ['Client', 'Account manager', 'What happened', 'Unit', mon(q.before), mon(q.last), 'Change', ...CURRENCIES.map(c => `Monthly billing change (${c})`), 'Added on the platform', 'Removed on the platform'],
      q.rows.map(r => {
        const change = r.billingStart && r.billingEnd ? moneyChange(r.billingStart, r.billingEnd) : null
        return [r.account.name, r.account.owner, QUARTER_KIND_LABEL[r.kind], unitWord(r), r.start?.toString() ?? '', r.end?.toString() ?? '', r.change?.toString() ?? '',
          ...CURRENCIES.map(c => (change ? String(change[c] ?? 0) : 'Rate not entered')), r.platform ? String(r.platform.added) : '', r.platform ? String(r.platform.removed) : '']
      }))
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-0.5">
          <button type="button" aria-label="Previous quarter" disabled={from <= first} onClick={() => setFrom(addMonths(from, -3))} className="rounded-md p-1 text-gray-600 hover:bg-gray-100 disabled:opacity-30"><ChevronLeft className="w-4 h-4" /></button>
          <span className="min-w-[72px] text-center text-sm font-semibold text-gray-900">{quarterName(from)}</span>
          <button type="button" aria-label="Next quarter" disabled={from >= current} onClick={() => setFrom(addMonths(from, 3))} className="rounded-md p-1 text-gray-600 hover:bg-gray-100 disabled:opacity-30"><ChevronRight className="w-4 h-4" /></button>
        </div>
        <span className="text-xs text-gray-600">Compares the {mon(q.before)} count with the {mon(q.last)} count{unfinished ? `. The quarter is not over: ${mon(q.last)} counts may still change.` : '.'}</span>
        <button type="button" onClick={exportCsv} className={`ml-auto ${secondaryButton}`}>Download CSV</button>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
        <Kpi value={`${t.storesStart.toLocaleString('en-IN')} → ${t.storesEnd.toLocaleString('en-IN')}`} label="Billed stores" detail={`${sign(t.storesEnd - t.storesStart)} over the quarter`} />
        <Kpi value={`${t.usersStart.toLocaleString('en-IN')} → ${t.usersEnd.toLocaleString('en-IN')}`} label="Billed users" detail={`${sign(t.usersEnd - t.usersStart)} over the quarter`} />
        <Kpi value={`${t.accountsStart} → ${t.accountsEnd}`} label="Clients billed" detail={`${t.byKind.new} new · ${t.byKind.back} came back · ${t.byKind.closed} closed`} />
        <Kpi value={signedMoney(t.billingChange) || 'No change'} label="Monthly billing change" detail={`${t.billingCounted} of ${t.billingCounted + t.billingMissing} clients have rates entered`} />
      </div>
      {notCounted.length > 0 && <p className="text-[11px] text-amber-800">{plural(notCounted.length, 'client')} not counted in {mon(q.before)} or {mon(q.last)}, left out of the figures: {notCounted.map(r => r.account.name).join(', ')}.</p>}

      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Store growth</p><span className="text-[11px] text-gray-500">Stores added during the quarter: new clients, clients who came back, and existing clients with more stores</span>
          <span className="ml-auto text-xs font-semibold text-gray-900">{sign(storesAdded)} stores</span></div>
        <RowsTable rows={growth} empty="No stores added in this quarter." onOpen={onOpen} before={q.before} last={q.last} />
        {t.platformAccounts > 0 && <p className="border-t border-gray-100 px-4 py-2 text-[11px] text-gray-600">On the platform ({plural(t.platformAccounts, 'client')} uploaded): {t.platformAdded} stores added and {t.platformRemoved} removed during the quarter, by day, from the operations portal.</p>}
      </div>

      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Upselling</p><span className="text-[11px] text-gray-500">Existing clients billed for more stores or users</span>
          <span className="ml-auto text-xs font-semibold text-gray-900">{plural(upsell.length, 'client')}</span></div>
        <RowsTable rows={upsell} empty="No existing client was billed for more stores or users." onOpen={onOpen} before={q.before} last={q.last} />
      </div>

      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Cross-selling</p><span className="text-[11px] text-gray-500">Modules or services sold to existing clients, entered on the client&apos;s page under Adjustments</span>
          <span className="ml-auto text-xs font-semibold text-gray-900">{plural(q.crossSells.length, 'sale')}</span></div>
        {q.crossSells.length ? (
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>Date</th><th className={th}>Client</th><th className={th}>Account manager</th><th className={th}>What was sold</th><th className={`${th} text-right`}>Amount</th></tr></thead>
            <tbody>{q.crossSells.map(j => (
              <tr key={j.id} className="border-t border-gray-100 align-top">
                <td className="px-3 py-1.5 text-gray-700 whitespace-nowrap">{day(j.on_date)}</td>
                <td className="px-3 py-1.5"><button type="button" onClick={() => onOpen(j.account_id)} className="text-left font-medium text-gray-900 hover:underline">{j.accountName}</button></td>
                <td className="px-3 py-1.5 text-gray-700">{j.owner}</td>
                <td className="px-3 py-1.5 text-gray-800">{j.remarks}</td>
                <td className="px-3 py-1.5 text-right text-gray-800 whitespace-nowrap">{j.amount !== null && j.currency ? `${j.currency} ${Number(j.amount).toLocaleString('en-IN')}` : 'Not entered'}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="px-4 py-4 text-xs text-gray-500">None entered for {quarterName(from)}. To add one, open the client, then Adjustments → Add, and choose &quot;Module or service sold to an existing client&quot;.</p>}
      </div>

      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Overall growth</p><span className="text-[11px] text-gray-500">Every client billed in {mon(q.before)} or {mon(q.last)}, by what happened</span></div>
        <div className="overflow-x-auto"><table className="w-full text-xs">
          <thead className="bg-gray-50"><tr><th className={th}>What happened</th><th className={`${th} text-right`}>Clients</th><th className={`${th} text-right`}>Stores</th><th className={`${th} text-right`}>Users</th><th className={th}>Monthly billing change</th></tr></thead>
          <tbody>{(['new', 'back', 'up', 'down', 'closed', 'same'] as QuarterKind[]).map(k => {
            const rows = of(k)
            const sum = (u: 'stores' | 'users') => rows.filter(r => r.unit === u).reduce((n, r) => n + (r.change ?? 0), 0)
            const money: Money = {}
            let missing = 0
            for (const r of rows) {
              if (!r.billingStart || !r.billingEnd) { missing++; continue }
              for (const [c, v] of Object.entries(moneyChange(r.billingStart, r.billingEnd)) as [keyof Money, number][]) money[c] = (money[c] ?? 0) + v
            }
            return (
              <tr key={k} className="border-t border-gray-100">
                <td className="px-3 py-1.5 text-gray-800">{QUARTER_KIND_LABEL[k]}</td>
                <td className="px-3 py-1.5 text-right text-gray-900">{rows.length}</td>
                <td className="px-3 py-1.5 text-right text-gray-700">{sign(sum('stores'))}</td>
                <td className="px-3 py-1.5 text-right text-gray-700">{sign(sum('users'))}</td>
                <td className="px-3 py-1.5 text-gray-700">{signedMoney(money) || (rows.length && missing === rows.length ? <span className="text-gray-400">Rates not entered</span> : '—')}{missing > 0 && missing < rows.length && <span className="text-[10px] text-gray-500"> · {missing} without rates</span>}</td>
              </tr>
            )
          })}
            <tr className="border-t border-gray-200 bg-gray-50 font-medium">
              <td className="px-3 py-1.5 text-gray-900">Net change</td><td className="px-3 py-1.5 text-right text-gray-900">{sign(t.accountsEnd - t.accountsStart)}</td>
              <td className="px-3 py-1.5 text-right text-gray-900">{sign(t.storesEnd - t.storesStart)}</td><td className="px-3 py-1.5 text-right text-gray-900">{sign(t.usersEnd - t.usersStart)}</td>
              <td className="px-3 py-1.5 text-gray-900">{signedMoney(t.billingChange) || '—'}</td>
            </tr>
          </tbody>
        </table></div>
      </div>

      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Fewer stores or users, and clients closed</p><span className="text-[11px] text-gray-500">Existing clients billed for less</span></div>
        <RowsTable rows={down} empty="No client was billed for less." onOpen={onOpen} before={q.before} last={q.last} />
      </div>

      <p className="text-[11px] text-gray-500">Counts are the billed counts entered in Monthly counts (the count on the 15th when there is one). Monthly billing uses the rate and currency entered on each billing line, per store or user per month; amounts stay in their own currency and are never converted. A client with a counted line that has no rate shows Rate not entered. On the platform comes from the store status file uploaded on the client&apos;s page.</p>
    </div>
  )
}
