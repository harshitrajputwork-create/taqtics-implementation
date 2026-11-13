'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check } from 'lucide-react'
import { MARKERS, markerMap, plannedOn } from '@/lib/implementations'
import { formatDate, todayIso } from '@/lib/utils'
import { setMarkerAction } from './account-actions'
import type { Client, ClientMarker, ClientMarkerKey } from '@/lib/types'

type PlanFields = Pick<Client, 'kickoff_date' | 'tentative_start' | 'onboarding_period_days'>

/** Optimistic marker ticks shared by the list row, the account strip and the plan. */
export function useMarkers(clientId: string, initial: ClientMarker[] | undefined) {
  const router = useRouter()
  const [items, setItems] = useState<ClientMarker[]>(initial ?? [])
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  useEffect(() => { setItems(initial ?? []) }, [initial])

  function set(key: ClientMarkerKey, done: boolean, doneOn?: string) {
    const previous = items
    const date = doneOn ?? todayIso()
    setItems(prev => done ? [...prev.filter(m => m.marker !== key), { client_id: clientId, marker: key, done_on: date, done_by: null, done_by_name: 'You' }] : prev.filter(m => m.marker !== key))
    setError(null)
    start(async () => {
      const result = await setMarkerAction(clientId, key, done, date)
      if (result.error) { setItems(previous); setError(result.error); return }
      router.refresh()
    })
  }
  return { items, map: markerMap(items), set, error, pending }
}

/** The nine boxes: green when done, red when late against the plan, empty when pending. */
export default function MarkerBoxes({ client, clientName, canEdit }: {
  client: PlanFields & { id: string; markers?: ClientMarker[] }
  clientName: string
  canEdit: boolean
}) {
  const { map, set, error } = useMarkers(client.id, client.markers)
  const today = todayIso()
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Markers for ${clientName}`}>
      {MARKERS.map(m => {
        const done = map[m.key]
        const planned = plannedOn(client, m.key)
        const late = !done && !!planned && planned < today
        const title = `${m.short} · ${m.label}${done ? ` · done ${formatDate(done.done_on)}${done.done_by_name ? ` by ${done.done_by_name}` : ''}` : late ? ` · late, planned ${formatDate(planned)}` : planned ? ` · planned ${formatDate(planned)}` : ''}`
        return (
          <button key={m.key} type="button" disabled={!canEdit} aria-pressed={!!done} aria-label={title} title={title}
            onClick={e => {
              e.stopPropagation()
              if (m.key === 'handed_over' && !done && !window.confirm(`Hand ${clientName} over to Customer Success today?`)) return
              set(m.key, !done)
            }}
            className={`milestone-box shrink-0 rounded-md border flex items-center justify-center text-[10px] font-bold transition-colors disabled:cursor-default ${done ? 'bg-green-700 border-green-700 text-white' : late ? 'milestone-late bg-red-50 border-red-300 text-red-600' : 'bg-white border-gray-300 hover:border-green-600'}`}>
            {done ? <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" /> : late ? '!' : null}
          </button>
        )
      })}
      {error && <span role="alert" title={error} className="ml-1 text-[11px] font-semibold text-red-600">Not saved</span>}
    </div>
  )
}

export function MarkerHeadings() {
  return (
    <div className="flex items-center gap-1" aria-hidden="true">
      {MARKERS.map(m => <span key={m.key} className="w-[22px] flex justify-center text-[9px] font-semibold normal-case tracking-normal text-gray-500 whitespace-nowrap">{m.short}</span>)}
    </div>
  )
}
