import Link from 'next/link'
import { ArrowRight, Check, CircleAlert, CircleCheck, ListTodo } from 'lucide-react'
import type { ClientAction, ClientProgress } from '@/lib/client-actions'
import { formatDate } from '@/lib/utils'

function PeriodMeter({ progress }: { progress: ClientProgress }) {
  // After the Go-Live Report the period has served its purpose.
  if (progress.day === null || !progress.totalDays || progress.stages[3].done) return null
  const shown = Math.min(Math.max(progress.day, 0), progress.totalDays)
  const over = progress.day > progress.totalDays
  return (
    <div className="min-w-[180px]">
      <p className="text-xs text-gray-500"><span className={`font-semibold ${over ? 'text-red-600' : 'text-gray-900'}`}>{over ? 'Period ended' : `Day ${progress.day} of ${progress.totalDays}`}</span>{progress.endsOn && ` · ends ${formatDate(progress.endsOn)}`}</p>
      <div role="progressbar" aria-label="Onboarding period" aria-valuemin={0} aria-valuemax={progress.totalDays} aria-valuenow={shown} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100">
        <div className={`h-full rounded-full ${over ? 'bg-red-500' : 'bg-blue-600'}`} style={{ width: `${(shown / progress.totalDays) * 100}%` }} />
      </div>
    </div>
  )
}

/** The single most pressing action, shown under the client header on every tab. */
export function NextStepBanner({ clientId, actions, progress, onPlanTab }: { clientId: string; actions: ClientAction[]; progress: ClientProgress | null; onPlanTab: boolean }) {
  const [next] = actions
  // Anchors live on the plan tab; from other tabs, go there first.
  const to = (href: string) => onPlanTab ? href : `/clients/${clientId}${href}`
  if (!next) {
    return (
      <section aria-label="Next step" className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4">
        <p className="flex items-center gap-2 text-sm font-medium text-emerald-800"><CircleCheck className="h-5 w-5" aria-hidden="true" />Nothing to do on this client.</p>
        {progress && <PeriodMeter progress={progress} />}
      </section>
    )
  }
  return (
    <section aria-labelledby="next-step-title" className={`mb-5 flex flex-col gap-3 rounded-xl border bg-white px-5 py-3 sm:flex-row sm:items-center ${next.urgent ? 'border-amber-300 shadow-[inset_4px_0_0_#f59e0b]' : 'border-blue-200 shadow-[inset_4px_0_0_#2563eb]'}`}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <p className={`flex items-center gap-1.5 text-xs font-semibold ${next.urgent ? 'text-amber-700' : 'text-blue-700'}`}>
            {next.urgent ? <CircleAlert className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}Next step
          </p>
          <h2 id="next-step-title" className="text-base font-semibold text-gray-900">{next.label}</h2>
        </div>
        <p className="mt-0.5 text-sm text-gray-600">{next.detail}{actions.length > 1 && <> · <Link href={to('#todo')} className="font-medium text-blue-700 hover:underline">{actions.length - 1} more to do</Link></>}</p>
      </div>
      {progress && <PeriodMeter progress={progress} />}
      <Link href={to(next.href)} className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition-colors ${next.urgent ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
        {next.key === 'next' || next.key === 'overdue' ? 'Open plan' : 'Open'}<ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </section>
  )
}

/** Side-column checklist: onboarding stage and every open action. */
export function ActionChecklist({ actions, progress }: { actions: ClientAction[]; progress: ClientProgress | null }) {
  const current = progress?.stages.findIndex(stage => !stage.done) ?? -1
  return (
    <section id="todo" aria-labelledby="todo-title" className="rounded-xl border border-gray-200 bg-white p-4">
      <h2 id="todo-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><ListTodo className="h-4 w-4 text-gray-500" aria-hidden="true" />To do{actions.length > 0 && <span className="rounded-full bg-gray-100 px-2 text-xs font-medium text-gray-600">{actions.length}</span>}</h2>
      {progress && (
        <div className="mt-3">
          <p className="text-xs text-gray-500">{current === -1 ? 'Onboarding complete' : `Stage ${current + 1} of ${progress.stages.length}: ${progress.stages[current].label}`}</p>
          <ol className="mt-2 flex gap-1" aria-label="Onboarding stages">
            {progress.stages.map((stage, index) => (
              <li key={stage.label} title={stage.label} className={`h-1.5 flex-1 rounded-full ${stage.done ? 'bg-emerald-500' : index === current ? 'bg-blue-600' : 'bg-gray-200'}`}>
                <span className="sr-only">{stage.label}: {stage.done ? 'done' : index === current ? 'current' : 'not started'}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {actions.length === 0
        ? <p className="mt-3 flex items-center gap-1.5 text-sm text-emerald-700"><Check className="h-4 w-4" aria-hidden="true" />Nothing to do right now.</p>
        : <ul className="mt-3 divide-y divide-gray-100">
          {actions.map(action => (
            <li key={action.key}>
              <Link href={action.href} className="group flex gap-2.5 rounded-lg py-2.5 hover:bg-gray-50">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${action.urgent ? 'bg-amber-500' : 'bg-blue-500'}`} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-gray-900 group-hover:text-blue-700">{action.label}{action.urgent && <span className="sr-only"> (urgent)</span>}</span>
                  <span className="block text-xs text-gray-500">{action.detail}</span>
                </span>
                <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-gray-300 group-hover:text-blue-600" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>}
    </section>
  )
}
