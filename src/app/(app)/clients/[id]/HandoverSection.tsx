'use client'

import { useClientMutation } from './useClientMutation'
import { localDateInput } from './plan-dates'
import { useState } from 'react'
import type { Client, RolloutConfirmation } from '@/lib/types'
import { formatDate, effectiveStatus } from '@/lib/utils'
import { setRolloutDateAction, updateClientStatusAction } from './actions'
import { ChevronDown, Gauge, SquarePen, CalendarPlus, Save, Loader2 } from 'lucide-react'
import { RolloutIcon } from '@/components/icons'
import type { ClientStatus } from '@/lib/types'

const STATUS_OPTIONS: { value: ClientStatus; label: string; color: string }[] = [
  { value: 'on_track', label: 'On Track', color: 'text-green-600' },
  { value: 'at_risk', label: 'At Risk', color: 'text-amber-600' },
  { value: 'blocked_on_client', label: 'Blocked on Client', color: 'text-red-600' },
  { value: 'handed_over', label: 'Handed Over', color: 'text-violet-600' },
]

export default function HandoverSection({
  client,
  rollout,
  canEdit,
  rolloutBlocked,
}: {
  client: Client
  rollout: RolloutConfirmation | null
  canEdit: boolean
  rolloutBlocked?: string | null
}) {
  const { isPending, error, start: startTransition } = useClientMutation()

  // Rollout date form
  const [showRolloutForm, setShowRolloutForm] = useState(false)
  const [rolloutDate, setRolloutDate] = useState(
    rollout?.confirmed_date ?? localDateInput()
  )
  const [rolloutNotes, setRolloutNotes] = useState(rollout?.notes ?? '')

  // Status
  const [status, setStatus] = useState<ClientStatus | 'auto'>(client.status_override ?? 'auto')

  function saveRollout() {
    if (!rolloutDate || isPending) return
    startTransition(async () => {
      await setRolloutDateAction(client.id, rolloutDate, rolloutNotes)
      setShowRolloutForm(false)
    })
  }

  function changeStatus(newStatus: ClientStatus | 'auto') {
    const previous = status
    setStatus(newStatus)
    startTransition(async () => {
      try { await updateClientStatusAction(client.id, newStatus === 'auto' ? null : newStatus) }
      catch (cause) { setStatus(previous); throw cause }
    })
  }

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      {/* Status */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h3 className="font-semibold text-gray-900 mb-3 text-sm flex items-center gap-2"><Gauge className="w-4 h-4 text-gray-500" />Account status</h3>
        <p className="text-xs text-gray-500 mb-3">Automatic status follows the plan. Select a status to override it.</p>
        {canEdit ? (
          <div className="relative">
            <select
              aria-label="Account status"
              value={status}
              onChange={(e) => changeStatus(e.target.value as ClientStatus | 'auto')}
              disabled={isPending}
              className="w-full appearance-none px-4 py-2.5 border border-gray-300 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white pr-8"
            >
              <option value="auto">Automatic</option>
              {STATUS_OPTIONS.filter(opt => opt.value !== 'handed_over' || client.is_handed_over).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        ) : (
          <p className="text-sm font-medium text-gray-700 capitalize">
            {STATUS_OPTIONS.find((s) => s.value === (status === 'auto' ? effectiveStatus(client.is_handed_over, null, client.kickoff_date, client.plan_steps ?? []).status : status))?.label}
          </p>
        )}
      </div>

      {/* Rollout confirmation */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
            <RolloutIcon className="w-4 h-4 text-blue-500" />
            Rollout date
          </h3>
          {canEdit && !showRolloutForm && !rolloutBlocked && (
            <button
              onClick={() => setShowRolloutForm(true)}
              className="text-xs text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1.5"
            >
              {rollout ? <SquarePen className="w-3.5 h-3.5" /> : <CalendarPlus className="w-3.5 h-3.5" />}{rollout ? 'Edit' : 'Set date'}
            </button>
          )}
        </div>

        {rolloutBlocked && <p className="mb-3 text-xs text-amber-800">{rolloutBlocked}</p>}
        {rollout && !showRolloutForm ? (
          <div>
            <p className="text-2xl font-semibold text-gray-900">
              {formatDate(rollout.confirmed_date)}
            </p>
            <p className="text-xs text-gray-400 mt-0.5">Recorded rollout date. Subscription dates follow the COF.</p>
            {rollout.notes && (
              <p className="text-sm text-gray-600 mt-2 leading-relaxed">{rollout.notes}</p>
            )}
          </div>
        ) : !showRolloutForm ? (
          <p className="text-sm text-gray-400">Not confirmed yet</p>
        ) : null}

        {showRolloutForm && canEdit && (
          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-gray-500 mb-1 block">
                Confirmed date
              </label>
              <input
                type="date"
                aria-label="Confirmed rollout date"
                value={rolloutDate}
                onChange={(e) => setRolloutDate(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-500 mb-1 block">
                Notes (optional)
              </label>
              <input
                type="text"
                aria-label="Rollout notes"
                value={rolloutNotes}
                onChange={(e) => setRolloutNotes(e.target.value)}
                placeholder="e.g. Confirmed via email on 14 Sep"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={saveRollout}
                disabled={isPending || !rolloutDate}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors disabled:opacity-50"
              >
                {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{isPending ? 'Saving…' : 'Confirm'}
              </button>
              <button
                onClick={() => setShowRolloutForm(false)}
                className="px-4 py-2 border border-gray-300 text-gray-600 rounded-lg text-sm hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

    </div>
  )
}
