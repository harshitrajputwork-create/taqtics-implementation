'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check } from 'lucide-react'
import { MARKERS, PHASE_MARKERS, markerMap, plannedOn } from '@/lib/implementations'
import { formatDate, todayIso } from '@/lib/utils'
import { setMarkerAction } from './account-actions'
import { useHandoverDialog } from './HandoverDialog'
import type { Client, ClientMarker, ClientMarkerKey } from '@/lib/types'

export type PlanFields = Pick<Client, 'kickoff_date' | 'tentative_start' | 'onboarding_period_days'>

/** What the boxes tick: an account, or one phase of it (paid for on its own, ending at Onboarding complete). */
export interface MarkerTarget {
  clientId: string
  phaseId?: string | null
  name: string
  plan: PlanFields
  markers: ClientMarker[] | undefined
}

/** Optimistic marker ticks shared by the list row, the account strip and the plan. */
export function useMarkers(target: MarkerTarget) {
  const router = useRouter()
  const [items, setItems] = useState<ClientMarker[]>(target.markers ?? [])
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  useEffect(() => { setItems(target.markers ?? []) }, [target.markers])

  function set(key: ClientMarkerKey, done: boolean, doneOn?: string, csmName?: string) {
    const previous = items
    const date = doneOn ?? todayIso()
    setItems(prev => done ? [...prev.filter(m => m.marker !== key), { client_id: target.clientId, phase_id: target.phaseId ?? null, marker: key, done_on: date, done_by: null, done_by_name: 'You' }] : prev.filter(m => m.marker !== key))
    setError(null)
    start(async () => {
      const result = await setMarkerAction(target.clientId, key, done, date, target.phaseId ?? null, csmName ?? null)
      if (result.error) {
        setItems(previous); setError(result.error)
        // The boxes only have room for "Not saved"; a blocked handover says what to do.
        if (key === 'handed_over') window.alert(result.error)
        return
      }
      router.refresh()
    })
  }
  return { items, map: markerMap(items), set, error, pending }
}

/** The markers a target ticks: a phase stops at Onboarding complete; handover is the account's. */
export function targetMarkers(target: MarkerTarget) {
  return target.phaseId ? PHASE_MARKERS : MARKERS
}

/** The nine boxes: green when done, red when late against the plan, empty when pending. */
export default function MarkerBoxes({ target, canEdit }: { target: MarkerTarget; canEdit: boolean }) {
  const handover = useHandoverDialog(target.name)
  const { map, set, error } = useMarkers(target)
  const today = todayIso()
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Markers for ${target.name}`}>
      {targetMarkers(target).map(m => {
        const done = map[m.key]
        const planned = plannedOn(target.plan, m.key)
        const late = !done && !!planned && planned < today
        const title = `${m.short} · ${m.label}${done ? ` · done ${formatDate(done.done_on)}${done.done_by_name ? ` by ${done.done_by_name}` : ''}` : late ? ` · late, planned ${formatDate(planned)}` : planned ? ` · planned ${formatDate(planned)}` : ''}`
        return (
          <button key={m.key} type="button" disabled={!canEdit} aria-pressed={!!done} aria-label={title} title={title}
            onClick={e => {
              e.stopPropagation()
              if (m.key === 'handed_over' && !done) { handover.ask((csm, date) => set('handed_over', true, date, csm)); return }
              set(m.key, !done)
            }}
            className={`milestone-box shrink-0 rounded-md border flex items-center justify-center text-[10px] font-bold transition-colors disabled:cursor-default ${done ? 'bg-green-700 border-green-700 text-white' : late ? 'milestone-late bg-red-50 border-red-300 text-red-600' : 'bg-white border-gray-300 hover:border-green-600'}`}>
            {done ? <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" /> : late ? '!' : null}
          </button>
        )
      })}
      {/* keeps a phase's boxes under the same headings; its CSM column belongs to the account */}
      {target.phaseId && <span className="w-[22px] shrink-0" aria-hidden="true" />}
      {error && <span role="alert" title={error} className="ml-1 text-[11px] font-semibold text-red-600">Not saved</span>}
      {handover.dialog}
    </div>
  )
}

/** A phased account's markers in one cell: a thin row per phase; the last (CSM) column shows the account's handover. */
export function PhaseMarkerStack({ rows, handedOver }: { rows: { name: string; plan: PlanFields; markers: ClientMarker[] }[]; handedOver: boolean }) {
  const today = todayIso()
  return (
    <div className="flex flex-col gap-0.5" aria-label="Markers by phase">
      {rows.map(r => {
        const map = markerMap(r.markers)
        return (
          <div key={r.name} className="flex gap-1" title={r.name}>
            {MARKERS.map(m => {
              if (m.key === 'handed_over') return <span key={m.key} className={`w-[22px] h-1.5 rounded-sm ${handedOver ? 'bg-green-700' : 'bg-gray-200'}`} />
              const planned = plannedOn(r.plan, m.key)
              const late = !map[m.key] && !!planned && planned < today
              return <span key={m.key} className={`w-[22px] h-1.5 rounded-sm ${map[m.key] ? 'bg-green-700' : late ? 'bg-red-300' : 'bg-gray-200'}`} />
            })}
          </div>
        )
      })}
    </div>
  )
}

export function MarkerHeadings() {
  return (
    <div className="flex items-end gap-1" aria-hidden="true">
      {/* Upright labels are wider than the 22px boxes, so they run bottom-to-top. */}
      {MARKERS.map(m => <span key={m.key} className="w-[22px] flex justify-center text-[10px] font-semibold normal-case tracking-normal text-gray-500 whitespace-nowrap"><span className="[writing-mode:vertical-rl] rotate-180">{m.short}</span></span>)}
    </div>
  )
}

/** The account itself as a marker target. */
export function accountTarget(client: Client): MarkerTarget {
  return { clientId: client.id, name: client.name, plan: client, markers: client.markers }
}
