import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import AnalyticsClient from './AnalyticsClient'
import { withPhases } from '@/lib/implementations'
import type { AnalyticsTrial, Blocker } from '@/lib/analytics'
import type { Client } from '@/lib/types'

export const metadata = { title: 'Analytics' }

export default async function AnalyticsPage() {
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const [trialsRes, clientsRes, blockersRes] = await Promise.all([
    supabase.from('trial_accounts').select('*, owner:profiles!owner_id(id, full_name, email, role), milestones:trial_milestones(trial_account_id, milestone, done_on, done_by, done_by_name), use_cases:trial_use_cases(*)'),
    supabase.from('clients').select('*, owner:profiles!owner_id(id, full_name, email, role), markers:client_markers(client_id, phase_id, marker, done_on, done_by, done_by_name), phases:client_phases(*)'),
    supabase.from('client_notes').select('client_id, trial_account_id, content, author_name, created_at').eq('is_blocker', true).eq('is_personal', false).order('created_at', { ascending: false }).limit(500),
  ])
  if (trialsRes.error || clientsRes.error) throw new Error('Could not load analytics. Try again.')
  if (blockersRes.error) console.error('blocker notes', blockersRes.error.message)

  const trials = (trialsRes.data ?? []) as AnalyticsTrial[]
  const clients = ((clientsRes.data ?? []) as Client[]).map(withPhases)
  const names = new Map<string, string>([...trials.map(t => [t.id, t.name] as const), ...clients.map(c => [c.id, c.name] as const)])
  const blockers: Blocker[] = (blockersRes.data ?? []).map(b => ({
    kind: b.trial_account_id ? 'trial' : 'onboarding',
    accountId: (b.trial_account_id ?? b.client_id) as string,
    accountName: names.get((b.trial_account_id ?? b.client_id) as string) ?? 'Unknown account',
    content: b.content, author: b.author_name, at: b.created_at,
  }))

  return (
    <div className="tracker-page p-3 sm:p-4 lg:p-6 w-full">
      <AnalyticsClient trials={trials} clients={clients} blockers={blockers} />
    </div>
  )
}
