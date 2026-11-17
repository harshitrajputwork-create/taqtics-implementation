import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import { formatDate } from '@/lib/utils'
import Link from 'next/link'
import type { Client, PlanStep, DeviationLogEntry, RolloutConfirmation, UseCase, ClientUseCase } from '@/lib/types'
import PrintButton from './PrintButton'
import { ArrowLeft } from 'lucide-react'
import BrandDocument from '@/components/brand/BrandDocument'
import { DocSection, DocTable, StatusBadge } from '@/components/brand/DocParts'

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

  let section = 0
  return (
    <BrandDocument
      toolbar={<>
        <Link href={`/clients/${id}`} className="inline-flex items-center gap-2"><ArrowLeft className="w-4 h-4" aria-hidden="true" />Back to client</Link>
        <div className="flex flex-wrap items-center gap-3">
          <span className="tq-pill" aria-current="page">Client-safe · no internal data</span>
          <PrintButton clientName={typedClient.name} />
        </div>
      </>}
      label="Onboarding Update"
      eyebrow="Onboarding update"
      title={typedClient.name}
      subtitle={[typedClient.industry, typedClient.company_size].filter(Boolean).join(' · ') || undefined}
      meta={[
        ['Kickoff', formatDate(typedClient.kickoff_date)],
        ['Go-live', typedRollout ? formatDate(typedRollout.confirmed_date) : 'To be confirmed'],
        ['Progress', `${doneCount} of ${typedSteps.length} tasks done`],
        ['Prepared', generatedOn],
      ]}
      footerNote={`Confidential · prepared for ${typedClient.name}`}
    >
      {typedSteps.length > 0 && (
        <DocSection number={++section} eyebrow="Plan" title="Onboarding Plan">
          <DocTable minWidth={520} head={<><th>Task</th><th>Planned</th><th>Status</th></>}>
            {typedSteps.map((step) => {
              const dates = plannedVsActual(typedClient.kickoff_date, step.ideated_day_range, step.status, step.real_date_completed)
              return (
                <tr key={step.id}>
                  <td className="tq-strong">{step.step_name}{step.notes_client_visible && step.notes && <span className="tq-sub">{step.notes}</span>}</td>
                  <td className="tq-muted">{dates ? <>{dates.planned}{dates.outcome && <span className="tq-sub" style={dates.late ? { color: '#B54708' } : undefined}>{dates.outcome}</span>}</> : '—'}</td>
                  <td><StatusBadge tone={step.status === 'done' ? 'success' : step.status === 'in_progress' ? 'info' : 'neutral'}>{stepStageLabel[step.status]}</StatusBadge></td>
                </tr>
              )
            })}
          </DocTable>
        </DocSection>
      )}

      {typedLog.length > 0 && (
        <DocSection number={++section} eyebrow="Updates" title="Updates and Notes">
          <ul className="tq-list">
            {typedLog.map((entry) => (
              <li key={entry.id} data-pdf-block className="tq-callout">
                <p className="tq-caption">{formatDate(entry.created_at)}</p>
                <p className="tq-text mt-1">{entry.note}</p>
              </li>
            ))}
          </ul>
        </DocSection>
      )}

      {(usingItems.length > 0 || notYetItems.length > 0) && (
        <DocSection number={++section} eyebrow="Use cases" title="Use Cases">
          {usingItems.length > 0 && (
            <div className="mb-6">
              <h3 className="tq-h3 mb-2">In place</h3>
              <ul className="space-y-3">
                {usingItems.map((uc) => (
                  <li key={uc.id} data-pdf-block className="flex items-start gap-3">
                    <StatusBadge tone="success">In use</StatusBadge>
                    <div><p className="tq-strong">{uc.title}</p>{uc.description && <p className="tq-caption">{uc.description}</p>}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {notYetItems.length > 0 && (
            <div>
              <h3 className="tq-h3 mb-2">What else you could explore</h3>
              <ul className="space-y-3">
                {notYetItems.map((uc) => (
                  <li key={uc.id} data-pdf-block className="tq-callout">
                    <p className="tq-strong">{uc.title}</p>
                    {uc.description && <p className="tq-caption">{uc.description}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DocSection>
      )}

      {typedClient.is_handed_over && (
        <div data-pdf-block className="tq-callout">
          <p className="tq-text">Onboarding is complete. <strong className="tq-strong">{typedClient.csm_name || typedClient.handed_over_to_kam}</strong> is your Customer Success Manager from <strong className="tq-strong">{formatDate(typedClient.handover_date)}</strong>.</p>
        </div>
      )}
    </BrandDocument>
  )
}
