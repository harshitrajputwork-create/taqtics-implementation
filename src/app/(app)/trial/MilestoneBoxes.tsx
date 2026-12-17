'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check } from 'lucide-react'
import { TRIAL_MILESTONES, milestoneMap } from '@/lib/trials'
import { formatDate } from '@/lib/utils'
import { setTrialMilestoneAction } from './actions'
import type { TrialMilestone, TrialMilestoneKey } from '@/lib/types'

/** Optimistic milestone ticks shared by the list row and the trial page. */
export function useMilestones(trialId: string, initial: TrialMilestone[] | undefined) {
  const router = useRouter()
  const [items, setItems] = useState<TrialMilestone[]>(initial ?? [])
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  useEffect(() => { setItems(initial ?? []) }, [initial])

  function set(key: TrialMilestoneKey, done: boolean, doneOn?: string) {
    const previous = items
    const date = doneOn ?? new Date().toISOString().slice(0, 10)
    setItems(prev => done ? [...prev.filter(m => m.milestone !== key), { trial_account_id: trialId, milestone: key, done_on: date, done_by: null, done_by_name: 'You' }] : prev.filter(m => m.milestone !== key))
    setError(null)
    start(async () => {
      const result = await setTrialMilestoneAction(trialId, key, done, date)
      if (result.error) { setItems(previous); setError(result.error); return }
      router.refresh()
    })
  }
  return { items, map: milestoneMap(items), set, error, pending }
}

/** The boxes: green when done, empty when not. Click to tick or untick. */
export default function MilestoneBoxes({ trialId, trialName, milestones, canEdit, size = 'sm' }: {
  trialId: string
  trialName: string
  milestones: TrialMilestone[] | undefined
  canEdit: boolean
  size?: 'sm' | 'md'
}) {
  const { map, set, error } = useMilestones(trialId, milestones)
  const box = size === 'md' ? 'w-6 h-6' : 'w-5 h-5'
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Milestones for ${trialName}`}>
      {TRIAL_MILESTONES.map(m => {
        const done = map[m.key]
        const title = `${m.short} · ${m.label}${done ? ` · done ${formatDate(done.done_on)}${done.done_by_name ? ` by ${done.done_by_name}` : ''}` : ' · not done'}`
        return (
          <button
            key={m.key}
            type="button"
            disabled={!canEdit}
            aria-pressed={!!done}
            aria-label={title}
            title={title}
            onClick={e => {
              e.stopPropagation()
              // Ticking End completes the trial, so it asks first.
              if (m.key === 'ended' && !done && !window.confirm(`Are the trial IDs deactivated? This marks ${trialName} completed today.`)) return
              set(m.key, !done)
            }}
            className={`milestone-box ${size === 'md' ? 'milestone-box-md' : ''} ${box} shrink-0 rounded-md border flex items-center justify-center transition-colors disabled:cursor-default ${done ? 'bg-green-700 border-green-700 text-white' : 'bg-white border-gray-300 hover:border-green-600'}`}
          >
            {done && <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />}
          </button>
        )
      })}
      {error && <span role="alert" title={error} className="ml-1 text-[11px] font-semibold text-red-600">Not saved</span>}
    </div>
  )
}

/** Column heading labels lined up with the boxes. */
export function MilestoneHeadings({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const box = size === 'md' ? 'w-[26px]' : 'w-[22px]'
  return (
    <div className="flex items-end gap-1" aria-hidden="true">
      {/* Upright labels are wider than the boxes, so they run bottom-to-top. */}
      {TRIAL_MILESTONES.map(m => <span key={m.key} className={`${box} flex justify-center text-[10px] font-semibold normal-case tracking-normal text-gray-500 whitespace-nowrap`}><span className="[writing-mode:vertical-rl] rotate-180">{m.short}</span></span>)}
    </div>
  )
}
