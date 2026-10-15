import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import StatusBadge from '@/components/StatusBadge'
import PlanTimeline from './PlanTimeline'
import { parsePlanDayRange } from './plan-dates'
import DeviationLogSection from './DeviationLogSection'
import HandoverSection from './HandoverSection'
import GrowthTab from './GrowthTab'
import ActivityLog from './ActivityLog'
import ClientMetaEditor, { TicketSizeBadge } from './ClientMetaEditor'
import DeleteClientButton from './DeleteClientButton'
import { ActionChecklist, NextStepBanner } from './NextActions'
import { clientActions } from '@/lib/client-actions'
import ClientSpocs from './ClientSpocs'
import ClientNotes from './ClientNotes'
import ClientLifecycle from './ClientLifecycle'
import ClientScope from './ClientScope'
import DeliveryWorkflow from './DeliveryWorkflow'
import { stepBlockedReason, type DeliveryRecord, type ClientDependency, type GoLiveReport } from '@/lib/cof-workflow'
import { getMockCofWorkflow } from '@/lib/cof-workflow-demo'
import type { ClientScopeRecord } from '@/lib/cof-types'
import ScrollToHashHighlight from '@/components/ScrollToHashHighlight'
import RefreshButton from '@/components/RefreshButton'
import { MOCK_CONFIG_OPTIONS } from '@/lib/dev-config'
import { formatDate, effectiveStatus, getInitials, todayIso } from '@/lib/utils'
import { ArrowLeft, MapPin, Boxes, ExternalLink, Globe2, UserRound, CalendarDays, Milestone } from 'lucide-react'
import { scopeLocationCount } from '@/lib/ticket-size'
import { timezoneVsIst } from '@/lib/timezones'
import { SIGNED_COF_BUCKET } from '@/lib/signed-cof'
import { PlanIcon, GrowthIcon, ActivityIcon, NotesIcon, ClientUpdateIcon, JourneyReportIcon, HandoverIcon, CompleteIcon } from '@/components/icons'
import type { Client, PlanStep, DeviationLogEntry, RolloutConfirmation, Profile, UseCase, ClientUseCase, ActivityEntry, ConfigOption, ClientSpoc, ClientNoteEntry } from '@/lib/types'
import {
  IS_DEV_BYPASS, MOCK_PROFILE, MOCK_MEMBERS, getMockClient, getMockSteps,
  MOCK_DEVIATION_LOG, MOCK_ROLLOUT,
} from '@/lib/dev-mock'

export default async function ClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string }>
}) {
  const { id }  = await params
  const { tab } = await searchParams
  const activeTab = ['growth', 'activity', 'notes'].includes(tab ?? '') ? tab : 'plan'

  let profile = IS_DEV_BYPASS ? MOCK_PROFILE : null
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
  let personalNote = ''
  let clientNotes: ClientNoteEntry[] = []
  let currentUserId: string | null = null
  let clientScope: ClientScopeRecord | null = null
  let delivery: DeliveryRecord | null = null
  let dependencies: ClientDependency[] = []
  let goLiveReport: GoLiveReport | null = null
  let signedCofStored = false

  if (IS_DEV_BYPASS) {
    const workflow = getMockCofWorkflow(id)
    const mc = workflow?.client || getMockClient(id)
    if (!mc) notFound()
    typedClient = mc
    typedSteps  = workflow?.steps || getMockSteps(id)
    if (workflow) {
      clientScope = { client_id: id, source: workflow.source, scope: workflow.scope, warnings: [], imported_by: MOCK_PROFILE.id, imported_at: mc.created_at }
      delivery = workflow.delivery
      dependencies = workflow.dependencies
      goLiveReport = workflow.report
    }
    typedLog    = MOCK_DEVIATION_LOG.filter((e) => e.client_id === id)
    typedRollout = id === 'demo-client-1' ? MOCK_ROLLOUT : null
    canEdit = true
    currentUserId = MOCK_PROFILE.id
    members = MOCK_MEMBERS
    configOptions = MOCK_CONFIG_OPTIONS
  } else {
    const { supabase, user } = await getSessionUser()
    if (!user) redirect('/login')

    const [{ data: p, error: profileError }, { data: client, error: clientError }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).single(),
      supabase
        .from('clients')
        .select('*, owner:profiles!owner_id(id, full_name, email, role)')
        .eq('id', id)
        .maybeSingle(),
    ])
    if (profileError || clientError) throw new Error('Could not load the client. Please try again.')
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
      { data: pNote, error: pNoteError },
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
      supabase.from('personal_notes').select('content').eq('client_id', id).eq('user_id', user.id).maybeSingle(),
      supabase.from('client_notes').select('*').eq('client_id', id).order('created_at', { ascending: false }),
      p?.role === 'admin' || p?.role === 'member'
        ? supabase.from('client_scope').select('*').eq('client_id', id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ])

    if ([planStepsError, deviationLogError, rolloutError, ucGlobalError, ucIndustryError, cucError, actLogError, memError, optsError, spocsError, pNoteError, notesRowsError].some(Boolean)) {
      throw new Error('Could not load the client details. Please try again.')
    }
    // Existing clients remain readable during rollout of the optional scope
    // table. Other query failures must not silently hide a saved scope.
    if (scopeError && !['42P01', 'PGRST205'].includes(scopeError.code)) {
      throw new Error('Could not load the COF scope. Please try again.')
    }
    clientScope = scopeRecord as ClientScopeRecord | null
    if (clientScope?.source.sha256) {
      // A failed lookup only hides the viewer; the page still loads.
      const { data: stored } = await supabase.storage.from(SIGNED_COF_BUCKET).list(id, { search: clientScope.source.sha256, limit: 1 })
      signedCofStored = !!stored?.length
    }
    if (clientScope) {
      const [deliveryResult, dependencyResult, reportResult] = await Promise.all([
        supabase.from('client_delivery').select('*').eq('client_id', id).maybeSingle(),
        supabase.from('client_dependencies').select('*').eq('client_id', id).order('dependency_key'),
        supabase.from('go_live_reports').select('*').eq('client_id', id).maybeSingle(),
      ])
      if ([deliveryResult.error, dependencyResult.error, reportResult.error].some(Boolean)) throw new Error('Could not load the COF workflow. Apply the latest database migration and try again.')
      delivery = deliveryResult.data as DeliveryRecord | null
      dependencies = (dependencyResult.data || []) as ClientDependency[]
      goLiveReport = reportResult.data as GoLiveReport | null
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
    personalNote = pNote?.content ?? ''
    clientNotes  = (notesRows ?? []) as ClientNoteEntry[]
    currentUserId = user.id
    canEdit =
      profile?.role === 'admin' ||
      (profile?.role === 'member' && client.owner_id === user.id)
  }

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
        className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-5 w-fit"
      >
        <ArrowLeft className="w-4 h-4" />
        Dashboard
      </Link>

      {/* Client header */}
      <div className="account-heading flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4">
        <div className="flex-1 min-w-0">
          {/* Row 1: name + pencil + badges */}
          <div className="flex items-center gap-2 mb-1.5 flex-wrap">
            <span className="company-avatar company-avatar-large">{getInitials(typedClient.name)}</span><h1 className="text-2xl font-semibold text-gray-900">{typedClient.name}</h1>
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
            {isAdmin && <DeleteClientButton clientId={id} clientName={typedClient.name} taskCount={typedSteps.length} hasSignedFile={signedCofStored} />}
            <StatusBadge status={headerStatus} overdueDays={overdueDays} />
            {typedClient.ticket_size && <TicketSizeBadge size={typedClient.ticket_size} />}
            {typedClient.account_url && (
              <a
                href={typedClient.account_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-full transition-colors max-w-[220px]"
              >
                <ExternalLink className="w-3 h-3 flex-shrink-0" />
                <span className="truncate">
                  {(() => { try { return new URL(typedClient.account_url).hostname } catch { return typedClient.account_url } })()}
                </span>
              </a>
            )}
          </div>
          {/* Row 2: metadata + modules inline */}
          <div className="flex items-center gap-2 text-sm text-gray-500 flex-wrap">
            {typedClient.industry && <span>{typedClient.industry}</span>}
            {typedClient.company_size && <><span className="text-gray-300">·</span><span>{typedClient.company_size}</span></>}
            {typedClient.kickoff_date && <><span className="text-gray-300">·</span><span>Kickoff {formatDate(typedClient.kickoff_date)}</span></>}
            {typedClient.country && <><span className="text-gray-300">·</span><span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{typedClient.country}</span></>}
            {(timezoneVsIst(typedClient.country) ?? typedClient.tz_offset) && (
              <><span className="text-gray-300">·</span><span className="flex items-center gap-1 text-indigo-600"><Globe2 className="w-3.5 h-3.5" />{timezoneVsIst(typedClient.country) ?? typedClient.tz_offset}</span></>
            )}
            {typedClient.modules && typedClient.modules.length > 0 && (
              <>
                <span className="text-gray-300">·</span>
                <span className="flex items-center gap-1 flex-wrap">
                  <Boxes className="w-3.5 h-3.5 text-gray-400" />
                  {typedClient.modules.map((m) => (
                    <span key={m} className="text-xs px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full">{m}</span>
                  ))}
                </span>
              </>
            )}
          </div>
          {typedClient.notes && (
            <p className="text-sm text-gray-400 mt-1 max-w-xl">{typedClient.notes}</p>
          )}
        </div>

        {/* Export buttons */}
        <div className="tracker-account-actions flex items-center flex-wrap gap-2 w-full md:w-auto">
          <RefreshButton />
          <Link
            href={`/clients/${id}/client-update`}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium flex-1 md:flex-none"
          >
            <ClientUpdateIcon className="w-4 h-4" />
            Client update
          </Link>
          <Link
            href={`/clients/${id}/journey-report`}
            className="flex items-center justify-center gap-2 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-xl hover:bg-gray-50 transition-colors text-sm font-medium flex-1 md:flex-none"
          >
            <JourneyReportIcon className="w-4 h-4" />
            Journey report
          </Link>
        </div>
      </div>

      <div className="account-summary">
        <div><span className="flex items-center gap-1.5"><UserRound className="w-3.5 h-3.5" />Implementation owner</span><strong>{owner?.full_name || owner?.email || 'Unassigned'}</strong></div>
        <div><span className="flex items-center gap-1.5"><CalendarDays className="w-3.5 h-3.5" />Kickoff</span><strong>{clientScope && !delivery?.fee_received_on ? 'Awaiting fee receipt' : formatDate(typedClient.kickoff_date)}</strong></div>
        <div><span className="flex items-center gap-1.5"><CompleteIcon className="w-3.5 h-3.5" />Plan completion</span><strong>{typedSteps.filter(s => s.status === 'done').length} / {typedSteps.length} steps</strong></div>
        <div><span className="flex items-center gap-1.5"><Milestone className="w-3.5 h-3.5" />Next milestone</span><strong>{[...typedSteps].sort((a, b) => a.step_order - b.step_order).find(s => s.status !== 'done')?.step_name || (typedSteps.length ? 'All steps complete' : 'No plan steps')}</strong></div>
      </div>
      <NextStepBanner clientId={id} actions={actions} progress={progress} onPlanTab={activeTab === 'plan'} />
      {/* Handover banner */}
      {typedClient.is_handed_over && (
        <div className="bg-violet-50 border border-violet-200 rounded-xl px-5 py-4 mb-6 flex items-center gap-3">
          <HandoverIcon className="w-5 h-5 text-violet-600 flex-shrink-0" />
          <p className="text-sm text-violet-700">
            This account was handed over to{' '}
            <strong>{typedClient.handed_over_to_kam}</strong> on{' '}
            {formatDate(typedClient.handover_date)}.{' '}
            <Link href={`/clients/${id}/journey-report`} className="underline hover:no-underline">
              View journey report
            </Link>
          </p>
        </div>
      )}

      {/* Tab nav */}
      <div className="account-tabs flex gap-1 mb-6 border-b border-gray-200">
        {[
          { value: 'plan', label: `${signedScope?.scope.implementationDays || Math.ceil(Math.max(30, ...typedSteps.map((step) => parsePlanDayRange(step.ideated_day_range)?.endDay ?? 1)) / 5) * 5}-Day Plan`, icon: PlanIcon },
          { value: 'growth', label: 'Growth', icon: GrowthIcon },
          { value: 'activity', label: 'Activity', icon: ActivityIcon },
          { value: 'notes', label: 'Notes', icon: NotesIcon },
        ].map(({ value, label, icon: Icon }) => (
          <Link
            key={value}
            aria-current={activeTab === value ? 'page' : undefined}
            href={value === 'plan' ? `/clients/${id}` : `/clients/${id}?tab=${value}`}
            data-tour={value === 'notes' ? 'tab-notes' : value === 'growth' ? 'tab-growth' : value === 'plan' ? 'tab-plan' : undefined}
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
      {activeTab === 'notes' ? (
        <div className="account-notes" data-tour="client-notes">
            <div id="notes">
              <ClientNotes
                clientId={id}
                currentUserId={currentUserId}
                teamEntries={clientNotes.filter((n) => !n.is_personal)}
                personalEntries={clientNotes.filter((n) => n.is_personal && n.author_id === currentUserId)}
                legacyTeamNote={typedClient.notes ?? ''}
                legacyPersonalNote={personalNote}
                members={members}
                canEdit={canEdit}
                canWritePersonal={profile?.role === 'admin' || profile?.role === 'member'}
              />
            </div>
        </div>
      ) : activeTab === 'activity' ? (
        <div className="account-activity"><ActivityLog entries={activityLog} /></div>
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
            {signedScope && <DeliveryWorkflow clientId={id} scope={signedScope.scope} delivery={delivery} dependencies={dependencies} report={goLiveReport} openTasks={typedSteps.filter(step => step.status !== 'done' && !step.scope_item_ids?.some(ref => ref === 'go-live-report' || ref === 'handover')).length} canEdit={canEdit} preview={IS_DEV_BYPASS} />}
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
            <DeviationLogSection
              entries={typedLog}
              clientId={id}
              canEdit={canEdit}
              members={members}
            />
            {/* Reference: the agreed scope and signed file sit below the work. */}
            {signedScope && <div id="cof-scope" className="scroll-mt-24"><ClientScope record={signedScope} canEdit={canEdit} fileStored={signedCofStored} /></div>}
          </div>

          {/* Right: Actions — fixed width */}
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
              rolloutBlocked={clientScope ? goLiveReport ? 'Rollout is locked once the Go-Live Report is saved.' : !delivery?.fee_received_on ? 'Record fee receipt before confirming rollout.' : null : null}
            />
            <ClientSpocs
              spocs={clientSpocs}
              clientId={id}
              canEdit={canEdit}
            />

          </div>
        </div>
      )}
    </div>
  )
}

