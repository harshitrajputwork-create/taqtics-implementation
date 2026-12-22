import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { getSessionUser } from '@/lib/supabase/server'
import Sidebar from '@/components/Sidebar'
import WorkspaceHeader from '@/components/WorkspaceHeader'
import type { SearchAccount } from '@/lib/search'
import { STAGE_LABEL, trialStage } from '@/lib/trials'
import OnboardingTour from '@/components/OnboardingTour'
import { effectiveStatus } from '@/lib/utils'
import { canSeeCsmWorkspace } from '@/lib/csm-access'

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const { supabase, user } = await getSessionUser()
  const rail = (await cookies()).get('rail')?.value === 'dark' ? 'dark' : 'light'
  if (!user) redirect('/login')

  const [{ data: profile, error: profileError }, { data: c, error: clientsError }, { data: tr, error: trialsError }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase.from('clients').select('id, name, status, is_handed_over, status_override, kickoff_date, plan_steps(status, ideated_day_range)').order('name'),
    // Every free trial, whatever its stage, so the search finds it.
    supabase.from('trial_accounts').select('id, name, status, trial_start_date, trial_end_date, trial_period_days').order('name'),
  ])
  // Search still works for clients if trials can't be read.
  if (trialsError) console.error('search trials', trialsError.message)

  if (profileError || clientsError) throw new Error('Could not load the workspace.')
  const showCsm = await canSeeCsmWorkspace(supabase, user.id)
  if (!profile) redirect('/login')
  const clients = (c ?? []).map(item => ({ id: item.id, name: item.name, status: effectiveStatus(item.is_handed_over, item.status_override, item.kickoff_date, item.plan_steps ?? []).status }))
  const searchable: SearchAccount[] = [
    ...(c ?? []).map(item => ({ id: item.id, name: item.name, kind: 'client' as const, label: item.is_handed_over ? 'Implementation · Handed over' : 'Implementation' })),
    ...(tr ?? []).map(t => ({ id: t.id, name: t.name, kind: 'trial' as const, label: `Free trial · ${STAGE_LABEL[trialStage(t as Parameters<typeof trialStage>[0])]}` })),
  ]

  return (
    <div className="tracker-shell flex h-screen overflow-hidden bg-gray-50">
      <a href="#workspace-content" className="skip-link">Skip to content</a>
      <Sidebar user={profile} clients={clients} rail={rail} showCsm={showCsm} />
      <main id="workspace-content" tabIndex={-1} className="tracker-main relative flex-1 min-w-0 overflow-y-auto overflow-x-hidden pt-14 md:pt-0"><WorkspaceHeader user={profile} clients={clients} accounts={searchable} />{children}</main>
      <OnboardingTour role={profile.role} />
    </div>
  )
}
