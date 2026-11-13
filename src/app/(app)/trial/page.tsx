import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import TrialDashboardClient from './TrialDashboardClient'
import type { TrialAccount, ConfigOption, Profile } from '@/lib/types'
import type { NoteSummary } from '@/components/NotePreview'

export const metadata = { title: 'Free trials' }

export default async function TrialDashboardPage() {
  let trials: TrialAccount[] = []
  let configOptions: ConfigOption[] = []
  let members: Profile[] = []
  let isVisitor = false

  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const [{ data: t, error: trialsError }, { data: opts, error: optionsError }, { data: m, error: membersError }, { data: me, error: profileError }, { data: ln, error: notesError }] = await Promise.all([
    supabase
      .from('trial_accounts')
      .select('*, owner:profiles!owner_id(id, full_name, email, role), flagger:profiles!flagged_by(full_name, email), milestones:trial_milestones(trial_account_id, milestone, done_on, done_by, done_by_name)')
      .order('created_at', { ascending: false }),
    supabase.from('config_options').select('*').order('sort_order'),
    supabase.from('profiles').select('id, full_name, email, role').in('role', ['admin', 'member']).order('full_name'),
    supabase.from('profiles').select('role').eq('id', user.id).single(),
    supabase.from('latest_account_notes').select('account_id, content, author_name, created_at').eq('kind', 'trial'),
  ])
  if (trialsError || optionsError || membersError || profileError) throw new Error('Could not load trial accounts. Try again.')

  trials = (t ?? []) as TrialAccount[]
  configOptions = (opts ?? []) as ConfigOption[]
  members = (m ?? []) as Profile[]
  isVisitor = me?.role === 'visitor'
  // The Notes column stays empty rather than failing the page if notes can't be read.
  if (notesError) console.error('latest_account_notes', notesError.message)
  const latestNotes: Record<string, NoteSummary> = {}
  for (const row of ln ?? []) latestNotes[row.account_id] = { text: row.content, author: row.author_name, at: row.created_at }

  return (
    <div className="tracker-page p-4 sm:p-6 lg:p-8 w-full">
      <TrialDashboardClient initialTrials={trials} latestNotes={latestNotes} currentUserId={user.id} configOptions={configOptions} members={members} isVisitor={isVisitor} />
    </div>
  )
}
