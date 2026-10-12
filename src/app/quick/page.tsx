import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import QuickCapture from './QuickCapture'
import { IS_DEV_BYPASS, MOCK_CLIENTS } from '@/lib/dev-mock'
import { MOCK_TRIALS } from '@/lib/dev-trials'

export const metadata = { title: 'Quick Note — Implementation Tracker' }

export default async function QuickPage() {
  let clients: { id: string; name: string }[] = []
  let trials: { id: string; name: string }[] = []
  let teamSuggestions: string[] = []
  let personSuggestions: string[] = []
  let accountSuggestions: string[] = []

  if (IS_DEV_BYPASS) {
    clients = MOCK_CLIENTS.map((c) => ({ id: c.id, name: c.name }))
    trials = MOCK_TRIALS.map(t => ({ id: t.id, name: t.name }))
    accountSuggestions = [...clients, ...trials].map(account => account.name)
  } else {
    const { supabase, user } = await getSessionUser()
    if (!user) redirect('/login')

    const [{ data: c, error: clientsError }, { data: t, error: tasksError }, { data: trialRows, error: trialsError }] = await Promise.all([
      supabase.from('clients').select('id, name').order('name'),
      supabase.from('planner_tasks').select('team, person, account_name').eq('user_id', user.id),
      supabase.from('trial_accounts').select('id, name').order('name'),
    ])
    if (clientsError || tasksError || trialsError) throw new Error('Could not load your accounts and task suggestions. Try again.')

    clients = (c ?? []) as { id: string; name: string }[]
    trials = (trialRows ?? []) as { id: string; name: string }[]
    teamSuggestions = [...new Set((t ?? []).map((r) => r.team).filter((v): v is string => !!v))]
    personSuggestions = [...new Set((t ?? []).map((r) => r.person).filter((v): v is string => !!v))]
    accountSuggestions = [...new Set([
      ...clients.map((c) => c.name),
      ...trials.map((t) => t.name),
      ...(t ?? []).map((r) => r.account_name).filter((v): v is string => !!v),
    ])]
  }

  return (
    <Suspense fallback={null}>
      <QuickCapture
        clients={clients}
        trials={trials}
        teamSuggestions={teamSuggestions}
        personSuggestions={personSuggestions}
        accountSuggestions={accountSuggestions}
      />
    </Suspense>
  )
}
