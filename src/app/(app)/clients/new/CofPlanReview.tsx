'use client'

import { useEffect, useRef } from 'react'
import { Lock, Plus, RotateCcw, Trash2 } from 'lucide-react'
import type { CofPlanStep, CofScope } from '@/lib/cof-types'
import { isRemovableStep } from '@/lib/cof-plan'
import { dayRange as parsePlanDayRange } from '@/lib/validation'
import DayRangeInput from '@/components/ui/DayRangeInput'

const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm bg-white'

export default function CofPlanReview({ steps, scope, onChange, onRegenerate, edited }: {
  steps: CofPlanStep[]
  scope: CofScope
  onChange: (steps: CofPlanStep[]) => void
  onRegenerate: () => void
  edited: boolean
}) {
  const total = scope.implementationDays || 30
  const list = useRef<HTMLOListElement>(null)
  const added = useRef(false)

  // Put the cursor in the name of a step that was just added.
  useEffect(() => {
    if (!added.current) return
    added.current = false
    list.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus()
  }, [steps.length])

  function update(index: number, patch: Partial<CofPlanStep>) {
    onChange(steps.map((step, i) => i === index ? { ...step, ...patch } : step))
  }
  function remove(index: number) {
    onChange(steps.filter((_, i) => i !== index))
  }
  function add() {
    added.current = true
    onChange([...steps, { step_name: '', description: '', ideated_day_range: `D1–D${total}`, step_order: steps.length + 1, scope_item_ids: [] }])
  }

  return (
    <section className="form-section space-y-4" aria-labelledby="cof-plan-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 id="cof-plan-title" className="font-semibold text-gray-900">Onboarding plan <span className="font-normal text-gray-500 text-sm">· {steps.length} steps</span></h2><p className="mt-1 text-sm text-gray-500">Day 1 is the fee receipt date. Rename, reschedule, add or delete tasks. Tasks for in-scope rows and the required onboarding stages stay.</p></div>
        {edited && <button type="button" onClick={onRegenerate} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-600"><RotateCcw className="w-4 h-4" />Rebuild from scope</button>}
      </div>
      <ol ref={list} className="space-y-3">
        {steps.map((step, index) => {
          const removable = isRemovableStep(step, scope)
          const range = parsePlanDayRange(step.ideated_day_range)
          return <li key={index} className="rounded-lg border border-gray-200 p-3 sm:p-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_190px_auto] gap-3 items-end">
              <label className="block"><span className="block text-xs font-medium text-gray-600 mb-1.5">Step {index + 1}{!step.scope_item_ids.length && <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-500">Added</span>}</span><input value={step.step_name} onChange={(e) => update(index, { step_name: e.target.value })} maxLength={200} required placeholder="What needs to happen?" className={inputCls} /></label>
              <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto"><span className="block text-xs font-medium text-gray-600 mb-1.5">Days</span><DayRangeInput value={step.ideated_day_range} total={total} onChange={(value) => update(index, { ideated_day_range: value })} aria-label={`Days for step ${index + 1}`} className={inputCls} /></div>
              <div className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto flex h-[38px] items-center">
                {removable
                  ? <button type="button" onClick={() => remove(index)} aria-label={`Delete step ${index + 1}${step.step_name ? `: ${step.step_name}` : ''}`} title="Delete step" className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                  : <span className="p-2 text-gray-300" title="Required by the signed COF, so it cannot be deleted"><Lock className="w-4 h-4" aria-hidden="true" /><span className="sr-only">Required step</span></span>}
              </div>
            </div>
            {(!range || range.endDay > total) && <p className="mt-2 text-xs text-red-600">Choose days within the {total}-day onboarding period.</p>}
            <details className="mt-3"><summary className="cursor-pointer text-xs font-medium text-gray-600">Description</summary><label className="block mt-2"><span className="sr-only">Description for step {index + 1}</span><textarea rows={2} value={step.description} maxLength={5000} onChange={(e) => update(index, { description: e.target.value })} className={`${inputCls} resize-y`} /></label></details>
          </li>
        })}
      </ol>
      <button type="button" onClick={add} disabled={steps.length >= 100} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-sm font-medium text-blue-600 hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"><Plus className="w-4 h-4" />Add step</button>
    </section>
  )
}
