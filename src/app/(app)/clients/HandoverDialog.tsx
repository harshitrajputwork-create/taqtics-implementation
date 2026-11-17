'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { todayIso } from '@/lib/utils'
import { listAccountManagersAction } from './account-actions'

type Confirm = (csm: string, date: string) => void

/**
 * Handing an account over asks who takes it: a Customer Success Manager from the account manager
 * list, and the handover date. Returns `ask(onConfirm)` to open it and the dialog to render.
 */
export function useHandoverDialog(accountName: string, currentCsm?: string | null) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const confirmRef = useRef<Confirm | null>(null)
  const [managers, setManagers] = useState<string[]>([])
  const [csm, setCsm] = useState(currentCsm ?? '')
  const [date, setDate] = useState(todayIso())

  useEffect(() => { setCsm(currentCsm ?? '') }, [currentCsm])

  function ask(onConfirm: Confirm) {
    confirmRef.current = onConfirm
    setDate(todayIso())
    dialog.current?.showModal()
    if (!managers.length) listAccountManagersAction().then(setManagers).catch(() => setManagers([]))
  }

  const options = csm && !managers.includes(csm) ? [csm, ...managers] : managers
  const element = (
    <dialog ref={dialog} className="workspace-dialog" aria-labelledby={`${id}-title`} onClick={e => { e.stopPropagation(); if (e.target === dialog.current) dialog.current.close() }}>
      <form className="p-6 w-[min(92vw,26rem)]" onSubmit={e => { e.preventDefault(); if (!csm) return; dialog.current?.close(); confirmRef.current?.(csm, date) }}>
        <div className="flex items-start justify-between gap-4 mb-4">
          <div><h2 id={`${id}-title`} className="text-base font-semibold text-gray-900">Hand over to Customer Success</h2><p className="text-sm text-gray-500 mt-1">{accountName}</p></div>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="p-2 -m-2 text-gray-500"><X className="w-4 h-4" /></button>
        </div>
        <label className="block text-sm text-gray-700 mb-1" htmlFor={`${id}-csm`}>Customer Success Manager</label>
        <Select id={`${id}-csm`} value={csm} onChange={e => setCsm(e.target.value)} required className="w-full border border-gray-300 rounded-lg p-2 text-sm bg-white">
          <option value="">Choose…</option>
          {options.map(m => <option key={m} value={m}>{m}</option>)}
        </Select>
        <label className="block text-sm text-gray-700 mt-3 mb-1" htmlFor={`${id}-date`}>Handover date</label>
        <DateInput id={`${id}-date`} value={date} max={todayIso()} onChange={e => setDate(e.target.value)} className="w-full border border-gray-300 rounded-lg p-2 text-sm" />
        <p className="text-[11px] text-gray-500 mt-2">The name goes on the account and into the Go-Live Confirmation Report. Add names on the admin configuration page, under Account manager.</p>
        <div className="flex justify-end gap-3 mt-5">
          <button type="button" onClick={() => dialog.current?.close()} className="px-4 py-2 text-sm text-gray-600">Cancel</button>
          <button type="submit" disabled={!csm || !date} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium disabled:opacity-50">Hand over</button>
        </div>
      </form>
    </dialog>
  )
  return { ask, dialog: element }
}
