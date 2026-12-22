'use client'

import { useMemo, useState } from 'react'
import { churnSummary, monthOf, type CsmAccount } from '@/lib/csm'
import { COHORT_CHECKPOINTS, churnCounts, MOVEMENT_KINDS, MOVEMENT_LABEL, cohorts, movement, retention, savePlanSummary, type MovementKind, type MovementMonth, type Unit } from '@/lib/csm-churn'
import { OutcomeBadge } from './SavePlans'
import { Bars, Kpi, card, chip, day, head, mon, plural, th } from './ui'

// Validated with the dataviz palette checks in this order (lightness, chroma, colour-blind and normal-vision separation, contrast).
const COLOR: Record<MovementKind, string> = { back: '#db2777', new: '#2563eb', growth: '#0d9488', shrink: '#d97706', churned: '#7c3aed' }
const GAINS: MovementKind[] = ['back', 'new', 'growth']
const LOSSES: MovementKind[] = ['shrink', 'churned']
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 100)}%`)
const n0 = (n: number) => n.toLocaleString('en-IN')

function MovementChart({ rows, unit }: { rows: MovementMonth[]; unit: Unit }) {
  const W = 720, H = 220, top = 12, bottom = 24, left = 8, right = 8
  const up = Math.max(1, ...rows.map(r => r.back + r.new + r.growth))
  const down = Math.max(1, ...rows.map(r => r.shrink + r.churned))
  const scale = (H - top - bottom) / (up + down)
  const zero = top + up * scale
  const slot = (W - left - right) / rows.length
  const bar = Math.min(28, slot * 0.55)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Billed ${unit} gained and lost each month`}>
      <line x1={left} x2={W - right} y1={zero} y2={zero} stroke="#d1d5db" />
      {rows.map((r, i) => {
        const x = left + i * slot + (slot - bar) / 2
        let yUp = zero, yDown = zero
        return (
          <g key={r.month}>
            {GAINS.map(k => {
              const h = r[k] * scale
              if (!h) return null
              yUp -= h
              return <rect key={k} x={x} y={yUp + 1} width={bar} height={Math.max(1, h - 2)} rx={2} fill={COLOR[k]}><title>{`${mon(r.month)} · ${MOVEMENT_LABEL[k]}: +${n0(r[k])} ${unit}${r.names[k].length ? ` (${r.names[k].slice(0, 5).map(x => x.name).join(', ')}${r.names[k].length > 5 ? ` and ${r.names[k].length - 5} more` : ''})` : ''}`}</title></rect>
            })}
            {LOSSES.map(k => {
              const h = r[k] * scale
              if (!h) return null
              const y = yDown
              yDown += h
              return <rect key={k} x={x} y={y + 1} width={bar} height={Math.max(1, h - 2)} rx={2} fill={COLOR[k]}><title>{`${mon(r.month)} · ${MOVEMENT_LABEL[k]}: -${n0(r[k])} ${unit}${r.names[k].length ? ` (${r.names[k].slice(0, 5).map(x => x.name).join(', ')}${r.names[k].length > 5 ? ` and ${r.names[k].length - 5} more` : ''})` : ''}`}</title></rect>
            })}
            <text x={x + bar / 2} y={H - 6} textAnchor="middle" fontSize="13" fill="#6b7280">{mon(r.month)}</text>
          </g>
        )
      })}
    </svg>
  )
}

export default function ChurnView({ accounts, today }: { accounts: CsmAccount[]; today: string }) {
  const [unit, setUnit] = useState<Unit>('stores')
  const [showNumbers, setShowNumbers] = useState(false)
  const thisMonth = monthOf(today)
  const moves = useMemo(() => movement(accounts, thisMonth, unit), [accounts, thisMonth, unit])
  const kept = useMemo(() => retention(accounts, thisMonth, unit), [accounts, thisMonth, unit])
  const groups = useMemo(() => cohorts(accounts, thisMonth), [accounts, thisMonth])
  const plans = savePlanSummary(accounts, today)
  const churn = churnSummary(accounts)
  const churned = accounts.filter(a => a.status === 'churned')
  const counts = churnCounts(accounts, thisMonth)
  const lost12 = moves.reduce((s, r) => s + r.churned, 0)
  const undated = churned.filter(a => !a.churnDate).length
  const notCountedNow = moves.at(-1)?.notCounted ?? []
  const Unit = unit === 'stores' ? 'Stores' : 'Users'

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-gray-600">Measured in</p>
        <div className="flex rounded-lg bg-gray-100 p-0.5" role="group" aria-label="Measure in">
          {(['stores', 'users'] as const).map(u => <button key={u} type="button" aria-pressed={unit === u} onClick={() => setUnit(u)} className={chip(unit === u)}>{u === 'stores' ? 'Stores' : 'Users'}</button>)}
        </div>
        <p className="text-[11px] text-gray-500">Rates are missing on most billing lines, so churn is measured in billed {unit}, not revenue.</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
        <Kpi value={String(counts.current)} label="Churned accounts" detail={`${counts.last12} left in the last 12 months${counts.cameBack ? ` · ${counts.cameBack} came back` : ''}`} />
        <Kpi value={pct(kept.gross)} label={`${Unit} kept since ${mon(kept.from)}`} detail={`Of ${n0(kept.start)} billed then, not counting growth`} />
        <Kpi value={pct(kept.net)} label={`${Unit} now vs ${mon(kept.from)}`} detail="Growth included" />
        <Kpi value={n0(lost12)} label={`${Unit} lost to churn`} detail="Last 12 months" />
        <Kpi value={`${churn.withReason} of ${churned.length}`} label="Churned with a reason entered" />
        <Kpi value={plans.saved + plans.lost ? `${plans.saved} of ${plans.saved + plans.lost}` : '—'} label="Save plans that kept the client" detail={`${plans.open.length} still open`} />
      </div>

      <div className={card}>
        <div className={head}>
          <p className="text-sm font-semibold text-gray-900">Billed {unit} gained and lost each month</p>
          <span className="text-[11px] text-gray-500">Hover a bar for the accounts behind it</span>
          <button type="button" onClick={() => setShowNumbers(v => !v)} className="ml-auto text-[11px] text-blue-700 hover:underline">{showNumbers ? 'Hide numbers' : 'Show numbers'}</button>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-3 text-[11px] text-gray-700">
          {MOVEMENT_KINDS.map(k => <span key={k} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR[k] }} />{MOVEMENT_LABEL[k]}</span>)}
        </div>
        <div className="px-4 py-2"><MovementChart rows={moves} unit={unit} /></div>
        {showNumbers && <div className="overflow-x-auto border-t border-gray-100">
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>Month</th><th className={`${th} text-right`}>Start</th>{MOVEMENT_KINDS.map(k => <th key={k} className={`${th} text-right`}>{MOVEMENT_LABEL[k]}</th>)}<th className={`${th} text-right`}>End</th></tr></thead>
            <tbody>{moves.map(r => (
              <tr key={r.month} className="border-t border-gray-100">
                <td className="px-3 py-1.5 text-gray-800">{mon(r.month)}</td><td className="px-3 py-1.5 text-right">{n0(r.start)}</td>
                {MOVEMENT_KINDS.map(k => <td key={k} className="px-3 py-1.5 text-right text-gray-700">{r[k] ? `${GAINS.includes(k) ? '+' : '-'}${n0(r[k])}` : '—'}</td>)}
                <td className="px-3 py-1.5 text-right font-medium text-gray-900">{n0(r.end)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>}
        <p className="border-t border-gray-100 px-4 py-2 text-[11px] text-gray-500">
          Only counts that were entered: each month compares accounts counted in both that month and the one before.
          {notCountedNow.length > 0 && ` Not counted for ${mon(thisMonth)} or ${mon(moves.at(-2)?.month ?? thisMonth)}, so left out: ${notCountedNow.slice(0, 6).join(', ')}${notCountedNow.length > 6 ? ` and ${notCountedNow.length - 6} more` : ''}.`}
          {kept.excluded.length > 0 && ` "Kept" leaves out ${plural(kept.excluded.length, 'account')} not counted for ${mon(thisMonth)}.`}
          {undated > 0 && ` ${plural(undated, 'churned account')} ${undated === 1 ? 'has' : 'have'} no churn date entered, so ${undated === 1 ? 'it shows' : 'they show'} as churned the month after the last count.`}
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Still billing, by when they started</p><span className="text-[11px] text-gray-500">Share of accounts still billing after each period</span></div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-50"><tr><th className={th}>Started</th><th className={`${th} text-right`}>Accounts</th><th className={`${th} text-right`}>Live now</th>{COHORT_CHECKPOINTS.map(m => <th key={m} className={`${th} text-right`}>{m} months</th>)}</tr></thead>
              <tbody>{groups.map(c => (
                <tr key={c.key} className="border-t border-gray-100">
                  <td className="px-3 py-1.5 text-gray-800">{c.label}</td>
                  <td className="px-3 py-1.5 text-right">{c.accounts}</td>
                  <td className="px-3 py-1.5 text-right">{pct(c.liveNow / c.accounts)}</td>
                  {c.at.map(p => <td key={p.months} className="px-3 py-1.5 text-right text-gray-700" title={p.eligible ? `${p.kept} of ${p.eligible} accounts old enough` : 'Not old enough yet'}>{c.key === 'before' || !p.eligible ? '—' : pct(p.kept / p.eligible)}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="border-t border-gray-100 px-4 py-2 text-[11px] text-gray-500">Started = the go-live date when entered, otherwise the month of the first count. The sheet&apos;s counts begin in Dec 2023, so for accounts already billing then only &quot;Live now&quot; is shown.</p>
        </div>

        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Why accounts left</p><span className="text-[11px] text-gray-500">Accounts, and their last billed count</span></div>
          <Bars color="bg-gray-500" rows={churn.byReason.map(r => ({ key: r.key, label: r.key === 'Not given' ? 'Reason not entered' : r.key, value: r.count, max: churn.byReason[0]?.count ?? 0, right: <><b className="text-gray-900">{r.count}</b> · {n0(r.stores)} {unit === 'stores' ? 'stores' : 'billed'}</> }))} empty="No churned accounts." />
          {churned.length > churn.withReason && <p className="border-t border-gray-100 px-4 py-2 text-[11px] text-gray-500">Add the reason under the account&apos;s Edit details.</p>}
        </div>
      </div>

      <div>
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Save plans</p><span className="text-[11px] text-gray-500">Start one from an account&apos;s details. {plans.late ? `${plans.late} past their due date.` : ''}</span></div>
          <div className="max-h-80 overflow-auto divide-y divide-gray-100">
            {plans.plans.length ? [...plans.open, ...plans.plans.filter(p => p.outcome !== 'open')].map(p => (
              <div key={p.id} className="px-4 py-2 text-xs">
                <p className="flex flex-wrap items-center gap-2"><OutcomeBadge outcome={p.outcome} /><b className="font-medium text-gray-900">{p.accountName}</b><span className="text-gray-500">{p.owner} · opened {day(p.opened_on)}{p.due_on && p.outcome === 'open' ? ` · due ${day(p.due_on)}` : ''}</span></p>
                <p className="mt-0.5 text-gray-700">{p.plan}</p>
                {p.outcome_note && <p className="text-[11px] text-gray-500">{p.outcome_note}</p>}
              </div>
            )) : <p className="px-4 py-6 text-xs text-gray-400">No save plans yet. Start one from an account&apos;s details.</p>}
          </div>
        </div>
      </div>
    </div>
  )
}
