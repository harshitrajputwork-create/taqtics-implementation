'use client'

import DateInput from '@/components/ui/DateInput'
import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { format } from 'date-fns'
import { updateStepAction } from '@/app/(app)/clients/[id]/actions'
import { actionErrorMessage } from '@/lib/action-error'
import { X } from 'lucide-react'
import { CompleteIcon } from '@/components/icons'

export default function QuickMarkDone({ clientId, stepId, stepName }: { clientId: string; stepId: string; stepName: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [date, setDate] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [isPending, startTransition] = useTransition()

  useEffect(() => { setDone(false); setError(''); dialog.current?.close() }, [stepId])

  function confirm(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    startTransition(async () => {
      try {
        await updateStepAction(stepId, clientId, 'done', date)
        setDone(true)
        dialog.current?.close()
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not complete this task. Try again.')) }
    })
  }

  if (done) return <span role="status" className="inline-flex items-center gap-1 text-xs text-green-700"><CompleteIcon className="w-3.5 h-3.5" aria-hidden="true" />Done</span>

  return <>
    <button type="button" onClick={() => { setDate(format(new Date(), 'yyyy-MM-dd')); setError(''); dialog.current?.showModal() }}
      className="p-2 -m-2 text-slate-500 hover:text-blue-600 rounded-md" title={`Mark ${stepName} done`} aria-label={`Mark "${stepName}" done`} aria-haspopup="dialog">
      <CompleteIcon aria-hidden="true" className="w-4 h-4" />
    </button>
    <dialog ref={dialog} className="workspace-dialog" aria-labelledby={`${id}-title`} onCancel={event => { if (isPending) event.preventDefault() }} onClick={event => { if (event.target === dialog.current && !isPending) dialog.current.close() }}>
      <form onSubmit={confirm} className="p-6">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div><h2 id={`${id}-title`} className="text-base font-semibold text-slate-900">Complete task</h2><p className="text-sm text-slate-500 mt-1">{stepName}</p></div>
          <button type="button" disabled={isPending} aria-label="Close completion date" onClick={() => dialog.current?.close()} className="p-2 -m-2 text-slate-500"><X className="w-4 h-4" /></button>
        </div>
        <label htmlFor={`${id}-date`} className="block text-sm text-slate-700 mb-2">Completion date</label>
        <DateInput id={`${id}-date`} required value={date} max={format(new Date(), 'yyyy-MM-dd')} disabled={isPending} onChange={event => setDate(event.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-sm" />
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-3 mt-6">
          <button type="button" disabled={isPending} onClick={() => dialog.current?.close()} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
          <button disabled={isPending || !date} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium disabled:opacity-50">{isPending ? 'Saving…' : 'Mark done'}</button>
        </div>
      </form>
    </dialog>
  </>
}
