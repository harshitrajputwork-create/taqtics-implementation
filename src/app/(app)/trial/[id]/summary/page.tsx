import { redirect, notFound } from 'next/navigation'
import { getSessionUser } from '@/lib/supabase/server'
import { recordTitle } from '@/lib/page-title'
import TrialSummaryView, { type SummaryTrial } from './TrialSummaryView'
import type { SummarySubmission } from '@/lib/trial-summary'
import type { TrialUseCase } from '@/lib/types'

export function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return params.then(({ id }) => recordTitle('trial_accounts', id, 'Trial summary'))
}

/** Loads the trial, its use cases and its client submissions for the closure-call summary. */
export default async function TrialSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const [{ data: row, error }, { data: uc }, { data: subs }] = await Promise.all([
    supabase.from('trial_accounts').select('*, owner:profiles!owner_id(full_name, email)').eq('id', id).maybeSingle(),
    supabase.from('trial_use_cases').select('*').eq('trial_account_id', id).order('position'),
    supabase.from('trial_submissions')
      .select('received_at, form_id, process_title, store_name, user_name, user_email, compliance, non_compliances, action_points, internal, filing:payload->>filingStatus, minutes:payload->>timeTaken')
      .eq('trial_account_id', id).eq('internal', false).order('received_at').limit(5000),
  ])
  if (error) throw new Error('Could not load the trial. Try again.')
  if (!row) notFound()

  const rows = ((subs ?? []) as (Omit<SummarySubmission, 'minutes'> & { minutes: string | null })[])
    .map(r => ({ ...r, minutes: r.minutes !== null && Number.isFinite(Number(r.minutes)) ? Number(r.minutes) : null }))
  return <TrialSummaryView trial={row as SummaryTrial} useCases={(uc ?? []) as TrialUseCase[]} submissions={rows} />
}
