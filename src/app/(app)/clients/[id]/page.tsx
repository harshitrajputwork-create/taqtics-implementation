import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import StatusBadge from '@/components/StatusBadge'
import PlanTimeline from './PlanTimeline'
import { parsePlanDayRange } from './plan-dates'
import DeviationLogSection from './DeviationLogSection'
import HandoverSection from './HandoverSection'
import GrowthTab from './GrowthTab'
import StoreCountsTab from './StoreCountsTab'
import ActivityLog from './ActivityLog'
import ClientMetaEditor, { TicketSizeBadge } from './ClientMetaEditor'
import DeleteClientButton from './DeleteClientButton'
import { ActionChecklist } from './NextActions'
import { clientActions } from '@/lib/client-actions'
import ClientSpocs from './ClientSpocs'
import ClientNotes from './ClientNotes'
import ClientLifecycle from './ClientLifecycle'
import ClientScope from './ClientScope'
import DeliveryWorkflow from './DeliveryWorkflow'
import { scopeTaskDone, stepBlockedReason, type DeliveryRecord, type ClientDependency, type GoLiveReport, type ReportShare } from '@/lib/cof-workflow'
import type { ClientScopeRecord } from '@/lib/cof-types'
import ScrollToHashHighlight from '@/components/ScrollToHashHighlight'
import RefreshButton from '@/components/RefreshButton'
import FirstLoginGuideButton from '@/components/FirstLoginGuideButton'
import AccountFlag from '@/components/AccountFlag'
import { formatDate, effectiveStatus, getInitials, todayIso } from '@/lib/utils'
import { ArrowLeft, MapPin, Boxes, ExternalLink, UserRound, CalendarDays, Clock3, Store } from 'lucide-react'
import { countryClock } from '@/lib/timezones'
import { scopeLocationCount } from '@/lib/ticket-size'
import { SIGNED_COF_BUCKET } from '@/lib/signed-cof'
import { PlanIcon, GrowthIcon, ClientUpdateIcon, HandoverIcon, CompleteIcon } from '@/components/icons'
import type { Client, PlanStep, DeviationLogEntry, RolloutConfirmation, Profile, UseCase, ClientUseCase, ActivityEntry, ConfigOption, ClientSpoc, ClientNoteEntry, StoreCount } from '@/lib/types'

import { recordTitle } from '@/lib/page-title'

export function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return params.then(({ id }) => recordTitle('clients', id))
}

export default async function ClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string }>
}) {
  const { id }  = await params
  const { tab } = await searchParams
  // Notes and activity sit on the plan page; older ?tab=notes and ?tab=activity links land there too.
  const activeTab = tab === 'growth' || tab === 'stores' ? tab : 'plan'

  let profile: Profile | null = null
  let typedClient: Client
  let typedSteps: PlanStep[]
  let typedLog: DeviationLogEntry[]
  let typedRollout: RolloutConfirmation | null = null
  let canEdit = false
  let useCases: UseCase[] = []
  let clientUseCases: ClientUseCase[] = []
  let activityLog: ActivityEntry[] = []
  let members: Profile[] = []
  let configOptions: ConfigOption[] = []
  let clientSpocs: ClientSpoc[] = []
  let clientNotes: ClientNoteEntry[] = []
  let currentUserId: string | null = null
  let clientScope: ClientScopeRecord | null = null
  let delivery: DeliveryRecord | null = null
  let dependencies: ClientDependency[] = []
  let goLiveReport: GoLiveReport | null = null
  let reportShare: ReportShare | null = null
  let signedCofStored = false

  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const [{ data: p, error: profileError }, { data: client, error: clientError }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase
      .from('clients')
      .select('*, owner:profiles!owner_id(id, full_name, email, role), flagger:profiles!flagged_by(full_name, email)')
      .eq('id', id)
      .maybeSingle(),
  ])
  if (profileError || clientError) throw new Error('Could not load the client. Try again.')
  profile = p
  if (!client) notFound()

  // Fetch all secondary data in parallel
  const [
    { data: planSteps, error: planStepsError },
    { data: deviationLog, error: deviationLogError },
    { data: rollout, error: rolloutError },
    { data: ucGlobal, error: ucGlobalError },
    { data: ucIndustry, error: ucIndustryError },
    { data: cuc, error: cucError },
    { data: actLog, error: actLogError },
    { data: mem, error: memError },
    { data: opts, error: optsError },
    { data: spocs, error: spocsError },
    { data: notesRows, error: notesRowsError },
    { data: scopeRecord, error: scopeError },
  ] = await Promise.all([
    supabase.from('plan_steps').select('*').eq('client_id', id).order('step_order'),
    supabase.from('deviation_log').select('*, author:profiles!author_id(id, full_name, email)').eq('client_id', id).order('created_at', { ascending: false }),
    supabase.from('rollout_confirmations').select('*').eq('client_id', id).maybeSingle(),
    // Two separate .eq()/.is() queries instead of one .or() filter string —
    // industry names contain '&', '(', ')' which are structurally meaningful
    // in PostgREST's filter grammar and break when interpolated into .or().
    supabase.from('use_cases').select('*').is('industry_tag', null),
    client.industry
      ? supabase.from('use_cases').select('*').eq('industry_tag', client.industry)
      : Promise.resolve({ data: [] as UseCase[], error: null }),
    supabase.from('client_use_cases').select('*, use_case:use_cases(*)').eq('client_id', id),
    supabase.from('activity_log').select('*').eq('client_id', id).order('created_at', { ascending: false }).limit(50),
    supabase.from('profiles').select('id, full_name, email, role').in('role', ['admin', 'member']).order('full_name'),
    supabase.from('config_options').select('*').order('sort_order'),
    supabase.from('client_spocs').select('*').eq('client_id', id).order('sort_order'),
    supabase.from('client_notes').select('*').eq('client_id', id).order('created_at', { ascending: false }),
    p?.role === 'admin' || p?.role === 'member'
      ? supabase.from('client_scope').select('*').eq('client_id', id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])

  if ([planStepsError, deviationLogError, rolloutError, ucGlobalError, ucIndustryError, cucError, actLogError, memError, optsError, spocsError, notesRowsError].some(Boolean)) {
    throw new Error('Could not load the client details. Try again.')
  }
  // Existing clients remain readable during rollout of the optional scope
  // table. Other query failures must not silently hide a saved scope.
  if (scopeError && !['42P01', 'PGRST205'].includes(scopeError.code)) {
    throw new Error('Could not load the COF scope. Try again.')
  }
  clientScope = scopeRecord as ClientScopeRecord | null
  if (clientScope?.source.sha256) {
    // A failed lookup only hides the viewer; the page still loads.
    const { data: stored } = await supabase.storage.from(SIGNED_COF_BUCKET).list(id, { search: clientScope.source.sha256, limit: 1 })
    signedCofStored = !!stored?.length
  }
  if (clientScope) {
    const [deliveryResult, dependencyResult, reportResult, shareResult] = await Promise.all([
      supabase.from('client_delivery').select('*').eq('client_id', id).maybeSingle(),
      supabase.from('client_dependencies').select('*').eq('client_id', id).order('dependency_key'),
      supabase.from('go_live_reports').select('*').eq('client_id', id).maybeSingle(),
      supabase.from('go_live_report_shares').select('client_id, sent_on, sent_to, acknowledged_on').eq('client_id', id).maybeSingle(),
    ])
    if ([deliveryResult.error, dependencyResult.error, reportResult.error].some(Boolean)) throw new Error('Could not load the COF workflow. Apply the latest database migration and try again.')
    delivery = deliveryResult.data as DeliveryRecord | null
    dependencies = (dependencyResult.data || []) as ClientDependency[]
    goLiveReport = reportResult.data as GoLiveReport | null
    reportShare = shareResult.data as ReportShare | null
  }

  let storeCounts: StoreCount[] = []
  if (activeTab === 'stores') {
    const { data, error } = await supabase.from('store_counts').select('client_id, snapshot_date, functional, non_functional, total').eq('client_id', id).order('snapshot_date', { ascending: false })
    if (error) throw new Error('Could not load the store counts. Try again.')
    storeCounts = (data ?? []) as StoreCount[]
  }

  useCases = [...((ucGlobal ?? []) as UseCase[]), ...((ucIndustry ?? []) as UseCase[])]
  clientUseCases = (cuc ?? []) as ClientUseCase[]
  activityLog = (actLog ?? []) as ActivityEntry[]
  members = (mem ?? []) as Profile[]
  configOptions = (opts ?? []) as ConfigOption[]

  typedClient  = client as Client
  typedSteps   = (planSteps ?? []) as PlanStep[]
  typedLog     = (deviationLog ?? []) as DeviationLogEntry[]
  typedRollout = rollout as RolloutConfirmation | null
  clientSpocs  = (spocs ?? []) as ClientSpoc[]
  clientNotes  = (notesRows ?? []) as ClientNoteEntry[]
  currentUserId = user.id
  canEdit =
    profile?.role === 'admin' ||
    (profile?.role === 'member' && client.owner_id === user.id)

  // Only the current scope sheet format is supported; there are no older records to show.
  const signedScope = clientScope?.scope.version === 2 ? clientScope : null
  const owner = typedClient.owner as Profile | null
  const isAdmin = profile?.role === 'admin'
  const { status: headerStatus, overdueDays } = effectiveStatus(
    typedClient.is_handed_over,
    typedClient.status_override,
    typedClient.kickoff_date,
    typedSteps.map((s) => ({ status: s.status, ideated_day_range: s.ideated_day_range })),
  )

  const { actions, progress } = clientActions({
    steps: typedSteps,
    kickoff: typedClient.kickoff_date,
    isHandedOver: typedClient.is_handed_over,
    signed: signedScope ? { days: signedScope.scope.implementationDays, delivery, dependencies, report: goLiveReport, fileStored: signedCofStored } : undefined,
    today: todayIso(),
  })

  return (
    <div className="tracker-page p-4 sm:p-6 lg:p-8 w-full">
      <ScrollToHashHighlight />
      {/* Back link */}
      <Link
        href="/dashboard"
        className="md:hidden flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-5 w-fit"
      >
        <ArrowLeft className="w-4 h-4" />
        Overview
      </Link>

      {/* Client header */}
      <div className="account-heading flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4">
        <div className="flex-1 min-w-0 flex items-start gap-3">
          <span className="company-avatar company-avatar-large">{getInitials(typedClient.name)}</span>
          <div className="min-w-0 flex-1 space-y-2">
            {/* Name and its actions */}
            <div className="flex items-center gap-1 flex-wrap">
              <h1 className="text-2xl font-semibold text-gray-900 mr-1">{typedClient.name}</h1>
              <ClientMetaEditor
                client={typedClient}
                members={members}
                configOptions={configOptions}
                canEdit={canEdit}
                isAdmin={isAdmin}
                compact
                signedScope={!!clientScope}
                scopeLocations={signedScope ? scopeLocationCount(signedScope.scope) : null}
              />
              <AccountFlag kind="client" id={id} name={typedClient.name} state={typedClient} canEdit={profile?.role === 'admin' || profile?.role === 'member'} size="md" />
              {isAdmin && <DeleteClientButton clientId={id} clientName={typedClient.name} taskCount={typedSteps.length} hasSignedFile={signedCofStored} />}
            </div>
            {typedClient.flagged && typedClient.flag_note && <p className="text-sm font-medium text-red-600 whitespace-pre-wrap break-words">{typedClient.flag_note}</p>}
            {/* Status chips and details on one row */}
            <div className="flex items-center gap-x-3 gap-y-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
              <StatusBadge status={headerStatus} overdueDays={overdueDays} />
              {typedClient.ticket_size && <TicketSizeBadge size={typedClient.ticket_size} className="h-7 px-2.5" />}
              {typedClient.account_url && (
                <a
                  href={typedClient.account_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-xs text-blue-600 hover:text-blue-700 font-medium bg-blue-50 hover:bg-blue-100 rounded-full transition-colors max-w-[220px]"
                >
                  <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
                  <span className="truncate">
                    {(() => { try { return new URL(typedClient.account_url).hostname } catch { return typedClient.account_url } })()}
                  </span>
                </a>
              )}
              </div>
              <div className="flex items-center gap-x-2 gap-y-1 text-sm text-gray-500 flex-wrap">
              {[
                typedClient.industry && <span key="industry">{typedClient.industry}</span>,
                typedClient.company_size && <span key="size">{typedClient.company_size}</span>,
                typedClient.country && <span key="country" className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{typedClient.country}</span>,
                countryClock(typedClient.country) && <span key="clock" className="flex items-center gap-1 text-xs text-indigo-600"><Clock3 className="w-3 h-3" aria-hidden="true" />{countryClock(typedClient.country)?.replace(' local time', '')}</span>,
              ].filter(Boolean).flatMap((item, i) => i ? [<span key={`dot${i}`} className="text-gray-300" aria-hidden="true">·</span>, item] : [item])}
              </div>
            </div>
            {/* Modules in scope */}
            {typedClient.modules && typedClient.modules.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <Boxes className="w-3.5 h-3.5 text-gray-400" aria-label="Modules" />
                {typedClient.modules.map((m) => (
                  <span key={m} className="inline-flex items-center h-6 px-2.5 text-xs bg-gray-100 text-gray-600 rounded-full">{m}</span>
                ))}
              </div>
            )}
            {typedClient.notes && (
              <p className="text-sm text-gray-400 max-w-xl">{typedClient.notes}</p>
            )}
          </div>
        </div>

        {/* Export buttons */}
        <div className="tracker-account-actions flex items-center flex-wrap gap-2 w-full md:w-auto">
          <RefreshButton />
          <FirstLoginGuideButton accountUrl={typedClient.account_url} className="flex-1 md:flex-none" />
          <Link
            href={`/clients/${id}/client-update`}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium flex-1 md:flex-none"
          >
            <ClientUpdateIcon className="w-4 h-4" />
            Client update
          </Link>
        </div>
      </div>

      <div className="account-summary">
        <div><span className="flex items-center gap-1.5"><UserRound className="w-3.5 h-3.5" />Implementation owner</span><strong>{owner?.full_name || owner?.email || 'Unassigned'}</strong></div>
        <div><span className="flex items-center gap-1.5"><CalendarDays className="w-3.5 h-3.5" />Kickoff</span><strong>{clientScope && !delivery?.fee_received_on ? 'Awaiting fee receipt' : formatDate(typedClient.kickoff_date)}</strong></div>
        <div><span className="flex items-center gap-1.5"><CompleteIcon className="w-3.5 h-3.5" />Plan completion</span><strong>{typedSteps.filter(s => s.status === 'done').length} / {typedSteps.length} tasks</strong></div>
      </div>
      {/* Handover banner */}
      {typedClient.is_handed_over && (
        <div className="bg-violet-50 border border-violet-200 rounded-xl px-5 py-4 mb-6 flex items-center gap-3">
          <HandoverIcon className="w-5 h-5 text-violet-600 flex-shrink-0" />
          <p className="text-sm text-violet-700">
            This account was handed over to{' '}
            <strong>{typedClient.handed_over_to_kam}</strong> on{' '}
            {formatDate(typedClient.handover_date)}.
            {goLiveReport && <>{' '}<Link href={`/clients/${id}/go-live-report`} className="underline hover:no-underline">
              View Go-Live Report
            </Link></>}
          </p>
        </div>
      )}

      {/* Tab nav */}
      <div className="account-tabs flex gap-1 mb-6 border-b border-gray-200">
        {[
          { value: 'plan', label: `${signedScope?.scope.implementationDays || Math.ceil(Math.max(30, ...typedSteps.map((step) => parsePlanDayRange(step.ideated_day_range)?.endDay ?? 1)) / 5) * 5}-day plan`, icon: PlanIcon },
          { value: 'growth', label: 'Growth', icon: GrowthIcon },
          { value: 'stores', label: 'Store count', icon: Store },
        ].map(({ value, label, icon: Icon }) => (
          <Link
            key={value}
            aria-current={activeTab === value ? 'page' : undefined}
            href={value === 'plan' ? `/clients/${id}` : `/clients/${id}?tab=${value}`}
            data-tour={`tab-${value}`}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
              activeTab === value
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <Icon className="w-4 h-4" />{label}
          </Link>
        ))}
      </div>

      {/* Tab content */}
      {activeTab === 'stores' ? (
        <StoreCountsTab counts={storeCounts} accountUrl={typedClient.account_url} today={todayIso()} />
      ) : activeTab === 'growth' ? (
        <div data-tour="growth-tab">
          <GrowthTab
            clientId={id}
            industry={typedClient.industry}
            useCases={useCases}
            clientUseCases={clientUseCases}
            canEdit={canEdit}
          />
        </div>
      ) : (
        <div className="flex flex-col xl:flex-row gap-6 xl:items-start">
          {/* Left: Plan timeline — fills all remaining space */}
          <div className="flex-1 min-w-0 space-y-8">
            <div id="plan" className="scroll-mt-24">
            <PlanTimeline
              steps={typedSteps}
              clientId={id}
              canEdit={canEdit}
              kickoffDate={typedClient.kickoff_date}
              signedDays={signedScope?.scope.implementationDays || undefined}
              blockedSteps={signedScope ? Object.fromEntries(typedSteps.map(step => [step.id, stepBlockedReason(step, delivery, goLiveReport)])) : undefined}
            />
            </div>
            {signedScope && <DeliveryWorkflow clientId={id} scope={signedScope.scope} delivery={delivery} dependencies={dependencies} report={goLiveReport} share={reportShare} taskDone={scopeTaskDone(typedSteps)} openTasks={typedSteps.filter(step => step.status !== 'done' && !step.scope_item_ids?.some(ref => ref === 'go-live-report' || ref === 'handover')).length} canEdit={canEdit} parts={['setup']} />}
            <DeviationLogSection
              entries={typedLog}
              clientId={id}
              canEdit={canEdit}
              members={members}
            />
            {/* Reference: the agreed scope and signed file sit below the work. */}
            {signedScope && <div id="cof-scope" className="scroll-mt-24"><ClientScope record={signedScope} canEdit={canEdit} fileStored={signedCofStored} /></div>}
            {signedScope && <DeliveryWorkflow clientId={id} scope={signedScope.scope} delivery={delivery} dependencies={dependencies} report={goLiveReport} share={reportShare} taskDone={scopeTaskDone(typedSteps)} openTasks={typedSteps.filter(step => step.status !== 'done' && !step.scope_item_ids?.some(ref => ref === 'go-live-report' || ref === 'handover')).length} canEdit={canEdit} parts={['exclusions']} />}
            <div id="activity" className="scroll-mt-24"><ActivityLog entries={activityLog} /></div>
          </div>

          {/* Right: actions, contacts and notes. It scrolls with the page, so there is only one scrollbar. */}
          <div className="w-full xl:w-80 flex-shrink-0 space-y-4">
            <ActionChecklist actions={actions} progress={progress} />
            <div id="journey" className="scroll-mt-24">
            <ClientLifecycle
              client={typedClient}
              owner={owner}
              canEdit={canEdit}
              configOptions={configOptions}
              handoverBlocked={clientScope && !goLiveReport ? 'Save the Go-Live Report before handing over this client.' : null}
            />
            </div>
            <HandoverSection
              client={typedClient}
              rollout={typedRollout}
              canEdit={canEdit}
              goLiveExtra={signedScope ? <DeliveryWorkflow clientId={id} scope={signedScope.scope} delivery={delivery} dependencies={dependencies} report={goLiveReport} share={reportShare} taskDone={scopeTaskDone(typedSteps)} openTasks={typedSteps.filter(step => step.status !== 'done' && !step.scope_item_ids?.some(ref => ref === 'go-live-report' || ref === 'handover')).length} canEdit={canEdit} parts={['report']} compact /> : undefined}

            />
            <ClientSpocs
              spocs={clientSpocs}
              clientId={id}
              canEdit={canEdit}
            />
            <div id="notes" className="scroll-mt-24" data-tour="client-notes">
              <ClientNotes
                clientId={id}
                currentUserId={currentUserId}
                teamEntries={clientNotes.filter((n) => !n.is_personal)}
                personalEntries={clientNotes.filter((n) => n.is_personal && n.author_id === currentUserId)}
                members={members}
                canEdit={canEdit}
                canWritePersonal={profile?.role === 'admin' || profile?.role === 'member'}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

