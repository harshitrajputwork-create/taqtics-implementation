'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react'
import { deleteClientAction } from './actions'

/**
 * Admin-only permanent delete with two confirmations: first review what will
 * be removed, then type the client's name to delete.
 */
export default function DeleteClientButton({ clientId, clientName, taskCount, hasSignedFile }: {
  clientId: string
  clientName: string
  taskCount: number
  hasSignedFile: boolean
}) {
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const dialog = useRef<HTMLDialogElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (step && !dialog.current?.open) dialog.current?.showModal()
    if (step === 2) nameInput.current?.focus()
  }, [step])

  function close() {
    if (pending) return
    dialog.current?.close()
    setStep(0); setTyped(''); setError(null)
    trigger.current?.focus()
  }

  function remove() {
    if (typed !== clientName) return
    setError(null)
    start(async () => {
      // On success the action redirects to the dashboard.
      const result = await deleteClientAction(clientId)
      if (result?.error) setError(result.error)
    })
  }

  return (
    <>
      <button ref={trigger} type="button" onClick={() => setStep(1)} title="Delete client" aria-label="Delete client"
        className="inline-grid w-7 h-7 place-items-center text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
      {step > 0 && (
        <dialog ref={dialog} aria-labelledby="delete-client-title" onCancel={(event) => { event.preventDefault(); close() }} className="workspace-dialog">
          <div className="flex items-start gap-3 border-b border-gray-100 px-5 py-4">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-red-50"><AlertTriangle className="h-4 w-4 text-red-600" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              <h2 id="delete-client-title" className="font-semibold text-gray-900">{step === 1 ? 'Delete this client?' : 'Confirm permanent deletion'}</h2>
              <p className="mt-0.5 text-xs text-gray-500">Step {step} of 2</p>
            </div>
            <button type="button" onClick={close} disabled={pending} aria-label="Close" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><X className="h-4 w-4" /></button>
          </div>
          {step === 1 ? (
            <div className="space-y-4 px-5 py-4 text-sm text-gray-700">
              <p><strong className="break-words">{clientName}</strong> and everything attached to it will be permanently deleted:</p>
              <ul className="list-disc space-y-1 pl-5 text-gray-600">
                <li>{taskCount} plan {taskCount === 1 ? 'task' : 'tasks'}, the agreed COF scope and onboarding records</li>
                <li>Contacts, notes, the deviation log and the activity history</li>
                {hasSignedFile && <li>The stored signed COF file</li>}
              </ul>
              <p className="text-gray-500">This cannot be undone. The audit log keeps a record that the client was deleted, and by whom.</p>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={close} className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50">Cancel</button>
                <button type="button" onClick={() => setStep(2)} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Continue</button>
              </div>
            </div>
          ) : (
            <form onSubmit={(event) => { event.preventDefault(); remove() }} className="space-y-4 px-5 py-4 text-sm text-gray-700">
              <label className="block">
                <span className="mb-1.5 block">Type <strong className="break-words">{clientName}</strong> to delete it permanently.</span>
                <input ref={nameInput} value={typed} onChange={(event) => setTyped(event.target.value)} disabled={pending} autoComplete="off" spellCheck={false}
                  className="w-full rounded-lg border border-red-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400" />
              </label>
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <div className="flex justify-between gap-2 pt-1">
                <button type="button" onClick={() => { setStep(1); setTyped('') }} disabled={pending} className="rounded-lg px-3 py-2 text-sm text-gray-500 hover:text-gray-700">Back</button>
                <div className="flex gap-2">
                  <button type="button" onClick={close} disabled={pending} className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50">Cancel</button>
                  <button type="submit" disabled={typed !== clientName || pending} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40">
                    {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{pending ? 'Deleting…' : 'Delete permanently'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </dialog>
      )}
    </>
  )
}
