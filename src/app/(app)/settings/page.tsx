import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { SettingsIcon } from '@/components/icons'
import SettingsView from './SettingsView'
import { PLAN_TEMPLATE } from '@/lib/plan-template'
import { MOCK_CONFIG_OPTIONS } from '@/lib/dev-config'
import { IS_DEV_BYPASS, MOCK_PROFILE, MOCK_MEMBERS } from '@/lib/dev-mock'
import type { Profile, Invitation, ConfigOption, Role, LoginTime } from '@/lib/types'

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>
}) {
  const { tab } = await searchParams
  const initialTab = tab === 'config' ? 'config' : 'team'

  let currentUserId: string | null = null
  let members: Profile[] = []
  let invitations: Invitation[] = []
  let configOptions: ConfigOption[] = []
  let rows: { id: string; step_order: number; step_name: string; ideated_day_range: string; description: string | null }[] | null = []
  let loginTimes: LoginTime[] = []
  let optionsLoadFailed = false
  let stepsLoadFailed = false

  if (IS_DEV_BYPASS) {
    members = MOCK_MEMBERS
    configOptions = MOCK_CONFIG_OPTIONS
    currentUserId = MOCK_MEMBERS.find(member => member.role === 'admin')?.id ?? null
  } else {
    const { supabase, user } = await getSessionUser()
    if (!user) redirect('/login')
    currentUserId = user.id

    const { data: me, error: profileError } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profileError) throw new Error('Could not load your access permissions. Try again.')
    const myRole = (me?.role as Role) ?? 'visitor'
    if (myRole !== 'admin') redirect('/dashboard')

    const [{ data: m, error: membersError }, { data: inv, error: invitationsError }, { data: opts, error: optionsError }, { data: stepRows, error: stepsError }] = await Promise.all([
      supabase.from('profiles').select('*').order('full_name', { ascending: true }),
      supabase.from('invitations').select('*').eq('accepted', false).order('created_at', { ascending: false }),
      supabase.from('config_options').select('*').order('sort_order'),
      supabase.from('step_templates').select('*').order('step_order'),
    ])
    if (membersError || invitationsError) throw new Error('Could not load team access. Try again.')
    members = (m ?? []) as Profile[]
    invitations = (inv ?? []) as Invitation[]
    configOptions = (opts ?? []) as ConfigOption[]
    rows = stepRows
    optionsLoadFailed = !!optionsError
    stepsLoadFailed = !!stepsError

    // The function itself only returns rows when called by this exact
    // email (migration 019) — everyone else gets an empty result, not an
    // error, so it's safe to always call.
    if (user.email === 'harshit.rajput@taqtics.co') {
      const { data: lt, error: loginError } = await supabase.rpc('get_member_login_times')
      if (loginError) throw new Error('Could not load team sign-in activity. Try again.')
      loginTimes = (lt ?? []) as LoginTime[]
    }
  }

  const steps = !IS_DEV_BYPASS && !stepsLoadFailed
    ? rows ?? []
    : PLAN_TEMPLATE.map((s, i) => ({
        id: `local-${i}`,
        step_order: s.step_order,
        step_name: s.step_name,
        ideated_day_range: s.ideated_day_range,
        description: s.description,
      }))

  return (
    <div className="tracker-page tracker-page--3xl p-4 sm:p-6 lg:p-8 w-full" data-tour="settings-main">
      <Link
        href="/dashboard"
        className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-6 w-fit"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Dashboard
      </Link>

      <div className="flex items-center gap-3 mb-8">
        <div className="w-10 h-10 bg-gray-100 rounded-xl flex items-center justify-center">
          <SettingsIcon className="w-5 h-5 text-gray-600" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Settings</h1>
          <p className="text-gray-500 text-sm">Manage team access, dropdown options and the default plan, and review the audit log.</p>
        </div>
      </div>

      <SettingsView
        initialTab={initialTab}
        members={members}
        invitations={invitations}
        currentUserId={currentUserId}
        steps={steps}
        configOptions={configOptions}
        optionsMigrationMissing={optionsLoadFailed}
        stepsMigrationMissing={stepsLoadFailed}
        loginTimes={loginTimes}
      />
    </div>
  )
}
