'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Select from '@/components/ui/Select'
import { CURRENT_CSMS, churnReasonLabel, churnSummary, portfolioSummary, storesAtChurn, upcomingRenewals, type Breakdown, type CsmAccount } from '@/lib/csm'
import type { CsmActions, StoreCountData } from './types'
import { Bars, Kpi, card, day, head, mon, plural, th } from './ui'
import BillingGrid from './BillingGrid'
import InvoicesView from './Invoices'
import AdjustmentsView from './Adjustments'
import ChurnView from './ChurnView'
import MyAccounts from './MyAccounts'
import QuarterReport from './QuarterReport'
import StoreCountEmail from './StoreCountEmail'
import { AccountPage, type TrackerOption } from './AccountDetail'
import type { PortalOption } from './PortalLinks'

export type { TrackerOption } from './AccountDetail'

type View = 'mine' | 'team' | 'quarter' | 'churn' | 'counts' | 'storecounts' | 'invoices' | 'adjustments'
const VIEWS: { key: View; label: string; billing?: boolean }[] = [
  { key: 'mine', label: 'My accounts' }, { key: 'team', label: 'Team overview' }, { key: 'quarter', label: 'Quarter report' }, { key: 'churn', label: 'Churn' },
  { key: 'counts', label: 'Monthly counts', billing: true }, { key: 'storecounts', label: 'Store counts to finance', billing: true }, { key: 'invoices', label: 'Invoices and payments', billing: true }, { key: 'adjustments', label: 'Adjustments', billing: true },
]
const SHOWING_KEY = 'csm-showing'

function BreakdownCard({ title, rows, total }: { title: string; rows: Breakdown[]; total: number }) {
  return (
    <div className={card}>
      <div className={head}><p className="text-sm font-semibold text-gray-900">{title}</p></div>
      <Bars rows={rows.slice(0, 8).map(r => ({ key: r.key, label: r.key, value: r.count, max: total, right: <><b className="text-gray-900">{r.count}</b>{r.stores ? ` · ${r.stores.toLocaleString('en-IN')} stores` : ''}</> }))} empty="No churned accounts." />
    </div>
  )
}

/** The whole team at a glance, for the CSM manager: totals, why accounts are flagged, each CSM's book, renewals. */
function TeamOverview({ accounts, today, unlinkedTracker, onShow, onOpen }: { accounts: CsmAccount[]; today: string; unlinkedTracker: TrackerOption[]; onShow: (csm: string) => void; onOpen: (id: string) => void }) {
  const live = accounts.filter(a => a.status !== 'churned')
  const sum = portfolioSummary(live)
  const churned = accounts.filter(a => a.status === 'churned').length
  const renewals = upcomingRenewals(live)
  const owners = [...CURRENT_CSMS, ...[...new Set(accounts.map(a => a.owner))].filter(o => !CURRENT_CSMS.includes(o)).sort()]
  const byOwner = owners.map(o => ({ owner: o, list: live.filter(a => a.owner === o) })).filter(r => r.list.length).sort((x, y) => y.list.length - x.list.length)
  return (
    <div className="space-y-3">
      {unlinkedTracker.length > 0 && <p className="text-[11px] text-gray-500">{plural(unlinkedTracker.length, 'tracker account')} not in the book yet: {unlinkedTracker.map(t => t.name).join(', ')}. Add them from My accounts, or link one from an account&apos;s Edit details.</p>}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2">
        <Kpi value={String(sum.accounts)} label="Live accounts" detail={`${sum.hold} on hold · ${churned} churned not counted`} />
        <Kpi value={String(sum.needAttention)} label="Need attention" detail="At least one thing flagged" />
        <Kpi value={sum.storesNeedingAttention.toLocaleString('en-IN')} label="Stores in those accounts" detail="Latest billed count" />
        <Kpi value={sum.billedStores.toLocaleString('en-IN')} label="Billed stores" detail={`${sum.billedUsers.toLocaleString('en-IN')} billed users · latest count of each account`} />
        <Kpi value={String(sum.countsMissing)} label={`${mon(today)} count not entered`} detail={`${renewals.length} renewal dates in the next 90 days`} />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Accounts by CSM</p><span className="text-[11px] text-gray-500">Live accounts, and how many need attention. Click a name to open their list.</span></div>
          <div className="px-4 py-3 space-y-2">
            {byOwner.map(({ owner: o, list }) => {
              const flagged = list.filter(a => a.risks.length).length
              return (
                <div key={o} className="grid grid-cols-[minmax(110px,30%)_1fr_auto] items-center gap-3 text-xs">
                  <button type="button" onClick={() => onShow(o)} className={`text-left hover:underline ${CURRENT_CSMS.includes(o) ? 'text-gray-800' : 'text-gray-500'}`}>{o}{!CURRENT_CSMS.includes(o) && <span className="text-[10px]"> · not in the current team</span>}</button>
                  <span className="flex h-2 gap-0.5 rounded-full overflow-hidden bg-gray-100">{flagged > 0 && <span className="csm-bar bg-gray-500" style={{ width: `${flagged / list.length * 100}%` }} title={`${flagged} need attention`} />}</span>
                  <span className="text-right text-gray-600 min-w-[64px]">{plural(list.length, 'account')}{flagged ? ` · ${flagged} flagged` : ''}</span>
                </div>
              )
            })}
            {!byOwner.length && <p className="py-3 text-xs text-gray-400">No accounts in view.</p>}
          </div>
        </div>
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Why accounts need attention</p><span className="text-[11px] text-gray-500">Live accounts flagged for each</span></div>
          <Bars rows={sum.risks.map(r => ({ key: r.key, label: r.label, value: r.count, max: sum.accounts, right: <><b className="text-gray-900">{r.count}</b> of {sum.accounts}</> }))} empty="Nothing flagged." />
        </div>
      </div>
      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Renewals in the next 90 days</p><span className="text-[11px] text-gray-500">Soonest first. Only accounts with a renewal date entered.</span></div>
        {renewals.length ? (
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>Account</th><th className={th}>Account manager</th><th className={th}>Renewal</th><th className={th}>In</th><th className={th}>Billed stores</th></tr></thead>
            <tbody>{renewals.map(a => (
              <tr key={a.id} className="border-t border-gray-100">
                <td className="px-3 py-2"><button type="button" onClick={() => onOpen(a.id)} className="font-medium text-gray-900 hover:underline">{a.name}</button></td>
                <td className="px-3 py-2 text-gray-700">{a.owner}</td>
                <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{day(a.renewal)}</td>
                <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{plural(a.daysToRenewal ?? 0, 'day')}</td>
                <td className="px-3 py-2 text-gray-700">{a.billedStores ?? '—'}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="px-4 py-6 text-xs text-gray-400">No renewals in the next 90 days.</p>}
      </div>
    </div>
  )
}

/** Who churned and why, then month-by-month movement. */
function ChurnSection({ accounts, today, onOpen }: { accounts: CsmAccount[]; today: string; onOpen: (id: string) => void }) {
  const churn = churnSummary(accounts)
  return (
    <div className="space-y-3">
      <p className="text-[11px] text-gray-500">Accounts marked Churned (all billing lines deactivated, or on the deactivation list).</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Kpi value={String(churn.churned.length)} label="Churned accounts" detail={churn.rate === null ? undefined : `${Math.round(churn.rate * 100)}% of accounts in view`} />
        <Kpi value={churn.storesLost.toLocaleString('en-IN')} label="Stores lost" detail="Last billed count before churn" />
        <Kpi value={churn.avgMonthsToChurn === null ? '—' : `${churn.avgMonthsToChurn} mo`} label="Go-live to churn" detail="Average, where both dates are entered" />
        <Kpi value={`${churn.withReason} / ${churn.churned.length}`} label="Reason entered" detail="Add reasons from the account's Edit details" />
      </div>
      {churn.churned.length ? <>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          <BreakdownCard title="By reason" rows={churn.byReason} total={churn.churned.length} />
          <BreakdownCard title="By account manager" rows={churn.byOwner} total={churn.churned.length} />
          <BreakdownCard title="By region" rows={churn.byRegion} total={churn.churned.length} />
          <BreakdownCard title="By year" rows={churn.byYear} total={churn.churned.length} />
        </div>
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Churned accounts</p><span className="text-[11px] text-gray-500">Latest churn date first</span></div>
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto"><table className="w-full text-xs">
            <thead className="bg-gray-50 sticky top-0"><tr><th className={th}>Account</th><th className={th}>Account manager</th><th className={th}>Churned</th><th className={th}>Billed till</th><th className={th}>Paid till</th><th className={th}>Reason</th><th className={th}>Confirmed over</th><th className={th}>Stores</th></tr></thead>
            <tbody>{churn.churned.map(a => (
              <tr key={a.id} className="border-t border-gray-100 align-top">
                <td className="px-3 py-2"><button type="button" onClick={() => onOpen(a.id)} className="text-left font-medium text-gray-900 hover:underline">{a.name}</button></td>
                <td className="px-3 py-2 text-gray-700">{a.owner}</td>
                <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{a.churnDate ? day(a.churnDate) : <span className="text-gray-400">Not entered{a.lastBilledMonth ? ` · last billed ${mon(a.lastBilledMonth)}` : ''}</span>}</td>
                <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{day(a.row.billed_till)}</td>
                <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{day(a.row.paid_till)}</td>
                <td className={`px-3 py-2 ${a.row.churn_reason ? 'text-gray-700' : 'text-gray-400'}`}>{churnReasonLabel(a.row.churn_reason)}{a.row.churn_note && <span className="block text-[11px] text-gray-500">{a.row.churn_note}</span>}</td>
                <td className="px-3 py-2 text-gray-600">{a.row.churn_confirmed_via ?? '—'}</td>
                <td className="px-3 py-2 text-gray-700">{storesAtChurn(a) || '—'}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      </> : <div className={`${card} px-4 py-6 text-xs text-gray-500`}>No churned accounts in view.</div>}
      <ChurnView accounts={accounts} today={today} />
    </div>
  )
}

type Props = { accounts: CsmAccount[]; trackerOptions: TrackerOption[]; today: string; inputsReady: boolean; actions: CsmActions; me: string | null; storeCounts: StoreCountData }

function Workspace({ accounts, trackerOptions, today, inputsReady, actions, me, storeCounts }: Props) {
  const params = useSearchParams()
  const view = (VIEWS.find(v => v.key === params.get('view'))?.key ?? 'mine') as View
  const openId = params.get('account')
  // Whose accounts: the link's choice, else you (when your login matches a CSM), else your last choice here.
  const [stored, setStored] = useState<string | null>(null)
  useEffect(() => { try { setStored(localStorage.getItem(SHOWING_KEY)) } catch { /* private mode */ } }, [])
  const showing = params.get('as') ?? me ?? stored ?? 'all'
  const [region, setRegion] = useState('all')

  const go = (patch: Record<string, string | null>, push = true) => {
    const next = new URLSearchParams(params.toString())
    for (const [k, v] of Object.entries(patch)) if (v === null) next.delete(k); else next.set(k, v)
    const url = `?${next.toString()}`
    if (push) window.history.pushState(null, '', url); else window.history.replaceState(null, '', url)
    window.scrollTo(0, 0)
  }
  // From Team overview a name opens that CSM's accounts; the picker keeps you on the page you are on.
  const show = (csm: string, stay = false) => { try { localStorage.setItem(SHOWING_KEY, csm) } catch { /* private mode */ } setStored(csm); go(stay ? { as: csm } : { as: csm, view: 'mine', account: null }) }
  const open = (id: string) => go({ account: id })

  const owners = useMemo(() => [...CURRENT_CSMS, ...[...new Set(accounts.map(a => a.owner))].filter(o => !CURRENT_CSMS.includes(o)).sort()], [accounts])
  const former = owners.filter(o => !CURRENT_CSMS.includes(o))
  const regions = useMemo(() => [...new Set(accounts.map(a => a.region?.trim()).filter((r): r is string => !!r))].sort(), [accounts])
  const linkedIds = new Set(accounts.map(a => a.linked?.id).filter(Boolean))
  const unlinkedTracker = trackerOptions.filter(t => !linkedIds.has(t.id))
  const inScope = accounts.filter(a => (showing === 'all' || a.owner === showing) && (region === 'all' || (a.region?.trim() || '') === region))
  // Accounts entered by mistake are kept (nothing is deleted) but left out of every number; My accounts lists them on their own tab.
  const scoped = inScope.filter(a => !a.archived)
  // Team overview is always the whole team (the region filter still applies), so it compares every CSM.
  const team = accounts.filter(a => !a.archived && (region === 'all' || (a.region?.trim() || '') === region))
  const account = openId ? accounts.find(a => a.id === openId) : null
  // Every portal URL the store-count job has counted (its latest count) and the accounts linked to it.
  const portalOptions = useMemo<PortalOption[]>(() => {
    const latest = new Map<string, PortalOption>()
    for (const c of storeCounts.counts) {
      const key = `${c.cluster}/${c.tenant}`, had = latest.get(key)
      if (!had || c.snapshot_date > had.date) latest.set(key, { key, cluster: c.cluster, tenant: c.tenant, functional: c.functional, date: c.snapshot_date, accounts: [] })
    }
    for (const a of accounts) if (!a.archived) for (const p of a.portals) latest.get(`${p.cluster}/${p.tenant}`)?.accounts.push({ id: a.id, name: a.name })
    return [...latest.values()].sort((x, y) => x.tenant.localeCompare(y.tenant) || x.cluster.localeCompare(y.cluster))
  }, [storeCounts.counts, accounts])
  const latestPortal = useMemo(() => storeCounts.counts.reduce<string | null>((m, c) => (!m || c.snapshot_date > m ? c.snapshot_date : m), null), [storeCounts.counts])
  // The person and region pickers only show where they change what is on screen: Team overview always compares
  // every CSM, Store counts to finance lists the portal's accounts, and an account page is one account.
  const pickPerson = !account && !openId && view !== 'team' && view !== 'storecounts'
  const pickRegion = !account && !openId && view !== 'storecounts'

  const title = showing === 'all' ? 'All accounts' : showing === me ? 'My accounts' : `${showing}'s accounts`
  return (
    <div className="csm-theme space-y-4">
      <header className="csm-hero">
        <div className="relative z-[1] flex flex-wrap items-end gap-4">
          <div className="min-w-0">
            <p className="csm-eyebrow">Customer success</p>
            <h1 className="csm-display mt-1 text-2xl sm:text-[28px] font-semibold leading-tight text-white">CSM workspace</h1>
            <p className="mt-1.5 text-sm text-[#c9cdf0]">Accounts, billing, renewals and churn for the CSM team, in one place.</p>
          </div>
          {(pickPerson || pickRegion) && <div className="ml-auto flex flex-wrap items-center gap-2">
            {pickPerson && <Select aria-label="Whose accounts" value={showing} onChange={e => show(e.target.value, true)} className="text-xs border px-3 py-1.5">
              <option value="all">Whole team</option>{CURRENT_CSMS.map(o => <option key={o} value={o}>{o === me ? `${o} (you)` : o}</option>)}
              {former.map(o => <option key={o} value={o}>{o} (not current)</option>)}
            </Select>}
            {pickRegion && <Select aria-label="Region" value={region} onChange={e => setRegion(e.target.value)} className="text-xs border px-3 py-1.5">
              <option value="all">All regions</option>{regions.map(o => <option key={o} value={o}>{o}</option>)}
            </Select>}
          </div>}
        </div>
      </header>

      <nav className="csm-nav" aria-label="CSM workspace">
        {VIEWS.map((v, i) => (
          <span key={v.key} className="flex items-center">
            {v.billing && !VIEWS[i - 1]?.billing && (
              // The group heading opens its first section, so it is never a dead label.
              <button type="button" onClick={() => go({ view: v.key, account: null })} data-on={VIEWS.some(x => x.billing && x.key === view) && !account ? '' : undefined}
                className="csm-nav-group">Billing</button>
            )}
            <button type="button" aria-current={view === v.key && !account ? 'page' : undefined} onClick={() => go({ view: v.key, account: null })}>{v.key === 'mine' ? title : v.label}</button>
          </span>
        ))}
      </nav>

      {account ? (
        <AccountPage a={account} today={today} actions={actions} inputsReady={inputsReady} onBack={() => window.history.length > 1 ? window.history.back() : go({ account: null })}
          trackerOptions={trackerOptions.filter(t => t.id === account.linked?.id || !linkedIds.has(t.id))} owners={owners} regions={regions} portalOptions={portalOptions} storeChanges={storeCounts.changes} />
      ) : openId ? (
        <div className={`${card} px-4 py-6 text-xs text-gray-500`}>This account is not in the book. <button type="button" onClick={() => go({ account: null })} className="text-blue-700 hover:underline">Back to the list</button></div>
      ) : <>
        {!inputsReady && view !== 'churn' && view !== 'team' && view !== 'quarter' && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">Saving needs the CSM workspace SQL. Until it is run, this view is read-only.</p>}
        {view === 'mine' && (showing === 'all' && !me && !stored
          ? <p className="text-[11px] text-gray-500">Showing the whole team. Choose a name at the top right to see only that CSM&apos;s accounts; this browser remembers the choice.</p>
          : null)}
        {view !== 'mine' && pickPerson && showing !== 'all' && (
          <p className="text-[11px] text-gray-600">Showing {showing === me ? 'your' : `${showing}'s`} accounts only. <button type="button" onClick={() => show('all', true)} className="font-medium text-blue-700 hover:underline">Show the whole team</button></p>
        )}
        {view === 'team' && region !== 'all' && <p className="text-[11px] text-gray-600">Showing {region} only. <button type="button" onClick={() => setRegion('all')} className="font-medium text-blue-700 hover:underline">Show all regions</button></p>}
        {view === 'mine' && <MyAccounts accounts={inScope} showing={showing} today={today} actions={actions} inputsReady={inputsReady} trackerOptions={unlinkedTracker} regions={regions} onOpen={open} />}
        {view === 'team' && <TeamOverview accounts={team} today={today} unlinkedTracker={unlinkedTracker} onShow={show} onOpen={open} />}
        {view === 'quarter' && <QuarterReport accounts={scoped} today={today} onOpen={open} />}
        {view === 'churn' && <ChurnSection accounts={scoped} today={today} onOpen={open} />}
        {view === 'counts' && <BillingGrid accounts={scoped} today={today} actions={actions} disabled={!inputsReady} portal={{ latest: latestPortal, canFetch: storeCounts.canFetch }} />}
        {view === 'storecounts' && <StoreCountEmail data={storeCounts} actions={actions} disabled={!inputsReady} />}
        {view === 'invoices' && <InvoicesView accounts={scoped} today={today} actions={actions} disabled={!inputsReady} />}
        {view === 'adjustments' && <AdjustmentsView accounts={scoped} today={today} actions={actions} disabled={!inputsReady} />}
      </>}
    </div>
  )
}

export default function CsmWorkspace(props: Props) {
  // The view, the open account and whose accounts live in the address, so Back and shared links work.
  return <Suspense fallback={null}><Workspace {...props} /></Suspense>
}
