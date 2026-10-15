import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/supabase/server'
import Sidebar from '@/components/Sidebar'
import WorkspaceHeader from '@/components/WorkspaceHeader'
import OnboardingTour from '@/components/OnboardingTour'
import { IS_DEV_BYPASS, MOCK_PROFILE, MOCK_CLIENTS } from '@/lib/dev-mock'
import { effectiveStatus } from '@/lib/utils'
import type { Client } from '@/lib/types'

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  let profile = IS_DEV_BYPASS ? MOCK_PROFILE : null
  let clients: { id: string; name: string; status: string }[] = []

  if (!IS_DEV_BYPASS) {
    const { supabase, user } = await getSessionUser()
    if (!user) redirect('/login')

    const [{ data: p, error: profileError }, { data: c, error: clientsError }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).single(),
      supabase.from('clients').select('id, name, status, is_handed_over, status_override, kickoff_date, plan_steps(status, ideated_day_range)').order('name'),
    ])

    if (profileError || clientsError) throw new Error('Could not load the workspace.')
    if (!p) redirect('/login')
    profile = p
    clients = (c ?? []).map(item => ({ id: item.id, name: item.name, status: effectiveStatus(item.is_handed_over, item.status_override, item.kickoff_date, item.plan_steps ?? []).status }))
  } else {
    clients = MOCK_CLIENTS.map((c: Client) => ({ id: c.id, name: c.name, status: effectiveStatus(c.is_handed_over, c.status_override, c.kickoff_date, c.plan_steps ?? []).status }))
  }

  if (!profile) redirect('/login')

  return (
    <div className="tracker-shell flex h-screen overflow-hidden bg-gray-50">
      <a href="#workspace-content" className="skip-link">Skip to content</a>
      <Sidebar user={profile} clients={clients} />
      <main id="workspace-content" tabIndex={-1} className="tracker-main relative flex-1 min-w-0 overflow-y-auto overflow-x-hidden pt-14 md:pt-0"><WorkspaceHeader user={profile} clients={clients} preview={IS_DEV_BYPASS} />{IS_DEV_BYPASS && <p className="preview-banner no-print">Sample-data preview. Changes are not saved.</p>}{children}</main>
      <OnboardingTour role={profile.role} />
    </div>
  )
}
