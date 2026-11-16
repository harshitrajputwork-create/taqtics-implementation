'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import Select from '@/components/ui/Select'
import MultiFilter, { unique } from '@/components/MultiFilter'
import {
  BLOCKER_THEMES, DIMENSIONS, EMPTY_FILTERS, OUTCOME_LABEL, SIZES, blockerTheme, blockerThemes, clientProducts, conversionBy, conversionByProductCount,
  filterClients, filterTrials, mostDelayed, mrrBySize, onboardingKpis, onboardingMarkerDelays, outcomeOf, ownerOf, pivot, productRows, repRows,
  startedPerMonth, trialFunnel, trialKpis, trialMilestoneDelays, trialProducts,
  type AnalyticsClient, type AnalyticsTrial, type Blocker, type Dataset, type Filters,
} from '@/lib/analytics'
import { STAGE_LABEL, accountStage } from '@/lib/implementations'
import { downloadCsv } from '@/lib/utils'

const usd = (n: number) => `USD ${Math.round(n).toLocaleString('en-US')}`
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 100)}%`)
const countries = (v: string | null | undefined) => (v ?? '').split(',').map(s => s.trim()).filter(Boolean)
const card = 'bg-white border border-gray-200 rounded-xl overflow-hidden'
const head = 'flex flex-wrap items-baseline gap-2 px-4 py-2.5 border-b border-gray-100'
const th = 'text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500 px-3 py-2 whitespace-nowrap'
const SIZE_COLOR: Record<string, string> = { Small: 'bg-blue-600', Medium: 'bg-orange-500', Large: 'bg-emerald-600', Enterprise: 'bg-amber-500' }
const PERIODS: { value: Filters['period']; label: string }[] = [{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '180', label: '6 months' }, { value: '365', label: '12 months' }, { value: 'all', label: 'All time' }]
type Tab = 'overview' | 'reps' | 'products' | 'delays' | 'explore'

/** A labelled horizontal bar with a figure on the right. */
function Bars({ rows, color = 'bg-blue-600', empty = 'No data in view.' }: { rows: { label: React.ReactNode; value: number; max: number; right: React.ReactNode; key: string }[]; color?: string; empty?: string }) {
  if (!rows.length) return <p className="px-4 py-6 text-xs text-gray-400">{empty}</p>
  return (
    <div className="px-4 py-3 space-y-2">
      {rows.map(r => (
        <div key={r.key} className="grid grid-cols-[minmax(110px,30%)_1fr_auto] items-center gap-3 text-xs">
          <span className="text-gray-800 break-words leading-snug">{r.label}</span>
          <span className="h-2 rounded-full bg-gray-100 overflow-hidden"><span className={`block h-full rounded-full ${color}`} style={{ width: `${r.max ? Math.min(100, r.value / r.max * 100) : 0}%` }} /></span>
          <span className="text-right text-gray-500 whitespace-nowrap min-w-[90px]">{r.right}</span>
        </div>
      ))}
    </div>
  )
}

function Kpi({ value, label, detail, tone }: { value: string; label: string; detail?: string; tone?: 'red' | 'amber' }) {
  return (
    <div className="bg-white border border-gray-200 rounded-lg px-3 py-2">
      <p className={`text-xl font-semibold ${tone === 'red' ? 'text-red-600' : tone === 'amber' ? 'text-amber-700' : 'text-gray-900'}`}>{value}</p>
      <p className="text-[11px] text-gray-700">{label}</p>
      {detail && <p className="text-[10px] text-gray-500">{detail}</p>}
    </div>
  )
}

function ConversionCard({ title, rows }: { title: string; rows: ReturnType<typeof conversionBy> }) {
  return (
    <div className={card}>
      <div className={head}><p className="text-sm font-semibold text-gray-900">{title}</p><span className="text-[11px] text-gray-500">Converted of closed trials</span></div>
      <Bars rows={rows.map(r => ({ key: r.key, label: r.key, value: r.rate ?? 0, max: 1, right: <><b className="text-gray-900">{pct(r.rate)}</b> {r.won}/{r.closed} · {r.total} total</> }))} />
    </div>
  )
}

export default function AnalyticsClient({ trials: allTrials, clients: allClients, blockers: allBlockers }: { trials: AnalyticsTrial[]; clients: AnalyticsClient[]; blockers: Blocker[] }) {
  const [f, setF] = useState<Filters>(EMPTY_FILTERS)
  const [tab, setTab] = useState<Tab>('overview')
  const set = <K extends keyof Filters>(key: K) => (value: Filters[K]) => setF(prev => ({ ...prev, [key]: value }))
  const trials = useMemo(() => filterTrials(allTrials, f), [allTrials, f])
  const clients = useMemo(() => filterClients(allClients, f), [allClients, f])
  const ids = useMemo(() => new Set([...trials.map(t => t.id), ...clients.map(c => c.id)]), [trials, clients])
  const blockers = useMemo(() => allBlockers.filter(b => ids.has(b.accountId)), [allBlockers, ids])
  const k = trialKpis(trials)
  const o = onboardingKpis(clients)
  const options = {
    sales: unique([...allTrials, ...allClients].map(a => a.sales_spoc)),
    impl: unique([...allTrials.map(ownerOf), ...allClients.map(ownerOf)]),
    sizes: SIZES,
    products: unique([...allTrials.flatMap(trialProducts), ...allClients.flatMap(clientProducts)]),
    countries: unique([...allTrials, ...allClients].flatMap(a => countries(a.country))),
    sectors: unique([...allTrials, ...allClients].map(a => a.industry)),
  }

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Analytics</h1>
        <p className="text-xs text-gray-500">Conversion, products, delays and blockers across trials and onboardings · internal only</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-gray-100 p-0.5" role="group" aria-label="Period">
          {PERIODS.map(p => <button key={p.value} type="button" aria-pressed={f.period === p.value} onClick={() => set('period')(p.value)} className={`px-2.5 py-1 text-xs rounded-md ${f.period === p.value ? 'bg-white font-semibold text-gray-900 shadow-sm' : 'text-gray-600'}`}>{p.label}</button>)}
        </div>
        <MultiFilter label="Sales reps" options={options.sales} selected={f.sales} onChange={set('sales')} />
        <MultiFilter label="IMPL reps" options={options.impl} selected={f.impl} onChange={set('impl')} />
        <MultiFilter label="Account sizes" options={options.sizes} selected={f.sizes} onChange={set('sizes')} />
        <MultiFilter label="Products" options={options.products} selected={f.products} onChange={set('products')} />
        <Select aria-label="Trial outcome" value={f.outcome} onChange={e => set('outcome')(e.target.value as Filters['outcome'])} className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white">
          <option value="any">Any trial outcome</option>{(['open', 'completed', 'converted', 'lost_stalled'] as const).map(x => <option key={x} value={x}>{OUTCOME_LABEL[x]}</option>)}
        </Select>
        <MultiFilter label="Countries" options={options.countries} selected={f.countries} onChange={set('countries')} />
        <MultiFilter label="Sectors" options={options.sectors} selected={f.sectors} onChange={set('sectors')} />
        {JSON.stringify(f) !== JSON.stringify(EMPTY_FILTERS) && <button type="button" onClick={() => setF(EMPTY_FILTERS)} className="text-xs text-blue-700 hover:underline">Reset</button>}
        <span className="ml-auto text-[11px] text-gray-500">{trials.length} trials · {clients.length} onboardings in view</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2">
        <Kpi value={String(k.requested)} label="Trials requested" detail={`${k.open} still open`} />
        <Kpi value={pct(k.conversion)} label="Conversion rate" detail={`${k.won} won of ${k.closed} closed`} />
        <Kpi value={usd(k.wonMrr)} label="Won MRR" detail={`${k.wonCount} accounts`} />
        <Kpi value={usd(k.lostMrr)} label="Lost / stalled MRR" detail={`${k.lost} lost · ${k.stalled} stalled`} />
        <Kpi value={usd(k.pipeline)} label="Open trial pipeline" detail={`${k.pipelineCount} trials`} />
        <Kpi value={pct(k.lateShare)} label="Trials that ran late" detail="past their trial period" tone={(k.lateShare ?? 0) > 0.3 ? 'amber' : undefined} />
        <Kpi value={String(o.live)} label="Onboardings live" detail={usd(o.liveMrr) + ' MRR'} />
        <Kpi value={pct(o.overdueShare)} label="Onboardings overdue" detail={`${o.overdue} of ${o.live} past their period`} tone={o.overdue ? 'red' : undefined} />
      </div>

      <div className="flex gap-1 border-b border-gray-200" role="tablist" aria-label="Analytics">
        {([['overview', 'Overview'], ['reps', 'Sales & IMPL reps'], ['products', 'Products'], ['delays', 'Delays & blockers'], ['explore', 'Explore']] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`px-3 py-2 text-xs border-b-2 -mb-px ${tab === key ? 'border-blue-600 text-blue-700 font-semibold' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>{label}</button>
        ))}
      </div>

      {tab === 'overview' && <Overview trials={trials} />}
      {tab === 'reps' && <Reps trials={trials} clients={clients} blockers={blockers} />}
      {tab === 'products' && <Products trials={trials} clients={clients} />}
      {tab === 'delays' && <Delays trials={trials} clients={clients} blockers={blockers} />}
      {tab === 'explore' && <Explore trials={trials} clients={clients} />}
    </div>
  )
}

function Overview({ trials }: { trials: AnalyticsTrial[] }) {
  const funnel = trialFunnel(trials)
  const top = funnel[0]?.count || 0
  const months = startedPerMonth(trials)
  const maxMonth = Math.max(1, ...months.map(m => m.started))
  const mrr = mrrBySize(trials)
  const maxMrr = Math.max(1, ...mrr.map(r => r.won + r.open + r.lost))
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Trial funnel</p><span className="text-[11px] text-gray-500">Share of requested trials reaching each step</span></div>
        <Bars rows={funnel.map(s => ({ key: s.label, label: s.label, value: s.count, max: top, right: <><b className="text-gray-900">{s.count}</b> {top ? pct(s.count / top) : '—'}</> }))} />
      </div>
      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Conversion by account size</p><span className="text-[11px] text-gray-500">Converted of closed trials</span></div>
        <Bars rows={conversionBy(trials, t => [t.company_size ?? 'Not set'], SIZES).map(r => ({ key: r.key, label: r.key, value: r.rate ?? 0, max: 1, right: <><b className="text-gray-900">{pct(r.rate)}</b> {r.won}/{r.closed} · {r.total} total</> }))} />
        <div className={`${head} border-t`}><p className="text-sm font-semibold text-gray-900">Trial MRR by account size</p>
          <span className="ml-auto flex gap-3 text-[11px] text-gray-500"><span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-blue-600" />Won</span><span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-emerald-500" />Open</span><span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-orange-500" />Lost / stalled</span></span></div>
        <div className="px-4 py-3 space-y-2">
          {mrr.map(r => (
            <div key={r.size} className="grid grid-cols-[minmax(110px,30%)_1fr_auto] items-center gap-3 text-xs">
              <span className="text-gray-800">{r.size}</span>
              <span className="flex h-2 rounded-full bg-gray-100 overflow-hidden">
                <span className="bg-blue-600" style={{ width: `${r.won / maxMrr * 100}%` }} /><span className="bg-emerald-500" style={{ width: `${r.open / maxMrr * 100}%` }} /><span className="bg-orange-500" style={{ width: `${r.lost / maxMrr * 100}%` }} />
              </span>
              <span className="text-right font-semibold text-gray-900 min-w-[90px]">{usd(r.won + r.open + r.lost)}</span>
            </div>
          ))}
        </div>
      </div>
      <ConversionCard title="Conversion by country" rows={conversionBy(trials, t => countries(t.country).length ? countries(t.country) : ['Not set'])} />
      <ConversionCard title="Conversion by sector" rows={conversionBy(trials, t => [t.industry ?? 'Not set'])} />
      <div className={`${card} xl:col-span-2`}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Trials started per month</p><span className="ml-auto flex gap-3 text-[11px] text-gray-500"><span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-blue-600" />Trials started</span><span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-emerald-500" />Of which converted</span></span></div>
        {months.length ? (
          <div className="flex items-end gap-6 h-44 px-6 py-3 overflow-x-auto">
            {months.map(m => (
              <div key={m.month} className="flex flex-col items-center gap-1 min-w-[56px]">
                <div className="flex items-end gap-1 h-32">
                  <span className="w-5 bg-blue-600 rounded-t" style={{ height: `${m.started / maxMonth * 100}%` }} title={`${m.started} started`} />
                  <span className="w-5 bg-emerald-500 rounded-t" style={{ height: `${m.converted / maxMonth * 100}%` }} title={`${m.converted} converted`} />
                </div>
                <span className="text-[10px] text-gray-500 whitespace-nowrap">{m.label}</span>
                <span className="text-[10px] text-gray-700">{m.started} · {m.converted}</span>
              </div>
            ))}
          </div>
        ) : <p className="px-4 py-6 text-xs text-gray-400">No trials with a start date in view.</p>}
      </div>
    </div>
  )
}

function RepTable({ title, note, rows, label }: { title: string; note: string; rows: ReturnType<typeof repRows>; label: string }) {
  const maxWon = Math.max(1, ...rows.map(r => r.wonMrr))
  return (
    <div className={card}>
      <div className={head}><p className="text-sm font-semibold text-gray-900">{title}</p><span className="text-[11px] text-gray-500">{note}</span></div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-gray-50"><tr><th className={th}>{label}</th><th className={`${th} text-right`}>Trials</th><th className={`${th} text-right`}>Conv.</th><th className={th}>Won MRR</th><th className={`${th} text-right`}>Pipeline</th><th className={`${th} text-right`}>Avg late</th><th className={`${th} text-right`}>Onboardings</th><th className={`${th} text-right`}>Onboarding MRR</th><th className={`${th} text-right`}>Overdue</th><th className={`${th} text-right`}>Blockers</th></tr></thead>
          <tbody className="divide-y divide-gray-50">
            {rows.map(r => (
              <tr key={r.key}>
                <td className="px-3 py-2 font-semibold text-gray-900">{r.key}</td>
                <td className="px-3 py-2 text-right">{r.trials}</td>
                <td className="px-3 py-2 text-right"><b>{pct(r.conversion)}</b> <span className="text-gray-500">{r.won}/{r.closed}</span></td>
                <td className="px-3 py-2 min-w-[180px]"><span className="flex items-center gap-2"><span className="flex-1 h-1.5 rounded-full bg-gray-100 overflow-hidden"><span className="block h-full bg-blue-600" style={{ width: `${r.wonMrr / maxWon * 100}%` }} /></span>{usd(r.wonMrr)}</span></td>
                <td className="px-3 py-2 text-right">{usd(r.pipeline)}</td>
                <td className="px-3 py-2 text-right">{r.avgLate.toFixed(1)}d</td>
                <td className="px-3 py-2 text-right">{r.onboardings}</td>
                <td className="px-3 py-2 text-right">{usd(r.onboardingMrr)}</td>
                <td className={`px-3 py-2 text-right ${r.overdue ? 'text-red-600 font-semibold' : ''}`}>{r.overdue}</td>
                <td className="px-3 py-2 text-right">{r.blockers}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={10} className="px-3 py-6 text-center text-gray-400">No data in view.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Reps({ trials, clients, blockers }: { trials: AnalyticsTrial[]; clients: AnalyticsClient[]; blockers: Blocker[] }) {
  const sales = repRows(trials, clients, blockers, a => a.sales_spoc ?? 'Not set')
  const impl = repRows(trials, clients, blockers, a => ownerOf(a))
  const team = SIZES.map(s => trials.filter(t => t.company_size === s).length)
  return (
    <div className="space-y-3">
      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Trials pushed by each sales rep, by account size</p>
          <span className="ml-auto flex gap-3 text-[11px] text-gray-500">{SIZES.map(s => <span key={s} className="flex items-center gap-1"><span className={`w-2 h-2 rounded-sm ${SIZE_COLOR[s]}`} />{s}</span>)}</span></div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>Sales rep</th>{SIZES.map(s => <th key={s} className={`${th} text-right`}>{s}</th>)}<th className={`${th} text-right`}>Total</th><th className={th}>Mix</th><th className={`${th} text-right`}>L + E share</th><th className={`${th} text-right`}>Trial MRR</th><th className={`${th} text-right`}>Avg MRR</th><th className={`${th} text-right`}>Conv.</th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {sales.map(r => (
                <tr key={r.key}>
                  <td className="px-3 py-2 font-semibold text-gray-900">{r.key}</td>
                  {SIZES.map(s => <td key={s} className="px-3 py-2 text-right">{r.bySize[s] || <span className="text-gray-300">0</span>}</td>)}
                  <td className="px-3 py-2 text-right font-semibold">{r.trials}</td>
                  <td className="px-3 py-2 min-w-[200px]"><span className="flex h-2 rounded-full overflow-hidden bg-gray-100">{SIZES.map(s => <span key={s} className={SIZE_COLOR[s]} style={{ width: `${r.trials ? r.bySize[s] / r.trials * 100 : 0}%` }} />)}</span></td>
                  <td className="px-3 py-2 text-right">{pct(r.trials ? (r.bySize.Large + r.bySize.Enterprise) / r.trials : null)}</td>
                  <td className="px-3 py-2 text-right">{usd(r.trialMrr)}</td>
                  <td className="px-3 py-2 text-right">{usd(r.trials ? r.trialMrr / r.trials : 0)}</td>
                  <td className="px-3 py-2 text-right"><b>{pct(r.conversion)}</b> <span className="text-gray-500">{r.won}/{r.closed}</span></td>
                </tr>
              ))}
              <tr className="bg-gray-50/60 font-semibold"><td className="px-3 py-2">Team</td>{team.map((n, i) => <td key={i} className="px-3 py-2 text-right">{n}</td>)}<td className="px-3 py-2 text-right">{trials.length}</td><td /><td className="px-3 py-2 text-right">{pct(trials.length ? (team[2] + team[3]) / trials.length : null)}</td><td className="px-3 py-2 text-right">{usd(trials.reduce((s, t) => s + Number(t.mrr_usd ?? 0), 0))}</td><td /><td className="px-3 py-2 text-right">{pct(trialKpis(trials).conversion)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <RepTable title="Sales reps" note="Sorted by conversion rate" rows={sales} label="Sales rep" />
      <RepTable title="Implementation reps" note="Trials they ran and onboardings they own" rows={impl} label="Impl rep" />
    </div>
  )
}

function Products({ trials, clients }: { trials: AnalyticsTrial[]; clients: AnalyticsClient[] }) {
  const rows = productRows(trials, clients)
  const maxTrials = Math.max(1, ...rows.map(r => r.trials))
  const counts = conversionByProductCount(trials)
  const reps = [...new Set(trials.map(t => t.sales_spoc ?? 'Not set'))].sort()
  const heat = (rep: string, product: string) => trials.filter(t => (t.sales_spoc ?? 'Not set') === rep && trialProducts(t).includes(product)).length
  const maxHeat = Math.max(1, ...reps.flatMap(r => rows.map(p => heat(r, p.product))))
  const STATUS = [['in_use', 'In use', 'bg-emerald-500'], ['shared', 'Shared', 'bg-blue-600'], ['configured', 'Configured', 'bg-amber-500'], ['to_build', 'To build', 'bg-orange-500']] as const
  return (
    <div className="space-y-3">
      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Product metrics</p><span className="text-[11px] text-gray-500">Trials count products from their modules and use cases; onboardings from their modules and phases</span></div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>Product</th><th className={th}>Trials using it</th><th className={`${th} text-right`}>% of trials</th><th className={`${th} text-right`}>Use cases</th><th className={`${th} text-right`}>Adoption</th><th className={`${th} text-right`}>Dropped</th><th className={`${th} text-right`}>Conv. when included</th><th className={`${th} text-right`}>Won MRR</th><th className={`${th} text-right`}>Open pipeline</th><th className={`${th} text-right`}>Onboardings</th><th className={`${th} text-right`}>Stores</th><th className={`${th} text-right`}>Onb. MRR</th><th className={`${th} text-right`}>Overdue</th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map(r => (
                <tr key={r.product}>
                  <td className="px-3 py-2 font-semibold text-gray-900 whitespace-nowrap">{r.product}</td>
                  <td className="px-3 py-2 min-w-[160px]"><span className="flex items-center gap-2"><span className="flex-1 h-1.5 rounded-full bg-gray-100 overflow-hidden"><span className="block h-full bg-blue-600" style={{ width: `${r.trials / maxTrials * 100}%` }} /></span>{r.trials}</span></td>
                  <td className="px-3 py-2 text-right">{pct(r.share)}</td><td className="px-3 py-2 text-right">{r.useCases}</td>
                  <td className="px-3 py-2 text-right font-semibold">{pct(r.adoption)}</td><td className="px-3 py-2 text-right">{r.dropped}</td>
                  <td className="px-3 py-2 text-right"><b>{pct(r.conversion)}</b> <span className="text-gray-500">{r.closed ? `${r.won}/${r.closed}` : ''}</span></td>
                  <td className="px-3 py-2 text-right">{usd(r.wonMrr)}</td><td className="px-3 py-2 text-right">{usd(r.pipeline)}</td>
                  <td className="px-3 py-2 text-right">{r.onboardings}</td><td className="px-3 py-2 text-right">{r.stores}</td><td className="px-3 py-2 text-right">{usd(r.onboardingMrr)}</td>
                  <td className={`px-3 py-2 text-right ${r.overdue ? 'text-red-600 font-semibold' : ''}`}>{r.overdue}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={13} className="px-3 py-6 text-center text-gray-400">No products in view. Products come from trial modules and use cases, and account modules and phases.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Use-case status by product</p><span className="ml-auto flex gap-3 text-[11px] text-gray-500">{STATUS.map(([, l, c]) => <span key={l} className="flex items-center gap-1"><span className={`w-2 h-2 rounded-sm ${c}`} />{l}</span>)}</span></div>
          <div className="px-4 py-3 space-y-2">
            {rows.filter(r => r.useCases).map(r => (
              <div key={r.product} className="grid grid-cols-[minmax(110px,30%)_1fr_auto] items-center gap-3 text-xs">
                <span className="truncate">{r.product}</span>
                <span className="flex h-2 rounded-full bg-gray-100 overflow-hidden">{STATUS.map(([k, , c]) => <span key={k} className={c} style={{ width: `${r.status[k] / r.useCases * 100}%` }} />)}</span>
                <span className="text-right text-gray-500 min-w-[90px]"><b className="text-gray-900">{r.useCases}</b> {pct(r.adoption)} in use</span>
              </div>
            ))}
            {!rows.some(r => r.useCases) && <p className="text-xs text-gray-400 py-3">No use cases recorded on trials in view.</p>}
          </div>
        </div>
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Conversion by number of products trialled</p><span className="text-[11px] text-gray-500">Converted of closed</span></div>
          <Bars rows={counts.map(r => ({ key: String(r.n), label: `${r.n} ${r.n === 1 ? 'product' : 'products'}`, value: r.rate ?? 0, max: 1, right: <><b className="text-gray-900">{pct(r.rate)}</b> {r.won}/{r.closed} · {r.trials} trials · avg {usd(r.avgMrr)}</> }))} />
        </div>
      </div>
      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Products pushed by each sales rep</p><span className="text-[11px] text-gray-500">Trials that include each product</span></div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>Sales rep</th>{rows.map(p => <th key={p.product} className={`${th} text-right`}>{p.product}</th>)}</tr></thead>
            <tbody>{reps.map(rep => <tr key={rep}><td className="px-3 py-2 font-semibold text-gray-900">{rep}</td>{rows.map(p => { const n = heat(rep, p.product); return <td key={p.product} className="px-3 py-2 text-right" style={{ background: n ? `rgba(37, 99, 235, ${0.12 + 0.5 * n / maxHeat})` : undefined }}>{n}</td> })}</tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

function Delays({ trials, clients, blockers }: { trials: AnalyticsTrial[]; clients: AnalyticsClient[]; blockers: Blocker[] }) {
  const trialDelays = trialMilestoneDelays(trials)
  const onbDelays = onboardingMarkerDelays(clients)
  const maxT = Math.max(1, ...trialDelays.map(d => d.avg))
  const maxO = Math.max(1, ...onbDelays.map(d => d.avg))
  const themes = blockerThemes(blockers)
  const maxTheme = Math.max(1, ...themes.map(t => t.total))
  const delayed = mostDelayed(trials, clients)
  const maxDelay = Math.max(1, ...delayed.map(d => d.days))
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Where trials get delayed</p><span className="text-[11px] text-gray-500">Average days late, when late · configured by Day 1, trained by Day 2, used by Day 3, closure call by the last day</span></div>
          <Bars color="bg-amber-500" rows={trialDelays.map(d => ({ key: d.label, label: d.label, value: d.avg, max: maxT, right: d.late ? <><b className="text-gray-900">{d.avg.toFixed(1)}d</b> {d.late}/{d.count} late</> : <>on time · {d.count}</> }))} />
        </div>
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Where onboardings get delayed</p><span className="text-[11px] text-gray-500">Against each account's or phase's plan</span></div>
          <Bars color="bg-amber-500" rows={onbDelays.map(d => ({ key: d.label, label: d.label, value: d.avg, max: maxO, right: d.late ? <><b className="text-gray-900">{d.avg.toFixed(1)}d</b> {d.late}/{d.count} late</> : <>on time · {d.count}</> }))} />
        </div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-start">
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Most-reported blockers</p><span className="text-[11px] text-gray-500">Grouped by theme from the blocker text</span>
            <span className="ml-auto flex gap-3 text-[11px] text-gray-500"><span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-blue-600" />Trials</span><span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-orange-500" />Onboardings</span></span></div>
          <div className="px-4 py-3 space-y-2">
            {themes.map(t => (
              <div key={t.theme} className="grid grid-cols-[minmax(150px,35%)_1fr_auto] items-center gap-3 text-xs">
                <span className="truncate">{t.theme}</span>
                <span className="flex h-2 rounded-full bg-gray-100 overflow-hidden"><span className="bg-blue-600" style={{ width: `${t.trials / maxTheme * 100}%` }} /><span className="bg-orange-500" style={{ width: `${t.onboardings / maxTheme * 100}%` }} /></span>
                <span className="text-right text-gray-500 min-w-[60px]"><b className="text-gray-900">{t.total}</b> {pct(blockers.length ? t.total / blockers.length : null)}</span>
              </div>
            ))}
            {!themes.length && <p className="text-xs text-gray-400 py-3">No blockers posted for accounts in view.</p>}
          </div>
          <div className={`${head} border-t`}><p className="text-sm font-semibold text-gray-900">Latest blockers</p></div>
          <ul className="px-3 py-2 space-y-1.5 max-h-[28rem] overflow-y-auto">
            {blockers.slice(0, 25).map((b, i) => (
              <li key={i} className="rounded-lg border-l-2 border-red-500 bg-white px-3 py-1.5 shadow-sm">
                <p className="text-xs"><Link href={b.kind === 'trial' ? `/trial/${b.accountId}` : `/clients/${b.accountId}`} className="font-semibold text-gray-900 hover:underline">{b.accountName}</Link>
                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-gray-100 text-[10px] text-gray-600">{blockerTheme(b.content)}</span>
                  <span className="ml-1.5 text-gray-500">{b.kind === 'trial' ? 'Trial' : 'Onboarding'} · {b.author ?? 'Someone'} · {format(parseISO(b.at), 'd MMM')}</span></p>
                <p className="text-xs text-red-800 mt-0.5">{b.content}</p>
              </li>
            ))}
            {!blockers.length && <li className="text-xs text-gray-400 py-3">No blockers yet. Use Post as blocker on a note to raise one.</li>}
          </ul>
        </div>
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Most delayed accounts</p><span className="text-[11px] text-gray-500">Total days late across milestones</span></div>
          <Bars color="bg-amber-500" rows={delayed.map(d => ({ key: d.id, label: <Link href={d.href} className="hover:underline"><b className="text-gray-900">{d.name}</b> <span className="text-gray-500">{d.kind}</span></Link>, value: d.days, max: maxDelay, right: <b className="text-gray-900">{d.days}d</b> }))} empty="Nothing running late." />
        </div>
      </div>
      <p className="text-[11px] text-gray-500">Blocker themes are matched from the words in each blocker note ({BLOCKER_THEMES.map(t => t.theme).join(', ')}), so unusual wording can land in "Other".</p>
    </div>
  )
}

function Explore({ trials, clients }: { trials: AnalyticsTrial[]; clients: AnalyticsClient[] }) {
  const [dataset, setDataset] = useState<Dataset>('trials')
  const [rowKey, setRowKey] = useState('sales')
  const [colKey, setColKey] = useState('size')
  const [measure, setMeasure] = useState<'count' | 'mrr'>('count')
  const [picked, setPicked] = useState<{ r: string; c: string } | null>(null)
  const rowDim = DIMENSIONS.find(d => d.key === rowKey)!
  const colDim = DIMENSIONS.find(d => d.key === colKey)!
  const items: (AnalyticsTrial | AnalyticsClient)[] = dataset === 'trials' ? trials : clients
  const of = (dim: typeof rowDim) => (x: AnalyticsTrial | AnalyticsClient) => dataset === 'trials' ? dim.trial(x as AnalyticsTrial) : dim.client(x as AnalyticsClient)
  const p = pivot(items, of(rowDim), of(colDim), measure)
  const fmt = (n: number) => (measure === 'mrr' ? usd(n) : String(n))
  const max = Math.max(1, ...p.rows.flatMap(r => p.cols.map(c => p.value(p.cell(r, c)))))
  const list = picked ? p.cell(picked.r, picked.c) : []
  const status = (x: AnalyticsTrial | AnalyticsClient) => dataset === 'trials' ? OUTCOME_LABEL[outcomeOf(x as AnalyticsTrial)] : STAGE_LABEL[accountStage(x as AnalyticsClient)]
  function csv() {
    downloadCsv(`analytics-${dataset}-${rowKey}-by-${colKey}.csv`, [`${rowDim.label} \\ ${colDim.label}`, ...p.cols, 'Total'], [
      ...p.rows.map(r => [r, ...p.cols.map(c => String(p.value(p.cell(r, c)))), String(p.value(items.filter(x => of(rowDim)(x).includes(r))))]),
    ])
  }
  return (
    <div className={card}>
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-gray-100 text-xs">
        <p className="text-sm font-semibold text-gray-900 mr-1">Explore</p>
        <div className="flex rounded-lg bg-gray-100 p-0.5">{(['trials', 'onboardings'] as const).map(d => <button key={d} type="button" aria-pressed={dataset === d} onClick={() => { setDataset(d); setPicked(null) }} className={`px-2.5 py-1 rounded-md ${dataset === d ? 'bg-white font-semibold shadow-sm' : 'text-gray-600'}`}>{d === 'trials' ? 'Trials' : 'Onboardings'}</button>)}</div>
        <span className="text-gray-500">Rows</span><Select value={rowKey} onChange={e => { setRowKey(e.target.value); setPicked(null) }} className="border border-gray-200 rounded-lg px-2 py-1 bg-white">{DIMENSIONS.map(d => <option key={d.key} value={d.key}>{d.label}</option>)}</Select>
        <span className="text-gray-500">Columns</span><Select value={colKey} onChange={e => { setColKey(e.target.value); setPicked(null) }} className="border border-gray-200 rounded-lg px-2 py-1 bg-white">{DIMENSIONS.map(d => <option key={d.key} value={d.key}>{d.label}</option>)}</Select>
        <span className="text-gray-500">Show</span><Select value={measure} onChange={e => setMeasure(e.target.value as 'count' | 'mrr')} className="border border-gray-200 rounded-lg px-2 py-1 bg-white"><option value="count">{dataset === 'trials' ? 'Trials' : 'Onboardings'}</option><option value="mrr">MRR</option></Select>
        <button type="button" onClick={csv} className="ml-auto font-medium text-gray-700 hover:text-gray-900">Download CSV</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-gray-50"><tr><th className={th}>{rowDim.label} ↓ · {colDim.label} →</th>{p.cols.map(c => <th key={c} className={`${th} text-right`}>{c}</th>)}<th className={`${th} text-right`}>Total</th></tr></thead>
          <tbody>
            {p.rows.map(r => (
              <tr key={r} className="border-t border-gray-50">
                <td className="px-3 py-2 font-semibold text-gray-900">{r}</td>
                {p.cols.map(c => { const v = p.value(p.cell(r, c)); const on = picked?.r === r && picked?.c === c; return (
                  <td key={c} className="p-0 text-right"><button type="button" disabled={!v} onClick={() => setPicked(on ? null : { r, c })} className={`w-full px-3 py-2 text-right ${on ? 'ring-2 ring-inset ring-gray-900' : ''}`} style={{ background: v ? `rgba(37, 99, 235, ${0.1 + 0.45 * v / max})` : undefined }}>{v ? fmt(v) : '—'}</button></td>
                ) })}
                <td className="px-3 py-2 text-right font-semibold">{fmt(p.value(items.filter(x => of(rowDim)(x).includes(r))))}</td>
              </tr>
            ))}
            <tr className="border-t border-gray-200 font-semibold"><td className="px-3 py-2">Total</td>{p.cols.map(c => <td key={c} className="px-3 py-2 text-right">{fmt(p.value(items.filter(x => of(colDim)(x).includes(c))))}</td>)}<td className="px-3 py-2 text-right">{fmt(p.value(items))}</td></tr>
          </tbody>
        </table>
      </div>
      {picked && (
        <div className="border-t border-gray-200">
          <div className="flex items-center px-4 py-2"><p className="text-sm font-semibold text-gray-900">{list.length} {dataset} · {picked.r} · {picked.c}</p><button type="button" onClick={() => setPicked(null)} className="ml-auto text-xs text-gray-600">Close</button></div>
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>Account</th><th className={th}>Sales</th><th className={th}>Impl</th><th className={th}>Size</th><th className={`${th} text-right`}>MRR</th><th className={th}>Products</th><th className={th}>Status</th></tr></thead>
            <tbody>
              {list.map(x => (
                <tr key={x.id} className="border-t border-gray-50">
                  <td className="px-3 py-2"><Link href={dataset === 'trials' ? `/trial/${x.id}` : `/clients/${x.id}`} className="font-semibold text-blue-700 hover:underline">{x.name}</Link> <span className="text-gray-500">{x.country}</span></td>
                  <td className="px-3 py-2">{x.sales_spoc ?? '—'}</td><td className="px-3 py-2">{ownerOf(x)}</td>
                  <td className="px-3 py-2">{dataset === 'trials' ? (x as AnalyticsTrial).company_size ?? '—' : (x as AnalyticsClient).ticket_size ?? '—'}</td>
                  <td className="px-3 py-2 text-right">{x.mrr_usd != null ? usd(Number(x.mrr_usd)) : '—'}</td>
                  <td className="px-3 py-2">{(dataset === 'trials' ? trialProducts(x as AnalyticsTrial) : clientProducts(x as AnalyticsClient)).map(m => <span key={m} className="mr-1 inline-block px-1.5 py-0.5 rounded bg-gray-100 text-[10px]">{m}</span>)}</td>
                  <td className="px-3 py-2">{status(x)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="px-4 py-2 text-[11px] text-gray-500 border-t border-gray-50">The filters above apply here too. An account with several products, countries or phases is counted under each, so columns can add up to more than the total.</p>
    </div>
  )
}
