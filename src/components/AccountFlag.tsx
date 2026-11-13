'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Flag, Loader2 } from 'lucide-react'
import AnchoredPopover from './AnchoredPopover'
import { setAccountFlagAction } from '@/app/(app)/flag-actions'
import { formatDate } from '@/lib/utils'

export interface FlagState {
  flagged?: boolean
  flag_note?: string | null
  flagged_at?: string | null
  flagger?: { full_name: string | null; email: string } | null
}

/**
 * The red scrum flag next to an account name. Anyone in the workspace can raise it with a comment
 * on the blocker, or clear it; visitors only read it.
 */
export default function AccountFlag({ kind, id, name, state, canEdit, size = 'sm' }: {
  kind: 'client' | 'trial'
  id: string
  name: string
  state: FlagState
  canEdit: boolean
  size?: 'sm' | 'md'
}) {
  const router = useRouter()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const flagged = !!state.flagged
  if (!flagged && !canEdit) return null

  function save(next: boolean) {
    setError('')
    startTransition(async () => {
      const result = await setAccountFlagAction(kind, id, next, next ? note : null)
      if (result.error) { setError(result.error); return }
      setOpen(false)
      router.refresh()
    })
  }

  const by = state.flagger?.full_name || state.flagger?.email
  const icon = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5'
  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={e => { e.stopPropagation(); setNote(state.flag_note ?? ''); setError(''); setOpen(!open) }}
        aria-label={flagged ? `Flagged: ${state.flag_note || 'no comment'}. Edit the flag on ${name}` : `Flag ${name} for the scrum`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={flagged ? state.flag_note || 'Flagged' : 'Flag a blocker for the scrum'}
        className={`inline-flex shrink-0 items-center justify-center rounded p-1 transition-colors ${flagged
          ? 'text-red-600 hover:bg-red-50'
          : 'text-gray-300 hover:text-red-500 hover:bg-red-50 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'} ${open ? 'opacity-100' : ''}`}
      >
        <Flag className={icon} aria-hidden="true" fill={flagged ? 'currentColor' : 'none'} />
      </button>
      {open && (
        <AnchoredPopover anchor={button} onClose={() => !pending && setOpen(false)} label={`Flag on ${name}`} width={300} className="bg-white border border-gray-200 rounded-xl shadow-lg p-3">
          <div onClick={e => e.stopPropagation()}>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900"><Flag className="w-3.5 h-3.5 text-red-600" fill="currentColor" aria-hidden="true" />{flagged ? 'Flagged for the scrum' : 'Flag for the scrum'}</p>
            {flagged && (by || state.flagged_at) && <p className="text-xs text-gray-500 mt-0.5">{[by && `By ${by}`, state.flagged_at && formatDate(state.flagged_at)].filter(Boolean).join(' · ')}</p>}
            {canEdit ? (
              <>
                <textarea
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  disabled={pending}
                  aria-label="What is blocking this account"
                  placeholder="What is blocking this account?"
                  className="mt-2 w-full resize-none rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-red-400"
                />
                {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}
                <div className="flex items-center justify-between gap-2 mt-2">
                  {flagged
                    ? <button type="button" disabled={pending} onClick={() => save(false)} className="text-xs font-medium text-gray-600 hover:text-gray-900 disabled:opacity-40">Clear flag</button>
                    : <span />}
                  <button type="button" disabled={pending || (!flagged && !note.trim())} onClick={() => save(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40">
                    {pending && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}{flagged ? 'Save' : 'Raise flag'}
                  </button>
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm text-gray-700 whitespace-pre-wrap break-words">{state.flag_note || 'No comment.'}</p>
            )}
          </div>
        </AnchoredPopover>
      )}
    </>
  )
}

/** The flag's comment under the account name, in red, so it reads at a glance in the scrum. */
export function FlagComment({ state, className = '' }: { state: FlagState; className?: string }) {
  if (!state.flagged || !state.flag_note) return null
  return <p className={`text-xs font-medium text-red-600 truncate max-w-[260px] ${className}`} title={state.flag_note}>{state.flag_note}</p>
}
