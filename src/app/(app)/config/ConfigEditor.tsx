'use client'

import { actionErrorMessage } from '@/lib/action-error'

import { useState, useTransition, useEffect } from 'react'
import { SquarePen, Save, X, Trash2, ListPlus, ArrowUp, ArrowDown } from 'lucide-react'
import {
  updateTemplateStepAction,
  deleteTemplateStepAction,
  addTemplateStepAction,
  reorderTemplateStepsAction,
} from './actions'

export interface TemplateStep {
  id: string
  step_order: number
  step_name: string
  ideated_day_range: string
  description: string | null
}

function StepTemplateRow({
  step, onDeleted, onMoveUp, onMoveDown, isFirst, isLast, moving,
}: {
  step: TemplateStep
  onDeleted: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  isFirst: boolean
  isLast: boolean
  moving: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName]       = useState(step.step_name)
  const [range, setRange]     = useState(step.ideated_day_range)
  const [desc, setDesc]       = useState(step.description ?? '')
  const [isPending, start]    = useTransition()
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (!editing) { setName(step.step_name); setRange(step.ideated_day_range); setDesc(step.description ?? '') } }, [step, editing])

  function save() {
    if (!name.trim() || !range.trim() || isPending) return
    setError(null)
    start(async () => {
      try { await updateTemplateStepAction(step.id, name, range, desc); setEditing(false) }
      catch (error) { setError(actionErrorMessage(error, 'Could not save the step.')) }
    })
  }

  function discard() {
    setName(step.step_name)
    setRange(step.ideated_day_range)
    setDesc(step.description ?? '')
    setEditing(false)
  }

  function remove() {
    if (!confirm(`Delete step "${step.step_name}"? This only affects future clients.`)) return
    setError(null)
    start(async () => {
      try { await deleteTemplateStepAction(step.id); onDeleted() }
      catch (error) { setError(actionErrorMessage(error, 'Could not delete the step.')) }
    })
  }

  return (
    <div className="border border-gray-200 rounded-xl p-4 bg-white">
      {error && <p role="alert" className="text-sm text-red-600 mb-3">{error}</p>}
      {editing ? (
        <div className="space-y-3">
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="text-xs font-medium text-gray-500 mb-1 block">Step name</label>
              <input
                aria-label="Step name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500"
                autoFocus
              />
            </div>
            <div className="w-28">
              <label className="text-xs font-medium text-gray-500 mb-1 block">Day range</label>
              <input
                aria-label="Day range"
                value={range}
                onChange={(e) => setRange(e.target.value)}
                placeholder="D1 or D2-D5"
                className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-gray-500 mb-1 block">Description (optional)</label>
            <textarea
              aria-label="Step description"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              rows={2}
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-blue-500 text-gray-600"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={save}
              disabled={isPending || !name.trim() || !range.trim()}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-40 transition-colors"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              Save
            </button>
            <button onClick={discard} className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700 border border-gray-200 rounded-lg transition-colors">
              <X className="w-4 h-4" aria-hidden="true" />
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3">
          <div className="flex flex-col flex-shrink-0 mt-0.5">
            <button
              onClick={onMoveUp}
              disabled={isFirst || moving}
              title="Move up"
              aria-label={`Move ${step.step_name} up`}
              className="p-0.5 text-gray-400 hover:text-gray-700 disabled:opacity-20 disabled:hover:text-gray-400 transition-colors"
            >
              <ArrowUp className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              onClick={onMoveDown}
              disabled={isLast || moving}
              title="Move down"
              aria-label={`Move ${step.step_name} down`}
              className="p-0.5 text-gray-400 hover:text-gray-700 disabled:opacity-20 disabled:hover:text-gray-400 transition-colors"
            >
              <ArrowDown className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-shrink-0 w-16">
            <span className="text-xs font-mono font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              {step.ideated_day_range}
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-gray-900">{step.step_name}</p>
            {step.description && (
              <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{step.description}</p>
            )}
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              onClick={() => setEditing(true)}
              className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
              title="Edit step"
              aria-label={`Edit ${step.step_name}`}
            >
              <SquarePen className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              onClick={remove}
              disabled={isPending}
              className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-40"
              title="Delete step"
              aria-label={`Delete ${step.step_name}`}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function AddStepRow({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen]    = useState(false)
  const [name, setName]    = useState('')
  const [range, setRange]  = useState('')
  const [desc, setDesc]    = useState('')
  const [isPending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function add() {
    if (!name.trim() || !range.trim() || isPending) return
    setError(null)
    start(async () => {
      try {
        await addTemplateStepAction(name, range, desc)
        setName(''); setRange(''); setDesc(''); setOpen(false)
        onAdded()
      } catch (error) { setError(actionErrorMessage(error, 'Could not add the step.')) }
    })
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 px-4 py-3 border-2 border-dashed border-gray-200 rounded-xl text-sm text-gray-400 hover:border-blue-300 hover:text-blue-600 transition-colors w-full"
      >
        <ListPlus className="w-4 h-4" aria-hidden="true" />
        Add step
      </button>
    )
  }

  return (
    <div className="border-2 border-blue-200 rounded-xl p-4 bg-blue-50/40 space-y-3">
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <p className="text-sm font-semibold text-gray-700">New step</p>
      <div className="flex gap-3">
        <div className="flex-1">
          <label className="text-xs font-medium text-gray-500 mb-1 block">Step name</label>
          <input
            aria-label="New step name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Client sign-off"
            className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
            autoFocus
          />
        </div>
        <div className="w-28">
          <label className="text-xs font-medium text-gray-500 mb-1 block">Day range</label>
          <input
            aria-label="New step day range"
            value={range}
            onChange={(e) => setRange(e.target.value)}
            placeholder="D1 or D2-D5"
            className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono bg-white"
          />
        </div>
      </div>
      <div>
        <label className="text-xs font-medium text-gray-500 mb-1 block">Description (optional)</label>
        <textarea
          aria-label="New step description"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          rows={2}
          placeholder="What happens in this step…"
          className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white text-gray-600"
        />
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={add}
          disabled={isPending || !name.trim() || !range.trim()}
          className="flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-40 transition-colors"
        >
          <ListPlus className="w-4 h-4" aria-hidden="true" />
          Add step
        </button>
        <button onClick={() => setOpen(false)} className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700 border border-gray-200 rounded-lg transition-colors">
          <X className="w-4 h-4" aria-hidden="true" />Cancel
        </button>
      </div>
    </div>
  )
}

export default function ConfigEditor({ initialSteps, readOnly = false }: { initialSteps: TemplateStep[]; readOnly?: boolean }) {
  const [steps, setSteps] = useState(initialSteps)
  const [isPending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setSteps(initialSteps) }, [initialSteps])

  function move(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= steps.length) return
    const next = [...steps]
    ;[next[index], next[target]] = [next[target], next[index]]
    setSteps(next)
    setError(null)
    start(async () => {
      try { await reorderTemplateStepsAction(next.map((s) => s.id)) }
      catch (error) { setSteps(steps); setError(actionErrorMessage(error, 'Could not reorder the plan.')) }
    })
  }

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <fieldset disabled={readOnly} className="space-y-3 min-w-0">
      {steps.map((step, i) => (
        <StepTemplateRow
          key={step.id}
          step={step}
          onDeleted={() => setSteps((s) => s.filter((r) => r.id !== step.id))}
          onMoveUp={() => move(i, -1)}
          onMoveDown={() => move(i, 1)}
          isFirst={i === 0}
          isLast={i === steps.length - 1}
          moving={isPending}
        />
      ))}
      <AddStepRow onAdded={() => {}} />
      </fieldset>
    </div>
  )
}
