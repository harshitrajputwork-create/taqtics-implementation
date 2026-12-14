import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import TrialDashboardClient from './TrialDashboardClient'
import type { TrialAccount, ConfigOption, Profile, SubmissionStats } from '@/lib/types'
import type { NoteSummary } from '@/lib/latest-note'
import { createAdminClient } from '@/lib/supabase/admin'
import { QUIET_DAYS, newestTime } from '@/lib/trials'

export const metadata = { title: 'Free trials' }

/**
 * Trials edited in the last QUIET_DAYS (+1) days, from the audit log, with the time of the newest edit.
 * The log is admin-only to read, so the service client reads just these ids and times.
 * Null when it can't be read: then nothing is hidden as quiet.
 */
async function recentTrialEdits(): Promise<Record<string, string> | null> {
  try {
    const since = new Date(Date.now() - (QUIET_DAYS + 1) * 86_400_000).toISOString()
    const { data, error } = await createAdminClient().from('audit_log').select('record_id, occurred_at')
      .eq('record_type', 'trial').gte('occurred_at', since).order('occurred_at', { ascending: false }).limit(5000)
    if (error) throw error
    const edits: Record<string, string> = {}
    for (const row of (data ?? []) as { record_id: string | null; occurred_at: string }[]) if (row.record_id && !edits[row.record_id]) edits[row.record_id] = row.occurred_at
    return edits
  } catch (e) {
    console.error('recent trial edits', e instanceof Error ? e.message : e)
    return null
  }
}

export default async function TrialDashboardPage() {
  let trials: TrialAccount[] = []
  let configOptions: ConfigOption[] = []
  let members: Profile[] = []
  let isVisitor = false

  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')
  const editsRead = recentTrialEdits()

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
  // Live submission counts; the column stays empty rather than failing the page (e.g. before the migration).
  const [{ data: statsRows, error: statsError }, { data: idRows, error: idsError }] = await Promise.all([
    supabase.from('trial_submission_stats').select('*'),
    // Use cases with a Form ID, for the "still to set up" tag on active trials.
    supabase.from('trial_use_cases').select('trial_account_id').not('form_id', 'is', null).neq('form_id', '').neq('status', 'dropped'),
  ])
  if (idsError) console.error('trial_use_cases', idsError.message)
  const formIds = new Map<string, number>()
  for (const r of idRows ?? []) formIds.set(r.trial_account_id, (formIds.get(r.trial_account_id) ?? 0) + 1)
  if (statsError) console.error('trial_submission_stats', statsError.message)
  const stats = new Map(((statsRows ?? []) as (SubmissionStats & { trial_account_id: string })[]).map(r => [r.trial_account_id, r]))
  const edits = await editsRead
  if (trialsError || optionsError || membersError || profileError) throw new Error('Could not load trial accounts. Try again.')

  trials = ((t ?? []) as TrialAccount[]).map(trial => ({ ...trial, submissions: stats.get(trial.id) ?? null, form_id_count: idsError ? null : formIds.get(trial.id) ?? 0 }))
  configOptions = (opts ?? []) as ConfigOption[]
  members = (m ?? []) as Profile[]
  isVisitor = me?.role === 'visitor'
  // The Notes column stays empty rather than failing the page if notes can't be read.
  if (notesError) console.error('latest_account_notes', notesError.message)
  const latestNotes: Record<string, NoteSummary> = {}
  for (const row of ln ?? []) latestNotes[row.account_id] = { text: row.content, author: row.author_name, at: row.created_at }
  // When each trial last changed: an edit, a team note, a submission or a ticked milestone (or its creation).
  const lastChanged: Record<string, string> | null = edits && Object.fromEntries(trials.map(t => [t.id,
    newestTime([t.created_at, edits[t.id], latestNotes[t.id]?.at, t.submissions?.last_at, ...(t.milestones ?? []).map(m => m.done_on)]) ?? t.created_at]))

  return (
    <div className="tracker-page p-4 sm:p-6 lg:p-8 w-full">
      <TrialDashboardClient initialTrials={trials} latestNotes={latestNotes} lastChanged={lastChanged} currentUserId={user.id} configOptions={configOptions} members={members} isVisitor={isVisitor} />
    </div>
  )
}
