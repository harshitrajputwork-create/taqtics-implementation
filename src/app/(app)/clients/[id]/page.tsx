import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import { after } from 'next/server'
import { inheritTrialDeal, pushPendingNotes } from '@/lib/hubspot-sync'
import DeviationLogSection from './DeviationLogSection'
import GrowthTab from './GrowthTab'
import StoreCountsTab from './StoreCountsTab'
import ActivityLog from './ActivityLog'
import DeleteClientButton from './DeleteClientButton'
import ClientSpocs from './ClientSpocs'
import ClientScope from './ClientScope'
import DeliveryWorkflow from './DeliveryWorkflow'
import { scopeTaskDone, type DeliveryRecord, type ClientDependency, type GoLiveReport, type ReportShare } from '@/lib/cof-workflow'
import type { ClientScopeRecord } from '@/lib/cof-types'
import ScrollToHashHighlight from '@/components/ScrollToHashHighlight'
import { todayIso } from '@/lib/utils'
import { ArrowLeft, Store } from 'lucide-react'
import { SIGNED_COF_BUCKET } from '@/lib/signed-cof'
import { PlanIcon, GrowthIcon } from '@/components/icons'
import AccountHeader from './AccountHeader'
import PlanSection from './PlanSection'
import PhasesCard from './PhasesCard'
import AgreedScope from './AgreedScope'
import AccountActivity from './AccountActivity'
import TrialSubmissions, { type LiveSubmissions, type RecentSubmission } from '../../trial/[id]/TrialSubmissions'
import { taqticsSubdomain } from '@/lib/submissions'
import { webhookUrl } from '@/lib/submission-webhook'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SubmissionStats } from '@/lib/types'
import type { SentEmailRow } from '@/components/email/SentEmails'
import { AccountStatusCard, DocumentsCard, GoLiveCard, JourneyCard, TodoCard } from './AccountSideCards'
import { accountTodos, withPhases } from '@/lib/implementations'
import type { ClientDocument, ClientDateChange, ClientScopeRow } from '@/lib/types'
import type { Client, PlanStep, DeviationLogEntry, RolloutConfirmation, Profile, UseCase, ClientUseCase, ActivityEntry, ConfigOption, ClientSpoc, ClientNoteEntry, StoreCount } from '@/lib/types'

import { recordTitle } from '@/lib/page-title'
import { gmailNotice } from '@/lib/gmail'

/**
 * Live submissions on the account's own Taqtics subdomain, from the same webhook the free trials use: a
 * usage signal for Customer Success after handover. Empty (never an error) when they can't be read.
 */
async function accountSubmissions(supabase: SupabaseClient, clientId: string, accountUrl: string | null, member: boolean): Promise<LiveSubmissions | null> {
  const subdomain = taqticsSubdomain(accountUrl)
  if (!subdomain) return null
  try {
    const [{ data: stats }, { data: recent }] = await Promise.all([
      supabase.from('client_submission_stats').select('*').eq('client_id', clientId).maybeSingle(),
      supabase.from('client_submissions').select('id, process_title, form_id, store_name, user_name, compliance, received_at, internal').eq('client_id', clientId).order('received_at', { ascending: false }).limit(8),
    ])
    return { subdomain, sharedWith: 0, stats: (stats as SubmissionStats | null) ?? null, recent: (recent ?? []) as RecentSubmission[], unclaimed: [], webhookUrl: member ? webhookUrl(subdomain) : null }
  } catch (e) {
    console.error('account submissions', e instanceof Error ? e.message : e)
    return null
  }
}

export function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return params.then(({ id }) => recordTitle('clients', id))
}

export default async function ClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string; gmail?: string; reason?: string }>
}) {
  const { id }  = await params
  const { tab, gmail, reason } = await searchParams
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
      .select('*, owner:profiles!owner_id(id, full_name, email, role), flagger:profiles!flagged_by(full_name, email), markers:client_markers(client_id, phase_id, marker, done_on, done_by, done_by_name), phases:client_phases(*, owner:profiles!owner_id(full_name, email))')
      .eq('id', id)
      .maybeSingle(),
  ])
  if (profileError || clientError) throw new Error('Could not load the client. Try again.')
  profile = p
  if (!client) notFound()
  // Retries any note HubSpot missed; visitors only read, so their views don't trigger sends.
  if (p?.role !== 'visitor' && (client.hubspot_deal_id || client.hubspot_auto_match)) after(async () => {
    try {
      // A converted client has no deal until it takes its trial's, so its notes would wait for someone to open the HubSpot tab.
      if (!client.hubspot_deal_id && !(await inheritTrialDeal(supabase, id)).dealId) return
      await pushPendingNotes({ kind: 'client', id })
    } catch { /* the next page view retries */ }
  })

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
    { data: docs, error: docsError },
    { data: changes, error: changesError },
    { data: latestCount },
    { data: scopeRowsData, error: scopeRowsError },
    { data: sentRows, error: sentError },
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
    supabase.from('client_documents').select('*').eq('client_id', id).order('signed_on', { ascending: false }),
    supabase.from('client_date_changes').select('*').eq('client_id', id).order('changed_at', { ascending: false }),
    supabase.from('store_counts').select('functional').eq('client_id', id).order('snapshot_date', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('client_scope_rows').select('*').eq('client_id', id).order('position').order('created_at'),
    // shortcut: the newest 50; add paging if an account sends far more. Bodies load when a row is opened.
    p?.role === 'visitor' ? Promise.resolve({ data: null, error: null }) : supabase.from('sent_emails').select('id, subject, to_name, to_email, cc_emails, gmail_thread_id, sender_email, attachment_names, status, error, hubspot_status, created_at, sent_at, sender:profiles!sender_id(full_name, email)').eq('client_id', id).order('created_at', { ascending: false }).limit(50),
  ])

  if ([planStepsError, deviationLogError, rolloutError, ucGlobalError, ucIndustryError, cucError, actLogError, memError, optsError, spocsError, notesRowsError, docsError, changesError, scopeRowsError,
    // Until the email migration is applied, a missing sent_emails table reads as no emails.
    sentError && !['42P01', 'PGRST205'].includes(sentError.code)].some(Boolean)) {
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

  const phased = withPhases(client as Client)
  typedClient  = phased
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

  const documents = (docs ?? []) as ClientDocument[]
  const phases = phased.phases ?? []
  const phaseMarkers = phased.phaseMarkers
  const scopeRows = (scopeRowsData ?? []) as ClientScopeRow[]
  const dateChanges = (changes ?? []) as ClientDateChange[]
  const goLive = typedRollout?.confirmed_date ?? null
  const canWrite = profile?.role === 'admin' || profile?.role === 'member'
  const live = activeTab === 'plan' ? await accountSubmissions(supabase, id, typedClient.account_url, canWrite) : null
  const todos = accountTodos({ client: { ...typedClient, phases, phaseMarkers }, documents, goLive, hasSignedScope: !!signedScope, phases, phaseMarkers })
  const notice = gmailNotice(gmail, reason, user.email ?? '')
  const workflow = (parts: ('setup' | 'exclusions' | 'report')[], compact = false) => signedScope
    ? <DeliveryWorkflow clientId={id} scope={signedScope.scope} delivery={delivery} dependencies={dependencies} report={goLiveReport} share={reportShare} taskDone={scopeTaskDone(typedSteps)} openTasks={typedSteps.filter(step => step.status !== 'done' && !step.scope_item_ids?.some(ref => ref === 'go-live-report' || ref === 'handover')).length} canEdit={canEdit} parts={parts} compact={compact} />
    : null

  return (
    <div className="tracker-page tracker-dense p-3 sm:p-4 lg:p-6 w-full space-y-4">
      <ScrollToHashHighlight />
      <Link href="/dashboard" className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 w-fit">
        <ArrowLeft className="w-3.5 h-3.5" />Implementations
      </Link>
      {notice && <p role="status" className={`text-sm ${notice.ok ? 'text-green-700' : 'text-red-600'}`}>{notice.text}</p>}

      <AccountHeader client={typedClient} phases={phases} phaseMarkers={phaseMarkers} goLive={goLive} liveStores={latestCount?.functional ?? null} documents={documents} hasSignedScope={!!signedScope}
        configOptions={configOptions} members={members} isAdmin={isAdmin} isVisitor={profile?.role === 'visitor'} canEdit={canEdit} currentUserId={currentUserId} />

      {phases.length > 0 && <PhasesCard client={typedClient} phases={phases} phaseMarkers={phaseMarkers} canEdit={canEdit} />}

      <div className="account-tabs flex gap-1 border-b border-gray-200">
        {[
          { value: 'plan', label: 'Onboarding', icon: PlanIcon },
          { value: 'growth', label: 'Growth', icon: GrowthIcon },
          { value: 'stores', label: 'Store count', icon: Store },
        ].map(({ value, label, icon: Icon }) => (
          <Link key={value} aria-current={activeTab === value ? 'page' : undefined} href={value === 'plan' ? `/clients/${id}` : `/clients/${id}?tab=${value}`} data-tour={`tab-${value}`}
            className={`flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 transition-colors -mb-px ${activeTab === value ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
            <Icon className="w-4 h-4" />{label}
          </Link>
        ))}
      </div>

      {activeTab === 'stores' ? (
        <StoreCountsTab counts={storeCounts} accountUrl={typedClient.account_url} today={todayIso()} />
      ) : activeTab === 'growth' ? (
        <div data-tour="growth-tab"><GrowthTab clientId={id} industry={typedClient.industry} useCases={useCases} clientUseCases={clientUseCases} canEdit={canEdit} /></div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
          <div className="space-y-4 min-w-0">
            <PlanSection client={typedClient} phases={phases} phaseMarkers={phaseMarkers} canEdit={canEdit} />
            <AccountActivity
              clientId={id} clientName={typedClient.name} slackThreadUrl={typedClient.slack_thread_url} showHubspot={profile?.role !== 'visitor'} emails={profile?.role !== 'visitor' ? (sentRows ?? []) as unknown as SentEmailRow[] : undefined} hubspotLinked={profile?.role !== 'visitor' && !!typedClient.hubspot_deal_id} notes={clientNotes} dateChanges={dateChanges} members={members} currentUserId={currentUserId} canEdit={canEdit} canWrite={canWrite} flagged={!!typedClient.flagged}
              inputs={workflow(['setup'])} inputsCount={signedScope ? `${dependencies.filter(d => d.received_on).length}/${dependencies.length}` : undefined}
              deviations={<DeviationLogSection entries={typedLog} clientId={id} canEdit={canEdit} members={members} />} deviationsCount={typedLog.length}
              activity={<ActivityLog entries={activityLog} />}
            />
            {live && <TrialSubmissions trialId={id} live={live} canEdit={false} />}
            <AgreedScope clientId={id} rows={scopeRows} modules={typedClient.modules ?? []} phases={phases} canEdit={canEdit}
              hasScopeDocument={!!signedScope || documents.some(d => d.doc_type === 'scope')}
              signedRecord={signedScope ? <ClientScope record={signedScope} canEdit={canEdit} fileStored={signedCofStored} /> : undefined}
              notIncluded={workflow(['exclusions']) ?? undefined} />
            {isAdmin && <div className="flex justify-end"><DeleteClientButton clientId={id} clientName={typedClient.name} taskCount={typedSteps.length} hasSignedFile={signedCofStored} /></div>}
          </div>

          <div className="space-y-3">
            <GoLiveCard clientId={id} goLive={goLive} changes={dateChanges} canEdit={canEdit} phases={phases}>
              {goLiveReport ? <Link href={`/clients/${id}/go-live-report`} className="block text-[11px] text-gray-600 hover:underline">Earlier COF Go-Live Report</Link> : null}
            </GoLiveCard>
            <TodoCard todos={todos} owner={owner?.full_name ?? owner?.email ?? 'Unassigned'} />
            <JourneyCard client={typedClient} />
            <ClientSpocs spocs={clientSpocs} clientId={id} canEdit={canEdit} />
            <AccountStatusCard client={typedClient} canEdit={canEdit} />
            <DocumentsCard clientId={id} documents={documents} currentUserId={currentUserId} canEdit={canEdit} canAdd={canWrite} phases={phases}
              fill={{ client: typedClient, spocLabels: configOptions.filter(o => o.config_key === 'sales_spoc').map(o => o.label), moduleLabels: configOptions.filter(o => o.config_key === 'module').map(o => o.label), members, contacts: clientSpocs,
                paidMarked: (typedClient.markers ?? []).some(m => m.marker === 'paid' && !m.phase_id), phased: phases.length > 0 || typedClient.rollout === 'phased' }} />
          </div>
        </div>
      )}
    </div>
  )
}

