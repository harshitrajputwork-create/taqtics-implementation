import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import ImplementationsTable, { type AccountRow } from './ImplementationsTable'
import { latestStoreCounts } from '@/lib/store-counts'
import { withPhases } from '@/lib/implementations'
import type { NoteSummary } from '@/components/NotePreview'
import type { Client, ConfigOption, Profile, StoreCount } from '@/lib/types'

export const metadata = { title: 'Implementations' }

export default async function DashboardPage() {
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const [profileRes, clientsRes, countsRes, notesRes, optionsRes, membersRes] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase
      .from('clients')
      .select(`*, owner:profiles!owner_id(id, full_name, email, role), flagger:profiles!flagged_by(full_name, email),
               markers:client_markers(client_id, phase_id, marker, done_on, done_by, done_by_name),
               phases:client_phases(*, owner:profiles!owner_id(full_name, email)),
               rollout:rollout_confirmations(confirmed_date)`)
      .order('created_at', { ascending: false }),
    // Recent snapshots only; the newest per client is the live store count.
    supabase.from('store_counts').select('client_id, snapshot_date, functional, non_functional, total').gte('snapshot_date', new Date(Date.now() - 62 * 864e5).toISOString().slice(0, 10)),
    supabase.from('latest_account_notes').select('account_id, content, author_name, created_at').eq('kind', 'client'),
    supabase.from('config_options').select('*').order('sort_order'),
    supabase.from('profiles').select('id, full_name, email, role').in('role', ['admin', 'member']).order('full_name'),
  ])
  if (profileRes.error || clientsRes.error) throw new Error('Could not load the implementations.')
  // These panels stay empty rather than failing the page.
  for (const [label, res] of [['store_counts', countsRes], ['latest_account_notes', notesRes], ['config_options', optionsRes], ['members', membersRes]] as const) {
    if (res.error) console.error(label, res.error.message)
  }
  const storeCounts = latestStoreCounts((countsRes.data ?? []) as StoreCount[])
  const latestNotes: Record<string, NoteSummary> = {}
  for (const row of notesRes.data ?? []) latestNotes[row.account_id] = { text: row.content, author: row.author_name, at: row.created_at }

  const clients: AccountRow[] = ((clientsRes.data ?? []) as (Client & { rollout: { confirmed_date: string } | { confirmed_date: string }[] | null })[]).map(c => {
    const rollout = Array.isArray(c.rollout) ? c.rollout[0] : c.rollout
    return { ...withPhases(c), go_live: rollout?.confirmed_date ?? null, live_stores: storeCounts[c.id]?.functional ?? null }
  })
  const role = profileRes.data?.role

  return (
    <div className="tracker-page p-4 sm:p-6 lg:p-8 w-full" data-tour="dashboard-clients">
      <ImplementationsTable
        clients={clients}
        latestNotes={latestNotes}
        configOptions={(optionsRes.data ?? []) as ConfigOption[]}
        members={(membersRes.data ?? []) as Profile[]}
        currentUserId={user.id}
        isAdmin={role === 'admin'}
        isVisitor={role === 'visitor'}
      />
    </div>
  )
}
