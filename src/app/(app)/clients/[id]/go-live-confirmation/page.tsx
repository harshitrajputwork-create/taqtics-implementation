import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import GoLiveConfirmationView, { type Confirmation } from './ReportView'
import { withPhases } from '@/lib/implementations'
import { recordTitle } from '@/lib/page-title'
import type { ClientDependency } from '@/lib/cof-workflow'
import type { Client, ClientDateChange, ClientDocument, ClientScopeRow, ClientSpoc, DeviationLogEntry, Profile } from '@/lib/types'

export function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return params.then(({ id }) => recordTitle('clients', id, 'Go-Live Confirmation Report'))
}

export default async function GoLiveConfirmationPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ phase?: string; copy?: string }>
}) {
  const { id } = await params
  const { phase: phaseParam, copy } = await searchParams
  const clientCopy = copy === 'client'

  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const [{ data: profile }, { data: row, error: clientError }] = await Promise.all([
    supabase.from('profiles').select('id, role').eq('id', user.id).single(),
    supabase.from('clients')
      .select('*, owner:profiles!owner_id(id, full_name, email), markers:client_markers(client_id, phase_id, marker, done_on, done_by, done_by_name), phases:client_phases(*, owner:profiles!owner_id(full_name, email))')
      .eq('id', id).maybeSingle(),
  ])
  if (clientError) throw new Error('Could not load the account. Try again.')
  if (!row) notFound()

  const client = withPhases(row as Client)
  const phases = client.phases ?? []
  const phase = phaseParam ? phases.find(p => p.id === phaseParam) ?? null : null
  if (phaseParam && !phase) notFound()
  const phaseId = phase?.id ?? null

  const [docs, changes, scope, deviations, rollout, confirmation, spocs, dependencies, latestCount, oldReport] = await Promise.all([
    supabase.from('client_documents').select('*').eq('client_id', id).order('signed_on'),
    supabase.from('client_date_changes').select('*').eq('client_id', id).order('changed_at'),
    supabase.from('client_scope_rows').select('*').eq('client_id', id).order('position').order('created_at'),
    supabase.from('deviation_log').select('*, author:profiles!author_id(full_name, email)').eq('client_id', id).order('created_at'),
    supabase.from('rollout_confirmations').select('confirmed_date').eq('client_id', id).maybeSingle(),
    phaseId
      ? supabase.from('client_go_live_confirmations').select('*').eq('client_id', id).eq('phase_id', phaseId).maybeSingle()
      : supabase.from('client_go_live_confirmations').select('*').eq('client_id', id).is('phase_id', null).maybeSingle(),
    supabase.from('client_spocs').select('*').eq('client_id', id).order('sort_order'),
    supabase.from('client_dependencies').select('*').eq('client_id', id).order('dependency_key'),
    supabase.from('store_counts').select('functional, snapshot_date').eq('client_id', id).order('snapshot_date', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('go_live_reports').select('id').eq('client_id', id).maybeSingle(),
  ])
  if ([docs.error, changes.error, scope.error, deviations.error, rollout.error, spocs.error].some(Boolean)) throw new Error('Could not load the report. Try again.')
  if (confirmation.error) throw new Error('Could not load the report. Apply the latest database migration and try again.')

  const role = (profile as Pick<Profile, 'role'> | null)?.role
  const canEdit = role === 'admin' || (role === 'member' && client.owner_id === user.id)
  return (
    <GoLiveConfirmationView id={id} client={client} phase={phase} clientCopy={clientCopy} canEdit={canEdit} data={{
      documents: (docs.data ?? []) as ClientDocument[],
      dateChanges: (changes.data ?? []) as ClientDateChange[],
      scopeRows: (scope.data ?? []) as ClientScopeRow[],
      deviations: (deviations.data ?? []) as DeviationLogEntry[],
      spocs: (spocs.data ?? []) as ClientSpoc[],
      inputs: dependencies.error ? [] : (dependencies.data ?? []) as ClientDependency[],
      saved: confirmation.data as Confirmation | null,
      goLive: (rollout.data?.confirmed_date as string | undefined) ?? null,
      liveStores: latestCount.data as { functional: number; snapshot_date: string } | null,
      hasOldReport: !!oldReport.data,
    }} />
  )
}
