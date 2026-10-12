import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import TrialDashboardClient from './TrialDashboardClient'
import { IS_DEV_BYPASS, MOCK_MEMBERS } from '@/lib/dev-mock'
import { MOCK_TRIALS } from '@/lib/dev-trials'
import { MOCK_CONFIG_OPTIONS } from '@/lib/dev-config'
import type { TrialAccount, ConfigOption, Profile } from '@/lib/types'

export default async function TrialDashboardPage() {
  let trials: TrialAccount[] = []
  let configOptions: ConfigOption[] = []
  let members: Profile[] = []
  let isVisitor = false

  if (IS_DEV_BYPASS) {
    trials = MOCK_TRIALS
    configOptions = MOCK_CONFIG_OPTIONS
    members = MOCK_MEMBERS
  } else {
    const { supabase, user } = await getSessionUser()
    if (!user) redirect('/login')

    const [{ data: t, error: trialsError }, { data: opts, error: optionsError }, { data: m, error: membersError }, { data: me, error: profileError }] = await Promise.all([
      supabase
        .from('trial_accounts')
        .select('*, owner:profiles!owner_id(id, full_name, email, role)')
        .order('created_at', { ascending: false }),
      supabase.from('config_options').select('*').order('sort_order'),
      supabase.from('profiles').select('id, full_name, email, role').in('role', ['admin', 'member']).order('full_name'),
      supabase.from('profiles').select('role').eq('id', user.id).single(),
    ])
    if (trialsError || optionsError || membersError || profileError) throw new Error('Could not load trial accounts. Try again.')

    trials = (t ?? []) as TrialAccount[]
    configOptions = (opts ?? []) as ConfigOption[]
    members = (m ?? []) as Profile[]
    isVisitor = me?.role === 'visitor'
  }

  return (
    <div className="tracker-page p-4 sm:p-6 lg:p-8 w-full">
      <TrialDashboardClient initialTrials={trials} configOptions={configOptions} members={members} isVisitor={isVisitor} />
    </div>
  )
}
