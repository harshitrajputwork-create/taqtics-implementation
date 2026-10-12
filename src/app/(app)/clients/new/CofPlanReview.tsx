'use client'

import { RotateCcw } from 'lucide-react'
import type { CofPlanStep } from '@/lib/cof-types'
import { dayRange as parsePlanDayRange } from '@/lib/validation'

const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm bg-white'

export default function CofPlanReview({ steps, onChange, onRegenerate, edited }: {
  steps: CofPlanStep[]
  onChange: (steps: CofPlanStep[]) => void
  onRegenerate: () => void
  edited: boolean
}) {
  function update(index: number, patch: Partial<CofPlanStep>) {
    onChange(steps.map((step, i) => i === index ? { ...step, ...patch } : step))
  }
  return (
    <section className="form-section space-y-4" aria-labelledby="cof-plan-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 id="cof-plan-title" className="font-semibold text-gray-900">Implementation plan <span className="font-normal text-gray-500 text-sm">· {steps.length} steps</span></h2><p className="mt-1 text-sm text-gray-500">Day 1 is the fee receipt date. Adjust task descriptions and dates within the signed period. Required scope tasks stay in the plan; additional work needs a separate scope request.</p></div>
        {edited && <button type="button" onClick={onRegenerate} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-600"><RotateCcw className="w-4 h-4" />Rebuild from scope</button>}
      </div>
      {steps.length === 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Add at least one step before creating the client.</p>}
      <ol className="space-y-3">
        {steps.map((step, index) => <li key={index} className="rounded-lg border border-gray-200 p-3 sm:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_130px] gap-3 items-end">
            <label className="block"><span className="block text-xs font-medium text-gray-600 mb-1.5">Step {index + 1}</span><input value={step.step_name} onChange={(e) => update(index, { step_name: e.target.value })} maxLength={200} required className={inputCls} /></label>
            <label className="block col-start-1 sm:col-auto"><span className="block text-xs font-medium text-gray-600 mb-1.5">Day range</span><input value={step.ideated_day_range} onChange={(e) => update(index, { ideated_day_range: e.target.value })} aria-label={`Day range for step ${index + 1}`} aria-invalid={!parsePlanDayRange(step.ideated_day_range)} placeholder="D1 or D2–D5" required className={inputCls} /></label>
          </div>
          {!parsePlanDayRange(step.ideated_day_range) && <p className="mt-2 text-xs text-red-600">Use D1 or a range such as D2–D5, with the earlier day first.</p>}
          <details className="mt-3"><summary className="cursor-pointer text-xs font-medium text-gray-600">Description</summary><label className="block mt-2"><span className="sr-only">Description for step {index + 1}</span><textarea rows={2} value={step.description} maxLength={5000} onChange={(e) => update(index, { description: e.target.value })} className={`${inputCls} resize-y`} /></label></details>
        </li>)}
      </ol>
    </section>
  )
}
