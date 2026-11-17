'use client'

import { format, parseISO } from 'date-fns'
import { formatUsd } from '@/lib/trials'
import { STAGE_COLOR, STAGE_LABEL, daysLeft, formatShort, markerMap, onboardingDay, phaseAsPlan, phaseStage } from '@/lib/implementations'
import MarkerBoxes from './MarkerBoxes'
import type { Client, ClientMarker, ClientPhase } from '@/lib/types'

/** One table row per phase, in the same columns as the account rows of the list. */
export default function PhaseRows({ client, phases, phaseMarkers, canEdit, onRemove }: {
  client: Client
  phases: ClientPhase[]
  phaseMarkers: Record<string, ClientMarker[]>
  canEdit: boolean
  onRemove?: (phase: ClientPhase) => void
}) {
  return (
    <>
      {phases.map(p => {
        const plan = phaseAsPlan(p, phaseMarkers[p.id] ?? [])
        const stage = phaseStage(p, phaseMarkers[p.id] ?? [])
        const paid = markerMap(plan.markers).paid
        const day = onboardingDay(plan)
        const left = daysLeft(plan)
        const running = ['in_progress', 'ending_soon', 'overdue'].includes(stage)
        const start = p.actual_start ?? p.tentative_start
        return (
          <tr key={p.id} className="bg-slate-50/70 text-sm">
            <td className="pl-2.5 py-2 border-l-2 border-blue-500" />
            <td className="px-2.5 py-2 min-w-[170px]">
              <span className="block font-medium text-gray-900">{p.name}</span>
              <span className="block text-xs text-gray-500">{p.scope_label ?? ''}</span>
              <span className="block text-[11px] text-blue-700 truncate max-w-[220px]">{[p.additional_stores ? `${p.additional_stores} stores` : null, ...p.modules].filter(Boolean).join(' · ')}</span>
            </td>
            <td className="px-2.5 py-2 text-gray-500">{client.country ?? '—'}</td>
            <td className="px-2.5 py-2 text-right text-gray-700">{p.additional_stores ?? '—'}</td>
            <td className="px-2.5 py-2 whitespace-nowrap text-gray-700">{formatUsd(p.mrr_usd) ?? '—'}</td>
            <td className="px-2.5 py-2 whitespace-nowrap text-gray-500">{paid ? formatShort(paid.done_on) : '—'}</td>
            <td className="px-2.5 py-2 whitespace-nowrap text-gray-700">{p.onboarding_period_days} days</td>
            <td className="px-2.5 py-2 whitespace-nowrap text-gray-700">{start ? formatShort(start) : <span className="text-gray-400">Not set</span>}</td>
            <td className="px-2.5 py-2">
              {running && day !== null
                ? <span className="flex items-center gap-2 min-w-[120px]"><span className="h-1.5 w-12 rounded-full bg-gray-200 overflow-hidden shrink-0"><span className={`block h-full rounded-full ${stage === 'overdue' ? 'bg-red-600' : 'bg-blue-600'}`} style={{ width: `${Math.min(100, Math.max(6, Math.round(day / p.onboarding_period_days * 100)))}%` }} /></span><span className="text-xs text-gray-600 whitespace-nowrap">Day {day}/{p.onboarding_period_days}</span></span>
                : stage === 'onboarded' ? <span className="flex items-center gap-2"><span className="h-1.5 w-12 rounded-full bg-green-700" /><span className="text-xs text-gray-600">Done</span></span>
                : start ? <span className="text-xs text-gray-500 whitespace-nowrap">Starts {formatShort(start)}</span> : <span className="text-gray-400">—</span>}
            </td>
            <td className="px-2.5 py-2 whitespace-nowrap">{running && left !== null ? (left < 0 ? <span className="font-semibold text-red-600">{-left} days over</span> : <span className="font-semibold text-gray-900">{left} days</span>) : <span className="text-gray-400">—</span>}</td>
            <td className="px-2.5 py-2"><MarkerBoxes target={{ clientId: client.id, phaseId: p.id, name: `${client.name} · ${p.name}`, plan, markers: plan.markers }} canEdit={canEdit} /></td>
            <td className="px-2.5 py-2 whitespace-nowrap">{p.go_live_date ? format(parseISO(p.go_live_date), 'd MMM') : <span className="text-gray-400">Set date</span>}</td>
            <td className="px-2.5 py-2"><span className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${stage === 'scheduled' ? 'bg-sky-50 text-sky-700' : STAGE_COLOR[stage]}`}>{STAGE_LABEL[stage]}</span>{stage === 'scheduled' && !paid && <span className="block text-[10px] text-amber-700 mt-0.5">payment pending</span>}</td>
            <td className="px-2.5 py-2 whitespace-nowrap text-gray-500">{client.sales_spoc ?? '—'}</td>
            <td className="px-2.5 py-2 whitespace-nowrap text-gray-500">{p.owner?.full_name?.split(' ')[0] ?? client.owner?.full_name?.split(' ')[0] ?? '—'}</td>
            <td className="px-2.5 py-2">{onRemove && canEdit && <button type="button" onClick={() => onRemove(p)} aria-label={`Remove ${p.name}`} className="text-gray-300 hover:text-red-600 text-sm">×</button>}</td>
          </tr>
        )
      })}
    </>
  )
}
