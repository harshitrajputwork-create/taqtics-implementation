'use client'

import { useHandoverDialog } from '../HandoverDialog'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { STAGE_COLOR, STAGE_LABEL, markerMap, phaseAsPlan, phaseStage } from '@/lib/implementations'
import { todayIso } from '@/lib/utils'
import OnboardingPlan from './OnboardingPlan'
import { accountTarget, type MarkerTarget } from '../MarkerBoxes'
import { setMarkerAction } from '../account-actions'
import type { Client, ClientMarker, ClientPhase } from '@/lib/types'

const days = (a: string, b: string) => differenceInCalendarDays(parseISO(b), parseISO(a))
const short = (d: string) => format(parseISO(d), 'd MMM')

export function phaseTarget(client: Client, phase: ClientPhase, phaseMarkers: ClientMarker[]): MarkerTarget {
  const plan = phaseAsPlan(phase, phaseMarkers)
  return { clientId: client.id, phaseId: phase.id, name: `${client.name} · ${phase.name}`, plan, markers: plan.markers }
}

/** Phases against their planned windows: when each was planned, when it actually ran, and where it stands. */
function RolloutChart({ client, phases, phaseMarkers }: { client: Client; phases: ClientPhase[]; phaseMarkers: Record<string, ClientMarker[]> }) {
  const today = todayIso()
  const rows = phases.map(p => {
    const plan = phaseAsPlan(p, phaseMarkers[p.id] ?? [])
    const plannedStart = p.tentative_start ?? p.actual_start
    const plannedEnd = plannedStart ? format(addDays(parseISO(plannedStart), p.onboarding_period_days - 1), 'yyyy-MM-dd') : null
    const handed = markerMap(plan.markers).onboarded?.done_on ?? null
    const actualEnd = p.actual_start ? (handed ?? (p.actual_start <= today ? today : null)) : null
    return { p, stage: phaseStage(p, phaseMarkers[p.id] ?? []), plannedStart, plannedEnd, actualEnd, handed }
  })
  const dates = [today, ...rows.flatMap(r => [r.plannedStart, r.plannedEnd, r.p.actual_start, r.actualEnd])].filter(Boolean) as string[]
  if (dates.length < 2) return <p className="px-4 py-6 text-xs text-gray-400">Set each phase's dates in Edit details to see the roll-out.</p>
  const from = dates.reduce((a, b) => (a < b ? a : b))
  const to = format(addDays(parseISO(dates.reduce((a, b) => (a > b ? a : b))), 3), 'yyyy-MM-dd')
  const span = Math.max(1, days(from, to))
  const pos = (d: string) => `${Math.min(100, Math.max(0, days(from, d) / span * 100))}%`
  const width = (a: string, b: string) => `${Math.max(1, Math.min(100, (days(a, b) + 1) / span * 100))}%`
  const ticks = Array.from({ length: 8 }, (_, i) => format(addDays(parseISO(from), Math.round(span * i / 7)), 'yyyy-MM-dd'))
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-xs">
        <thead>
          <tr className="text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500">
            <th className="pl-4 py-2 w-[180px]">Phase</th><th className="px-2 w-[150px]">Planned</th><th className="px-2 w-[110px]">Actual</th><th className="px-2 w-[120px]" />
            <th className="pr-4"><div className="relative h-4">{ticks.map(t => <span key={t} className="absolute -translate-x-1/2 font-normal normal-case tracking-normal text-gray-400" style={{ left: pos(t) }}>{short(t)}</span>)}</div></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const delay = r.p.tentative_start && r.p.actual_start ? days(r.p.tentative_start, r.p.actual_start) : null
            return (
              <tr key={r.p.id} className="border-t border-gray-50">
                <td className="pl-4 py-2"><span className="block font-semibold text-gray-900">{r.p.name}</span><span className="block text-[11px] text-gray-500 truncate max-w-[170px]">{r.p.scope_label ?? ''}</span></td>
                <td className="px-2 text-gray-600 whitespace-nowrap">{r.plannedStart && r.plannedEnd ? `${short(r.plannedStart)} – ${short(r.plannedEnd)}` : '—'}</td>
                <td className="px-2 text-gray-600 whitespace-nowrap">{r.p.actual_start ? `${short(r.p.actual_start)} – ${r.handed ? short(r.handed) : '…'}` : '—'}</td>
                <td className="px-2 whitespace-nowrap">
                  {delay !== null && delay !== 0 && <span className={`mr-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${delay > 0 ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>{delay > 0 ? '+' : ''}{delay}d</span>}
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${STAGE_COLOR[r.stage]}`}>{STAGE_LABEL[r.stage]}</span>
                </td>
                <td className="pr-4">
                  <div className="relative h-4">
                    {r.plannedStart && r.plannedEnd && <span className="absolute top-0.5 h-3 rounded-full bg-gray-100" style={{ left: pos(r.plannedStart), width: width(r.plannedStart, r.plannedEnd) }} />}
                    {r.p.actual_start && r.actualEnd && <span className={`absolute top-1 h-2 rounded-full ${r.handed ? 'bg-green-700' : r.stage === 'overdue' ? 'bg-red-400' : 'bg-blue-600'}`} style={{ left: pos(r.p.actual_start), width: width(r.p.actual_start, r.actualEnd) }} />}
                    <span className="absolute -top-1 bottom-[-4px] w-px bg-blue-600" style={{ left: pos(today) }} aria-hidden="true" />
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center justify-center gap-4 px-4 py-2 text-[11px] text-gray-500 border-t border-gray-50">
        <span className="flex items-center gap-1"><span className="w-3 h-2 rounded-full bg-gray-100" />Planned window</span>
        <span className="flex items-center gap-1"><span className="w-3 h-2 rounded-full bg-blue-600" />Actual, in progress</span>
        <span className="flex items-center gap-1"><span className="w-3 h-2 rounded-full bg-green-700" />Actual, onboarded</span>
        <span className="flex items-center gap-1"><span className="w-3 h-2 rounded-full bg-red-400" />Running past plan</span>
      </div>
    </div>
  )
}

/** The account's single handover to Customer Success, open once every phase is onboarded. */
function AccountHandover({ client, phases, phaseMarkers, canEdit }: { client: Client; phases: ClientPhase[]; phaseMarkers: Record<string, ClientMarker[]>; canEdit: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const handed = markerMap(client.markers).handed_over
  const open = phases.filter(p => !markerMap(phaseMarkers[p.id]).onboarded).length
  const handover = useHandoverDialog(client.name, client.csm_name)
  function save(done: boolean, date: string | null, csm: string | null) {
    setError(null)
    start(async () => { const r = await setMarkerAction(client.id, 'handed_over', done, date, null, csm); if (r.error) setError(r.error); else router.refresh() })
  }
  function toggle() {
    if (handed) save(false, null, null)
    else handover.ask((csm, date) => save(true, date, csm))
  }
  if (handed || client.is_handed_over) return (
    <span className="text-[11px] font-medium text-green-700">Handed over{handed ? ` ${short(handed.done_on)}` : ''}
      {handed && canEdit && <button type="button" onClick={toggle} disabled={pending} className="ml-1.5 text-gray-500 hover:underline">Undo</button>}
      {error && <span role="alert" className="ml-1.5 text-red-600">{error}</span>}
    </span>
  )
  return (
    <span className="flex items-center gap-2 text-[11px]">
      {open > 0 && <span className="text-gray-500">{open} of {phases.length} phases still onboarding</span>}
      {canEdit && <button type="button" onClick={toggle} disabled={pending || open > 0} className="px-2 py-0.5 rounded-md border border-gray-200 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40">Hand over to CSM</button>}
      {error && <span role="alert" className="text-red-600">{error}</span>}
      {handover.dialog}
    </span>
  )
}

/** The plan: the account's nine markers, or for a phased account the roll-out and a plan per phase. */
export default function PlanSection({ client, phases, phaseMarkers, canEdit }: { client: Client; phases: ClientPhase[]; phaseMarkers: Record<string, ClientMarker[]>; canEdit: boolean }) {
  const [tab, setTab] = useState<string>('overall')
  if (!phases.length) return <OnboardingPlan target={accountTarget(client)} canEdit={canEdit} />
  const active = phases.find(p => p.id === tab)
  const onboarded = phases.filter(p => markerMap(phaseMarkers[p.id]).onboarded).length
  return (
    <div id="plan" className="bg-white border border-gray-200 rounded-xl overflow-hidden scroll-mt-24">
      <div className="flex flex-wrap items-center gap-x-1 px-2 border-b border-gray-100" role="tablist" aria-label="Plan">
        {[{ id: 'overall', name: 'Overall roll-out' }, ...phases].map(p => (
          <button key={p.id} type="button" role="tab" aria-selected={tab === p.id} onClick={() => setTab(p.id)}
            className={`px-2.5 py-2 text-xs border-b-2 -mb-px ${tab === p.id ? 'border-blue-600 text-gray-900 font-semibold' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>{p.name}</button>
        ))}
        <span className="ml-auto pr-2 flex items-center gap-3 text-[11px] text-gray-500">{onboarded} of {phases.length} phases onboarded<AccountHandover client={client} phases={phases} phaseMarkers={phaseMarkers} canEdit={canEdit} /></span>
      </div>
      {active
        ? <OnboardingPlan key={active.id} bare target={phaseTarget(client, active, phaseMarkers[active.id] ?? [])} canEdit={canEdit} heading={`${active.name} · ${active.onboarding_period_days}-day plan`} extra={active.owner ? `SPOC ${active.owner.full_name ?? active.owner.email}` : undefined} />
        : <RolloutChart client={client} phases={phases} phaseMarkers={phaseMarkers} />}
    </div>
  )
}
