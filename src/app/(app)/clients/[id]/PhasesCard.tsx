'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ROLLOUTS } from '@/lib/implementations'
import { MarkerHeadings } from '../MarkerBoxes'
import PhaseRows from '../PhaseRows'
import { removePhaseAction } from '../account-actions'
import type { Client, ClientMarker, ClientPhase } from '@/lib/types'

/** A phased account's phases in the same columns as the list. */
export default function PhasesCard({ client, phases, phaseMarkers, canEdit }: { client: Client; phases: ClientPhase[]; phaseMarkers: Record<string, ClientMarker[]>; canEdit: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const planned = phases.reduce((sum, p) => sum + (p.additional_stores ?? 0), 0)
  const th = 'text-left text-[10px] font-semibold text-gray-500 uppercase tracking-wider px-2.5 py-2 align-bottom whitespace-nowrap'
  function remove(phase: ClientPhase) {
    if (!window.confirm(`Remove ${phase.name}? Its markers go with it; its documents stay on the account.`)) return
    start(async () => { const r = await removePhaseAction(phase.id, client.id); if (r.error) setError(r.error); else router.refresh() })
  }
  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-gray-100">
        <p className="text-sm font-semibold text-gray-900">Phases</p>
        <span className="text-xs text-gray-500">{ROLLOUTS.find(r => r.value === client.rollout)?.label} · {phases.length} phases</span>
      </div>
      <div className="overflow-x-auto">
        <table className={`w-full ${pending ? 'opacity-60' : ''}`}>
          <thead className="bg-gray-50">
            <tr>
              <th className={`${th} w-2`} /><th className={th}>Phase</th><th className={th}>Country</th><th className={`${th} text-right`}>Stores</th><th className={th}>MRR</th><th className={th}>Paid on</th>
              <th className={th}>Period</th><th className={th}>Start</th><th className={th}>Progress</th><th className={th}>Days left</th><th className={th}><MarkerHeadings /></th>
              <th className={th}>Go-live</th><th className={th}>Status</th><th className={th}>Sales</th><th className={th}>Impl</th><th className={th} />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            <PhaseRows client={client} phases={phases} phaseMarkers={phaseMarkers} canEdit={canEdit} onRemove={remove} />
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap justify-between gap-2 px-4 py-2 text-[11px] text-gray-500 border-t border-gray-50">
        <span>To add a phase, use Edit details on the account.</span>
        <span>{planned}{client.stores_subscribed != null ? ` of ${client.stores_subscribed}` : ''} stores planned across {phases.length} phases</span>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 px-4 pb-2">{error}</p>}
    </div>
  )
}
