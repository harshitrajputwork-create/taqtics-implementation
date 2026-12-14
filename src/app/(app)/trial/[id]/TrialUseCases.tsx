'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, X } from 'lucide-react'
import Select from '@/components/ui/Select'
import { USE_CASE_STATUSES } from '@/lib/trials'
import { actionErrorMessage } from '@/lib/action-error'
import { addTrialUseCaseAction, deleteTrialUseCaseAction, pasteUseCasesAction, updateTrialAccountAction, updateTrialUseCaseAction } from '../actions'
import { pastedModule, pastedRows } from '@/lib/use-case-paste'
import type { TrialUseCase, UseCaseStatus } from '@/lib/types'

const cell = 'w-full text-sm bg-transparent border border-transparent rounded-md px-2 py-1 hover:border-gray-200 focus:border-purple-300 focus:outline-none focus:ring-1 focus:ring-purple-400 disabled:hover:border-transparent'
const STATUS_TONE: Record<string, string> = { to_build: 'text-gray-600', configured: 'text-sky-700', shared: 'text-purple-700', in_use: 'text-green-700', dropped: 'text-gray-400 line-through' }

type Field = 'title' | 'module' | 'formId' | 'assignedTo' | 'details'

function UseCaseRow({ index, useCase, trialId, modules, canEdit, onRemoved }: { index: number; useCase: TrialUseCase; trialId: string; modules: string[]; canEdit: boolean; onRemoved: () => void }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [row, setRow] = useState({ title: useCase.title, module: useCase.module ?? '', formId: useCase.form_id ?? '', assignedTo: useCase.assigned_to ?? '', details: useCase.details ?? '', status: useCase.status })
  const saved = { title: useCase.title, module: useCase.module ?? '', formId: useCase.form_id ?? '', assignedTo: useCase.assigned_to ?? '', details: useCase.details ?? '', status: useCase.status }
  const moduleOptions = row.module && !modules.includes(row.module) ? [row.module, ...modules] : modules

  function save(fields: Partial<Record<Field, string>> & { status?: UseCaseStatus }) {
    setError(null)
    start(async () => {
      const result = await updateTrialUseCaseAction(useCase.id, trialId, fields)
      if (result.error) { setError(result.error); return }
      router.refresh()
    })
  }
  // Text saves when the field loses focus, only if it changed.
  const blur = (field: Field) => () => { if (row[field] !== saved[field]) save({ [field]: row[field] }) }
  const edit = (field: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setRow(prev => ({ ...prev, [field]: e.target.value }))

  // Rows copied from Taqtics and pasted into the Use case or Form ID box: this row takes the first form
  // and each other form gets its own row. Only the Form ID and the name are read.
  function paste(e: React.ClipboardEvent<HTMLInputElement>) {
    if (!canEdit) return
    const rows = pastedRows(e.clipboardData.getData('text'))
    if (!rows) return
    e.preventDefault()
    setError(null)
    setRow(prev => ({ ...prev, title: rows[0].title, formId: rows[0].formId }))
    start(async () => {
      const result = await pasteUseCasesAction(trialId, useCase.id, rows, pastedModule(rows, modules, row.module || 'Tasks & Checklists'))
      if (result.error) { setError(result.error); return }
      if (result.skipped) setError(`${result.skipped} already on this trial, skipped.`)
      router.refresh()
    })
  }

  function remove() {
    if (!window.confirm(`Remove the use case "${row.title || 'Untitled'}"?`)) return
    start(async () => {
      const result = await deleteTrialUseCaseAction(useCase.id, trialId)
      if (result.error) { setError(result.error); return }
      onRemoved()
      router.refresh()
    })
  }

  return (
    <tbody className="border-b border-gray-100 last:border-b-0">
      <tr className="align-top">
        <td className="pl-4 pr-1 pt-2.5 text-xs text-gray-400 w-6">{index + 1}</td>
        <td className="px-1 py-1.5 min-w-[200px]"><input value={row.title} onChange={edit('title')} onBlur={blur('title')} onPaste={paste} disabled={!canEdit || pending} placeholder="Name, or paste rows copied from Taqtics" aria-label="Use case" className={`${cell} font-medium text-gray-900`} /></td>
        <td className="px-1 py-1.5 min-w-[160px]">
          <Select value={row.module} disabled={!canEdit || pending} aria-label="Module" onChange={e => { setRow(prev => ({ ...prev, module: e.target.value })); save({ module: e.target.value }) }} className={cell}>
            <option value="">Module…</option>
            {moduleOptions.map(m => <option key={m} value={m}>{m}</option>)}
          </Select>
        </td>
        <td className="px-1 py-1.5 min-w-[120px]"><input value={row.formId} onChange={edit('formId')} onBlur={blur('formId')} onPaste={paste} disabled={!canEdit || pending} placeholder="FORM000" aria-label="Form or template ID" className={`${cell} font-mono text-xs`} /></td>
        <td className="px-1 py-1.5 min-w-[140px]"><input value={row.assignedTo} onChange={edit('assignedTo')} onBlur={blur('assignedTo')} disabled={!canEdit || pending} placeholder="Store managers" aria-label="Assigned to (client)" className={cell} /></td>
        <td className="px-1 py-1.5 min-w-[120px]">
          <Select value={row.status} disabled={!canEdit || pending} aria-label="Status" onChange={e => { const status = e.target.value as UseCaseStatus; setRow(prev => ({ ...prev, status })); save({ status }) }} className={`${cell} ${STATUS_TONE[row.status] ?? ''}`}>
            {USE_CASE_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </td>
        <td className="pr-3 py-1.5 w-8">{canEdit && <button type="button" onClick={remove} disabled={pending} aria-label={`Remove use case ${index + 1}`} className="p-1 text-gray-400 hover:text-red-600 rounded"><X className="w-3.5 h-3.5" /></button>}</td>
      </tr>
      <tr>
        <td />
        <td colSpan={5} className="px-1 pb-2">
          <textarea value={row.details} onChange={edit('details')} onBlur={blur('details')} disabled={!canEdit || pending} rows={1} placeholder="What it covers: sections, questions, frequency, who submits…" aria-label="What it covers" className={`${cell} text-xs text-gray-600 resize-y`} />
          {error && <p role="alert" className="text-xs text-red-600 px-2">{error}</p>}
        </td>
        <td />
      </tr>
    </tbody>
  )
}

/** What the prospect asked for, and each use case built for the trial with its module, form and status. */
export default function TrialUseCases({ trialId, requirement, useCases: initial, modules, canEdit }: {
  trialId: string
  requirement: string | null
  useCases: TrialUseCase[]
  modules: string[]
  canEdit: boolean
}) {
  const router = useRouter()
  const [useCases, setUseCases] = useState(initial)
  useEffect(() => { setUseCases(initial) }, [initial])
  const [text, setText] = useState(requirement ?? '')
  const [saving, startSave] = useTransition()
  const [adding, startAdd] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const toBuild = useCases.filter(u => u.status === 'to_build').length

  function saveRequirement() {
    if (!canEdit || text === (requirement ?? '')) return
    setError(null)
    startSave(async () => {
      try {
        const result = await updateTrialAccountAction(trialId, { useCaseNotes: text })
        if (result.error) throw new Error(result.error)
        router.refresh()
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not save the client requirement.')) }
    })
  }

  function add() {
    setError(null)
    startAdd(async () => {
      const result = await addTrialUseCaseAction(trialId)
      if (result.error) { setError(result.error); return }
      router.refresh()
    })
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
        <p className="text-sm font-semibold text-gray-900">Use cases for this trial</p>
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{useCases.length} total</span>
        {toBuild > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{toBuild} to build</span>}
        {canEdit && <button type="button" onClick={add} disabled={adding} className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 bg-purple-600 text-white text-xs font-semibold rounded-lg hover:bg-purple-700 disabled:opacity-50"><Plus className="w-3.5 h-3.5" aria-hidden="true" />{adding ? 'Adding…' : 'Add use case'}</button>}
      </div>
      <div className="px-4 py-3">
        <label htmlFor={`requirement-${trialId}`} className="text-xs font-medium text-gray-600 block mb-1">Client requirement</label>
        <textarea
          id={`requirement-${trialId}`}
          value={text}
          onChange={e => setText(e.target.value)}
          onBlur={saveRequirement}
          readOnly={!canEdit}
          rows={8}
          placeholder="What does the prospect want to see in the trial?"
          className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-purple-500 resize-y placeholder-gray-400 bg-white min-h-[12rem]"
        />
        {saving && <p className="text-[11px] text-gray-400 mt-1">Saving…</p>}
        {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}
      </div>
      {useCases.length > 0 ? (
        <div className="overflow-x-auto border-t border-gray-100">
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr className="text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                <th className="pl-4 py-2" /><th className="px-3 py-2">Use case</th><th className="px-3 py-2">Module</th><th className="px-3 py-2">Form / template ID</th><th className="px-3 py-2">Assigned to (client)</th><th className="px-3 py-2">Status</th><th />
              </tr>
            </thead>
            {useCases.map((u, i) => <UseCaseRow key={u.id} index={i} useCase={u} trialId={trialId} modules={modules} canEdit={canEdit} onRemoved={() => setUseCases(prev => prev.filter(x => x.id !== u.id))} />)}
          </table>
        </div>
      ) : <p className="border-t border-gray-100 px-4 py-4 text-xs text-gray-400">No use cases yet.{canEdit ? ' Add one for each checklist, audit or form you build for them. To add many at once, copy the rows from Taqtics, click Add use case and paste them into the row.' : ''}</p>}
    </div>
  )
}
