'use client'

import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { useClientMutation } from './useClientMutation'
import { localDateInput } from './plan-dates'
import { useState } from 'react'
import type { Client, RolloutConfirmation } from '@/lib/types'
import { formatDate, effectiveStatus } from '@/lib/utils'
import { setRolloutDateAction, updateClientStatusAction } from './actions'
import { Gauge, SquarePen, CalendarPlus, Save, Loader2 } from 'lucide-react'
import { RolloutIcon } from '@/components/icons'
import type { ClientStatus } from '@/lib/types'

const STATUS_OPTIONS: { value: ClientStatus; label: string; color: string }[] = [
  { value: 'on_track', label: 'On track', color: 'text-green-600' },
  { value: 'at_risk', label: 'At risk', color: 'text-amber-600' },
  { value: 'blocked_on_client', label: 'Blocked on client', color: 'text-red-600' },
  { value: 'handed_over', label: 'Handed over', color: 'text-violet-600' },
]

export default function HandoverSection({
  client,
  rollout,
  canEdit,
  goLiveExtra,
}: {
  client: Client
  rollout: RolloutConfirmation | null
  canEdit: boolean
  /** Shown in the Go-live card under the date: the Go-Live Report for signed-COF clients. */
  goLiveExtra?: React.ReactNode
}) {
  const { isPending, error, start: startTransition } = useClientMutation()

  // Rollout date form
  const [showRolloutForm, setShowRolloutForm] = useState(false)
  const [rolloutDate, setRolloutDate] = useState(
    rollout?.confirmed_date ?? localDateInput()
  )
  const [rolloutNotes, setRolloutNotes] = useState(rollout?.notes ?? '')
  const [financeNotice, setFinanceNotice] = useState<{ ok: boolean; text: string } | null>(null)

  // Status
  const [status, setStatus] = useState<ClientStatus | 'auto'>(client.status_override ?? 'auto')

  function saveRollout() {
    if (!rolloutDate || isPending) return
    startTransition(async () => {
      const { emailed } = await setRolloutDateAction(client.id, rolloutDate, rolloutNotes)
      setShowRolloutForm(false)
      setFinanceNotice(emailed === null ? null : emailed
        ? { ok: true, text: 'Finance has been emailed the go-live date.' }
        : { ok: false, text: 'Saved, but the email to finance could not be sent. Let finance@taqtics.co know directly.' })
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
            <Select
              aria-label="Account status"
              value={status}
              onChange={(e) => changeStatus(e.target.value as ClientStatus | 'auto')}
              disabled={isPending}
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            >
              <option value="auto">Automatic</option>
              {/* Handover happens only from the Journey card; an existing value stays visible. */}
              {STATUS_OPTIONS.filter(opt => opt.value !== 'handed_over' || status === 'handed_over').map((opt) => (
                <option key={opt.value} value={opt.value} disabled={opt.value === 'handed_over'}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
        ) : (
          <p className="text-sm font-medium text-gray-700">
            {STATUS_OPTIONS.find((s) => s.value === (status === 'auto' ? effectiveStatus(client.is_handed_over, null, client.kickoff_date, client.plan_steps ?? []).status : status))?.label}
          </p>
        )}
      </div>

      {/* Go-live date (stored as the rollout confirmation). Billing starts from it, so setting or changing it emails finance. */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
            <RolloutIcon className="w-4 h-4 text-blue-500" />
            Go-live date
          </h3>
          {canEdit && !showRolloutForm && (
            <button
              onClick={() => setShowRolloutForm(true)}
              className="text-xs text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1.5"
            >
              {rollout ? <SquarePen className="w-3.5 h-3.5" /> : <CalendarPlus className="w-3.5 h-3.5" />}{rollout ? 'Edit' : 'Set date'}
            </button>
          )}
        </div>

        {rollout && !showRolloutForm ? (
          <div>
            <p className="text-2xl font-semibold text-gray-900">
              {formatDate(rollout.confirmed_date)}
            </p>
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
              <DateInput
                aria-label="Go-live date"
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
                aria-label="Go-live notes"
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
            <p className="text-xs text-gray-500">Saving emails the date to finance@taqtics.co so billing can start.</p>
          </div>
        )}
        {financeNotice && !showRolloutForm && (
          <p role="status" className={`text-xs mt-3 ${financeNotice.ok ? 'text-green-700' : 'text-amber-700'}`}>{financeNotice.text}</p>
        )}
        {goLiveExtra && <div className="mt-4 border-t border-gray-100 pt-4">{goLiveExtra}</div>}
      </div>

    </div>
  )
}
