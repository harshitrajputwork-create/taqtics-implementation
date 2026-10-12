'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, ListChecks, Loader2, LockKeyhole } from 'lucide-react'
import type { CofScope } from '@/lib/cof-types'
import type { ClientDependency, DeliveryRecord, GoLiveReport } from '@/lib/cof-workflow'
import { stepBlockedReason } from '@/lib/cof-workflow'
import type { PlanStep, StepStatus } from '@/lib/types'
import { sandboxStepAction } from '../actions'

export default function SandboxPlan({ clientId, scope, delivery, dependencies, report, steps }: {
  clientId: string; scope: CofScope; delivery: DeliveryRecord | null; dependencies: ClientDependency[]; report: GoLiveReport | null; steps: PlanStep[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const done = steps.filter(step => step.status === 'done').length

  function update(step: PlanStep, status: StepStatus) {
    setError(''); setSaved('')
    startTransition(async () => {
      try { await sandboxStepAction(clientId, step.id, status); setSaved(`${step.step_name} updated.`); router.refresh() }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save the task.') }
    })
  }

  return <section id="implementation-plan" className="form-section space-y-4" aria-labelledby="plan-title">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="plan-title" className="flex items-center gap-2 text-lg font-semibold text-gray-900"><ListChecks className="h-5 w-5 text-gray-500" />{scope.implementationDays}-day implementation plan</h2><p className="mt-1 text-sm text-gray-600">Tasks follow the uploaded scope. Required inputs must be received before dependent work starts.</p></div><span className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-600">{done} of {steps.length} complete</span></div>
    <div className="h-1.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-label="Implementation progress" aria-valuenow={done} aria-valuemin={0} aria-valuemax={steps.length}><div className="h-full rounded-full bg-blue-600" style={{ width: `${steps.length ? done / steps.length * 100 : 0}%` }} /></div>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {saved && <p role="status" className="flex items-center gap-2 text-sm text-green-700"><CheckCircle2 className="h-4 w-4" />{saved}</p>}
    <ol className="divide-y divide-gray-100">{steps.map((step, index) => {
      const reason = stepBlockedReason(step, delivery, dependencies, report, scope)
      return <li key={step.id} className="py-4 first:pt-0 last:pb-0"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="text-sm font-medium text-gray-900">{index + 1}. {step.step_name}</p><p className="mt-1 text-xs text-gray-500">{step.ideated_day_range}</p></div><label className="flex items-center gap-2"><span className="sr-only">Status for {step.step_name}</span>{pending && <Loader2 className="h-4 w-4 animate-spin text-gray-500" />}<select disabled={pending || Boolean(reason)} value={step.status} onChange={event => update(step, event.target.value as StepStatus)} className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-500"><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="done">Done</option></select></label></div><p className="mt-2 text-sm leading-relaxed text-gray-600">{step.description}</p>{reason && <p className="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800"><LockKeyhole className="mt-0.5 h-3.5 w-3.5" />{reason}</p>}</li>
    })}</ol>
  </section>
}
