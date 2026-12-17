'use client'

import { Check } from 'lucide-react'
import DateInput from '@/components/ui/DateInput'
import { TRIAL_MILESTONES } from '@/lib/trials'
import { useMilestones } from '../MilestoneBoxes'
import type { TrialMilestone } from '@/lib/types'

/** The same boxes as the list, with the date each was done and who ticked it. */
export default function TrialMilestonesCard({ trialId, trialName, milestones, canEdit }: {
  trialId: string
  trialName: string
  milestones: TrialMilestone[] | undefined
  canEdit: boolean
}) {
  const { map, set, error, pending } = useMilestones(trialId, milestones)
  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
        <p className="text-sm font-semibold text-gray-900">Milestones</p>
        <p className="text-[11px] text-gray-500">Same boxes as the list</p>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 px-4 pt-2">{error}</p>}
      <ul className="divide-y divide-gray-50">
        {TRIAL_MILESTONES.map(m => {
          const done = map[m.key]
          return (
            <li key={m.key} className="flex items-center gap-3 px-4 py-2.5">
              <button
                type="button"
                disabled={!canEdit || pending}
                aria-pressed={!!done}
                aria-label={`${m.label}: ${done ? 'done, click to untick' : 'not done, click to tick'}`}
                onClick={() => {
                  if (m.key === 'ended' && !done && !window.confirm(`Are the trial IDs deactivated? This marks ${trialName} completed.`)) return
                  set(m.key, !done)
                }}
                className={`milestone-box milestone-box-md w-6 h-6 shrink-0 rounded-md border flex items-center justify-center transition-colors disabled:cursor-default ${done ? 'bg-green-700 border-green-700 text-white' : 'bg-white border-gray-300 hover:border-green-600'}`}
              >
                {done && <Check className="w-4 h-4" strokeWidth={3} aria-hidden="true" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-gray-900"><span className="font-semibold">{m.short}</span> · {m.label}</p>
                <p className="text-[11px] text-gray-500">{done ? `Done${done.done_by_name ? ` · ${done.done_by_name}` : ''}` : m.hint}</p>
              </div>
              {done && (
                <DateInput
                  aria-label={`${m.label} date`}
                  value={done.done_on}
                  disabled={!canEdit || pending}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={e => { if (e.target.value) set(m.key, true, e.target.value) }}
                  className="text-xs border border-gray-200 rounded-md px-2 py-1 w-[8.5rem] bg-white"
                />
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
