'use client'

import Select from '@/components/ui/Select'
import { useClientMutation } from './useClientMutation'
import { useState } from 'react'
import type { DeviationLogEntry, DeviationCause, Profile } from '@/lib/types'
import { formatDateTime, cn } from '@/lib/utils'
import { addDeviationEntryAction } from './actions'
import MentionTextarea from '@/components/MentionTextarea'
import { FilePlus2, Plus, Save, Loader2 } from 'lucide-react'
import { DeviationIcon } from '@/components/icons'

const CAUSE_OPTIONS: { value: DeviationCause; label: string; color: string }[] = [
  { value: 'client_caused', label: 'Client-caused', color: 'bg-amber-100 text-amber-700' },
  { value: 'internal',      label: 'Internal',      color: 'bg-red-100 text-red-700'    },
  { value: 'other',         label: 'Other',          color: 'bg-gray-100 text-gray-600'  },
]

function highlightMentions(text: string) {
  const parts = text.split(/(@[A-Za-z][\w' -]*)/g)
  return parts.map((part, i) =>
    part.startsWith('@')
      ? <span key={i} className="text-blue-600 font-medium">{part}</span>
      : <span key={i}>{part}</span>,
  )
}

function CauseTag({ cause }: { cause: DeviationCause | null }) {
  const cfg = CAUSE_OPTIONS.find((c) => c.value === cause)
  if (!cfg) return null
  return (
    <span className={cn('text-xs font-medium px-2 py-0.5 rounded-full', cfg.color)}>
      {cfg.label}
    </span>
  )
}

export default function DeviationLogSection({
  entries,
  clientId,
  canEdit,
  members,
}: {
  entries: DeviationLogEntry[]
  clientId: string
  canEdit: boolean
  members: Profile[]
}) {
  const [note, setNote]             = useState('')
  const [mentionedIds, setMentionedIds] = useState<string[]>([])
  const [cause, setCause]           = useState<DeviationCause>('client_caused')
  const [clientVisible, setClientVisible] = useState(false)
  const [entryType, setEntryType] = useState<'deviation' | 'scope_request'>('deviation')
  const [impact, setImpact] = useState('')
  const [approvalReference, setApprovalReference] = useState('')
  const { isPending, error, start: startTransition } = useClientMutation()
  const [showForm, setShowForm]     = useState(false)

  function resetForm() {
    setNote('')
    setMentionedIds([])
    setCause('client_caused')
    setClientVisible(false)
    setEntryType('deviation')
    setImpact('')
    setApprovalReference('')
    setShowForm(false)
  }

  function submit() {
    if (!note.trim()) return
    const content = entryType === 'scope_request'
      ? [
        'Extra scope request',
        'Review status: Pending review',
        `Requested change: ${note.trim()}`,
        `Impact on timeline or effort: ${impact.trim() || 'Not assessed'}`,
        `Approval reference: ${approvalReference.trim() || 'Not recorded'}`,
        'The agreed COF scope remains unchanged. Review any approval reference before scheduling this work.',
      ].join('\n\n')
      : note
    startTransition(async () => {
      await addDeviationEntryAction(clientId, content, cause, clientVisible, mentionedIds)
      resetForm()
    })
  }

  return (
    <div id="deviation-log" className="scroll-mt-24">
      {error && <p role="alert" className="text-sm text-red-600 mb-3">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="font-semibold text-gray-900 flex items-center gap-2">
          <DeviationIcon className="w-4 h-4 text-amber-500" />
          Deviation Log
          {entries.length > 0 && (
            <span className="text-xs font-normal text-gray-400 bg-gray-100 rounded-full px-2 py-0.5">
              {entries.length}
            </span>
          )}
        </h2>
        {canEdit && !showForm && (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => { setEntryType('scope_request'); setShowForm(true) }}
              className="flex min-h-11 items-center gap-1.5 rounded text-sm text-blue-600 hover:text-blue-700 font-medium focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
            >
              <FilePlus2 className="w-4 h-4" aria-hidden="true" />
              Extra scope request
            </button>
            <button
              type="button"
              onClick={() => { setEntryType('deviation'); setShowForm(true) }}
              className="flex min-h-11 items-center gap-1.5 rounded text-sm text-blue-600 hover:text-blue-700 font-medium focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add entry
            </button>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {/* Add form */}
        {canEdit && showForm && (
          <fieldset disabled={isPending} className="p-4 border-b border-gray-100 bg-amber-50 min-w-0">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <div>
                <label htmlFor="deviation-entry-type" className="text-xs font-medium text-gray-600 block mb-1">Entry type</label>
                <Select
                  id="deviation-entry-type"
                  value={entryType}
                  onChange={(e) => setEntryType(e.target.value as 'deviation' | 'scope_request')}
                  className="min-h-11 max-w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm bg-white text-gray-700 focus:outline-none focus:ring-1 focus:ring-amber-400"
                >
                  <option value="deviation">Delay or blocker</option>
                  <option value="scope_request">Extra scope request</option>
                </Select>
              </div>
              <div>
                <label htmlFor="deviation-cause" className="text-xs font-medium text-gray-600 block mb-1">Cause *</label>
                <Select
                  id="deviation-cause"
                  aria-label="Deviation cause"
                  value={cause}
                  onChange={(e) => setCause(e.target.value as DeviationCause)}
                  className="min-h-11 px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm bg-white text-gray-700 focus:outline-none focus:ring-1 focus:ring-amber-400"
                >
                  {CAUSE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </Select>
              </div>
              <div className="flex items-end gap-2 pb-0.5">
                <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clientVisible}
                    onChange={(e) => setClientVisible(e.target.checked)}
                    className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                  />
                  Visible in Client Update
                </label>
              </div>
            </div>
            {entryType === 'scope_request' && (
              <p className="mb-3 text-sm text-amber-900">Saved as Pending review. Record any written approval reference below; the agreed COF scope stays unchanged.</p>
            )}
            <label className="text-xs font-medium text-gray-600 mb-1.5 block">
              {entryType === 'scope_request' ? 'Requested change *' : 'Describe the delay or blocker.'} Type @ to mention a teammate.
            </label>
            <MentionTextarea
              value={note}
              onChange={setNote}
              members={members}
              mentionedIds={mentionedIds}
              onMentionedIdsChange={setMentionedIds}
              rows={3}
              autoFocus
              placeholder={entryType === 'scope_request' ? 'e.g. Two additional audit templates beyond the signed COF scope.' : 'e.g. Client SPOC unavailable for D11 sign-off. Rescheduled to 15 Sep. Reason: internal audit week.'}
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2.5 text-gray-700 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"
            />
            {entryType === 'scope_request' && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor="scope-request-impact" className="mb-1.5 block text-xs font-medium text-gray-600">Impact on timeline or effort</label>
                  <textarea
                    id="scope-request-impact"
                    value={impact}
                    onChange={(event) => setImpact(event.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder="e.g. Three additional configuration days."
                    className="w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="scope-request-approval" className="mb-1.5 block text-xs font-medium text-gray-600">Written approval reference, if available</label>
                  <textarea
                    id="scope-request-approval"
                    value={approvalReference}
                    onChange={(event) => setApprovalReference(event.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder="Amendment reference, email link or approval date."
                    className="w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                  <p className="mt-1 text-xs text-gray-600">An approval reference is a note for review. It does not mark this request as approved.</p>
                </div>
              </div>
            )}
            <div className="flex gap-2 mt-2">
              <button
                type="button"
                onClick={submit}
                disabled={isPending || !note.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-500 text-white rounded-lg text-sm font-medium hover:bg-amber-600 transition-colors disabled:opacity-50"
              >
                {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{isPending ? 'Saving…' : entryType === 'scope_request' ? 'Record request' : 'Save entry'}
              </button>
              <button
                type="button"
                onClick={resetForm}
                className="px-4 py-2 border border-gray-300 text-gray-600 rounded-lg text-sm hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
            </div>
          </fieldset>
        )}

        {/* Entries */}
        {entries.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm text-gray-400">No deviations logged</p>
            {canEdit && !showForm && (
              <button
                onClick={() => setShowForm(true)}
                className="text-blue-600 text-sm font-medium mt-1.5 hover:underline"
              >
                Log the first one
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {entries.map((entry) => (
              <div key={entry.id} id={`dev-${entry.id}`} className="px-5 py-4">
                <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                  <span className="text-xs font-medium text-gray-500">
                    {formatDateTime(entry.created_at)}
                  </span>
                  {entry.author && (
                    <>
                      <span className="text-gray-300">·</span>
                      <span className="text-xs text-gray-500">
                        {entry.author.full_name ?? entry.author.email}
                      </span>
                    </>
                  )}
                  {entry.cause && <CauseTag cause={entry.cause} />}
                  {entry.note.startsWith('Extra scope request\n\nReview status: Pending review\n\n') && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Extra scope request</span>
                  )}
                  {entry.client_visible && (
                    <span className="text-xs text-blue-500 font-medium">· client-visible</span>
                  )}
                </div>
                <p className="whitespace-pre-wrap break-words text-sm text-gray-700 leading-relaxed">{highlightMentions(entry.note)}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
