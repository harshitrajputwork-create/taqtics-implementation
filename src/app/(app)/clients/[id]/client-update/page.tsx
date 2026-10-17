import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import { formatDate } from '@/lib/utils'
import Link from 'next/link'
import type { Client, PlanStep, DeviationLogEntry, RolloutConfirmation, UseCase, ClientUseCase } from '@/lib/types'
import PrintButton from './PrintButton'
import { ArrowLeft, Circle, CircleDashed, Compass } from 'lucide-react'
import { ClientUpdateIcon, PlanIcon, NotesIcon, GrowthIcon, CompleteIcon } from '@/components/icons'

import { recordTitle } from '@/lib/page-title'
import { plannedVsActual } from '../plan-dates'

export function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return params.then(({ id }) => recordTitle('clients', id, 'Client update'))
}

const stepStageLabel: Record<string, string> = {
  done:        'Complete',
  in_progress: 'In progress',
  not_started: 'Coming up',
}

export default async function ClientUpdatePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  let typedClient: Client
  let typedSteps: PlanStep[]
  let typedLog: DeviationLogEntry[]
  let typedRollout: RolloutConfirmation | null
  let usingItems: UseCase[] = []
  let notYetItems: UseCase[] = []

  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const { data: client, error: clientError } = await supabase
    .from('clients')
    .select('*, owner:profiles!owner_id(id, full_name, email)')
    .eq('id', id)
    .maybeSingle()
  if (clientError) throw new Error('Could not load the client. Try again.')
  if (!client) notFound()

  const { data: planSteps, error: planStepsError } = await supabase
    .from('plan_steps').select('*').eq('client_id', id).order('step_order')

  const { data: deviationLog, error: deviationLogError } = await supabase
    .from('deviation_log')
    .select('*')
    .eq('client_id', id)
    .eq('client_visible', true)
    .order('created_at', { ascending: true })

  const { data: rollout, error: rolloutError } = await supabase
    .from('rollout_confirmations').select('*').eq('client_id', id).maybeSingle()

  // Growth use cases — the full industry-matched catalog (same two-query
  // pattern as the Growth tab: industry names contain '&'/'(' which break
  // a .or() filter string), not just use_cases someone has explicitly
  // toggled. Otherwise "Could also explore" only ever shows use cases
  // that were toggled on then off, instead of every untried one.
  const [{ data: cuc, error: cucError }, { data: ucGlobal, error: ucGlobalError }, { data: ucIndustry, error: ucIndustryError }] = await Promise.all([
    supabase.from('client_use_cases').select('*, use_case:use_cases(*)').eq('client_id', id),
    supabase.from('use_cases').select('*').is('industry_tag', null),
    (client as Client).industry
      ? supabase.from('use_cases').select('*').eq('industry_tag', (client as Client).industry)
      : Promise.resolve({ data: [] as UseCase[], error: null }),
  ])

  if ([planStepsError, deviationLogError, rolloutError, cucError, ucGlobalError, ucIndustryError].some(Boolean)) {
    throw new Error('Could not load the report data. Try again.')
  }

  const clientUseCases = (cuc ?? []) as ClientUseCase[]
  const allUseCases = [...((ucGlobal ?? []) as UseCase[]), ...((ucIndustry ?? []) as UseCase[])]
  const usingIds = new Set(clientUseCases.filter((c) => c.is_using).map((c) => c.use_case_id))

  usingItems  = allUseCases.filter((uc) => usingIds.has(uc.id))
  notYetItems = allUseCases.filter((uc) => !usingIds.has(uc.id))

  typedClient  = client as Client
  typedSteps   = (planSteps ?? []) as PlanStep[]
  typedLog     = (deviationLog ?? []) as DeviationLogEntry[]
  typedRollout = rollout as RolloutConfirmation | null

  const doneCount = typedSteps.filter((s) => s.status === 'done').length
  const generatedOn = new Date().toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric',
  })

  return (
    <div className="report-page min-h-screen bg-white">
      {/* Print controls */}
      <div className="no-print bg-gray-900 text-white px-4 sm:px-8 py-4 flex flex-wrap gap-4 items-center justify-between">
        <div className="flex flex-wrap items-center gap-4">
          <Link href={`/clients/${id}`} className="inline-flex items-center gap-2 text-sm text-gray-300 hover:text-white transition-colors">
            <ArrowLeft className="w-4 h-4" />Back to client
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs bg-green-700 text-white rounded-full px-2.5 py-1 font-medium">Client-safe · no internal data</span>
          <PrintButton clientName={typedClient.name} />
        </div>
      </div>

      {/* Report content */}
      <div id="report-content" className="max-w-3xl mx-auto px-4 sm:px-8 py-8 sm:py-12">
        {/* Header */}
        <div className="border-b-2 border-gray-900 pb-6 mb-8">
          <p className="flex items-center gap-2 text-xs font-semibold text-gray-400 uppercase tracking-widest mb-2">
            <ClientUpdateIcon className="w-4 h-4" />Onboarding update · Taqtics
          </p>
          <h1 className="text-3xl font-semibold text-gray-900">{typedClient.name}</h1>
          <div className="flex flex-wrap items-center gap-4 mt-3 text-sm text-gray-500">
            {typedClient.industry && <span>{typedClient.industry}</span>}
            {typedClient.company_size && <><span>·</span><span>{typedClient.company_size}</span></>}
          </div>
          <p className="text-xs text-gray-400 mt-2">Prepared {generatedOn}</p>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-10">
          <div className="border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500 font-medium uppercase tracking-wide mb-1">Kickoff</p>
            <p className="font-semibold text-gray-900">{formatDate(typedClient.kickoff_date)}</p>
          </div>
          <div className="border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500 font-medium uppercase tracking-wide mb-1">Go-live</p>
            <p className="font-semibold text-gray-900">
              {typedRollout ? formatDate(typedRollout.confirmed_date) : 'To be confirmed'}
            </p>
          </div>
          <div className="border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-500 font-medium uppercase tracking-wide mb-1">Progress</p>
            <p className="font-semibold text-gray-900">{doneCount} / {typedSteps.length} tasks</p>
          </div>
        </div>

        {/* Steps */}
        <div className="mb-10">
          <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center gap-2"><PlanIcon className="w-5 h-5 text-gray-500" />Onboarding plan</h2>
          <div className="space-y-2">
            {typedSteps.map((step) => (
              <div
                data-pdf-block
                key={step.id}
                className={`flex items-center gap-4 px-5 py-3.5 rounded-xl border ${
                  step.status === 'done'
                    ? 'bg-green-50 border-green-200'
                    : step.status === 'in_progress'
                    ? 'bg-blue-50 border-blue-200'
                    : 'bg-white border-gray-200'
                }`}
              >
                {step.status === 'done' ? <CompleteIcon className="w-4 h-4 text-green-500 flex-shrink-0" /> : step.status === 'in_progress' ? <CircleDashed className="w-4 h-4 text-blue-500 flex-shrink-0" /> : <Circle className="w-4 h-4 text-gray-400 flex-shrink-0" />}
                <div className="flex-1">
                  <p className="text-sm font-medium text-gray-900">{step.step_name}</p>
                  {step.notes_client_visible && step.notes && (
                    <p className="text-xs text-gray-500 mt-0.5">{step.notes}</p>
                  )}
                </div>
                {(() => {
                  const dates = plannedVsActual(typedClient.kickoff_date, step.ideated_day_range, step.status, step.real_date_completed)
                  return dates && <span className="hidden sm:block text-xs text-right text-gray-500 flex-shrink-0">{dates.planned}{dates.outcome && <><br /><span className={dates.late ? 'text-amber-700' : 'text-gray-600'}>{dates.outcome}</span></>}</span>
                })()}
                <span className={`text-xs font-semibold flex-shrink-0 ${
                  step.status === 'done' ? 'text-green-700' :
                  step.status === 'in_progress' ? 'text-blue-700' : 'text-gray-400'
                }`}>
                  {stepStageLabel[step.status]}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Client-visible deviation notes */}
        {typedLog.length > 0 && (
          <div className="mb-10">
            <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center gap-2"><NotesIcon className="w-5 h-5 text-gray-500" />Updates & notes</h2>
            <div className="space-y-3">
              {typedLog.map((entry) => (
                <div key={entry.id} className="border border-gray-200 rounded-xl px-5 py-4">
                  <p className="text-xs text-gray-400 mb-1">
                    {new Date(entry.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                  <p className="text-sm text-gray-700">{entry.note}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Growth section */}
        {(usingItems.length > 0 || notYetItems.length > 0) && (
          <div className="mb-10">
            <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center gap-2"><GrowthIcon className="w-5 h-5 text-gray-500" />Use cases</h2>

            {usingItems.length > 0 && (
              <div className="mb-5">
                <h3 className="text-sm font-semibold text-gray-600 mb-3">Use cases in place</h3>
                <div className="space-y-2">
                  {usingItems.map((uc) => (
                    <div key={uc.id} className="flex items-start gap-3 px-4 py-3 bg-green-50 border border-green-200 rounded-xl">
                      <CompleteIcon className="w-4 h-4 text-green-500 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-sm font-medium text-gray-900">{uc.title}</p>
                        {uc.description && <p className="text-xs text-gray-500 mt-0.5">{uc.description}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {notYetItems.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-gray-600 mb-3">What else you could explore</h3>
                <div className="space-y-2">
                  {notYetItems.map((uc) => (
                    <div key={uc.id} className="flex items-start gap-3 px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl">
                      <Compass className="w-4 h-4 text-gray-400 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-sm font-medium text-gray-900">{uc.title}</p>
                        {uc.description && <p className="text-xs text-gray-500 mt-0.5">{uc.description}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Rollout / handover */}
        {typedClient.is_handed_over && (
          <div className="mb-10">
            <div className="border-2 border-violet-200 rounded-xl px-5 py-4 bg-violet-50">
              <p className="text-sm text-violet-800">
                Onboarding complete. <strong>{typedClient.handed_over_to_kam}</strong> is your account manager from{' '}
                <strong>{formatDate(typedClient.handover_date)}</strong>.
              </p>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="border-t border-gray-200 pt-6 mt-8">
          <p className="text-xs text-gray-400 text-center">
            Prepared by Taqtics · {generatedOn}
          </p>
        </div>
      </div>
    </div>
  )
}
