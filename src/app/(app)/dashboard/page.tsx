import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import type { Client } from '@/lib/types'
import { effectiveStatus } from '@/lib/utils'
import { ArrowRight, CirclePlus } from 'lucide-react'
import { ClientIcon, CompleteIcon, RiskIcon, BlockedIcon } from '@/components/icons'
import DashboardTable from './DashboardTable'
import { latestStoreCounts } from '@/lib/store-counts'
import type { StoreCount } from '@/lib/types'
import type { NoteSummary } from '@/components/NotePreview'

export const metadata = { title: 'Overview' }

function StatCard({
  label, value, icon: Icon, color, bg,
}: {
  label: string; value: number; icon: React.ElementType; color: string; bg: string
}) {
  return (
    <div className="tracker-stat flex items-center gap-4">
      <div className={`stat-icon ${bg}`}><Icon className={`w-4 h-4 ${color}`} /></div>
      <div>
        <p className="text-xs text-gray-500 font-medium">{label}</p>
        <p className="text-2xl font-semibold text-gray-900 mt-1">{value}</p>
      </div>
    </div>
  )
}

export default async function DashboardPage() {
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const [{ data: p, error: profileError }, { data: c, error: clientsError }, { data: sc, error: storeCountsError }, { data: ln, error: notesError }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase
      .from('clients')
      .select(`*, owner:profiles!owner_id(id, full_name, email, role), flagger:profiles!flagged_by(full_name, email),
               plan_steps(id, status, step_order, step_name, ideated_day_range, real_date_completed)`)
      .order('created_at', { ascending: false }),
    // Recent snapshots only; the newest per client is shown.
    supabase.from('store_counts').select('client_id, snapshot_date, functional, non_functional, total').gte('snapshot_date', new Date(Date.now() - 62 * 864e5).toISOString().slice(0, 10)),
    supabase.from('latest_account_notes').select('account_id, content, author_name, created_at').eq('kind', 'client'),
  ])
  if (profileError || clientsError) throw new Error('Could not load the client portfolio.')
  // The column stays empty rather than failing the page if store counts can't be read.
  if (storeCountsError) console.error('store_counts', storeCountsError.message)
  const storeCounts = latestStoreCounts((sc ?? []) as StoreCount[])
  if (notesError) console.error('latest_account_notes', notesError.message)
  const latestNotes: Record<string, NoteSummary> = {}
  for (const row of ln ?? []) latestNotes[row.account_id] = { text: row.content, author: row.author_name, at: row.created_at }
  const profile = p
  const rawClients = (c as Client[]) ?? []

  // Compute effective status for each client
  const clientsWithStatus = rawClients.map((c) => {
    const { status, isAuto, overdueDays } = effectiveStatus(
      c.is_handed_over,
      c.status_override ?? null,
      c.kickoff_date,
      c.plan_steps ?? [],
    )
    return { ...c, _effectiveStatus: status, _isAuto: isAuto, _overdueDays: overdueDays }
  })

  const activeClients = clientsWithStatus.filter((c) => !c.is_handed_over)
  const handedOverClients = clientsWithStatus.filter((c) => c.is_handed_over)

  const counts = {
    active:    activeClients.length,
    on_track:  activeClients.filter((c) => c._effectiveStatus === 'on_track').length,
    at_risk:   clientsWithStatus.filter((c) => c._effectiveStatus === 'at_risk').length,
    blocked:   clientsWithStatus.filter((c) => c._effectiveStatus === 'blocked_on_client').length,
  }

  return (
    <div className="tracker-page p-4 sm:p-6 lg:p-8 w-full">
      {/* Header */}
      <div className="product-page-heading">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Implementations</h1>
        </div>
        {profile?.role !== 'visitor' && (
          <Link
            href="/clients/new"
            className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors text-sm font-semibold"
          >
            <CirclePlus className="w-4 h-4" />
            New client
          </Link>
        )}
      </div>

      {/* Stats */}
      <div data-tour="dashboard-overview" className="product-metrics">
        <StatCard label="Active clients" value={counts.active}   icon={ClientIcon}          color="text-blue-600"  bg="bg-blue-50"  />
        <StatCard label="On track"        value={counts.on_track} icon={CompleteIcon}     color="text-green-600" bg="bg-green-50" />
        <StatCard label="At risk"         value={counts.at_risk}  icon={RiskIcon}  color="text-amber-600" bg="bg-amber-50" />
        <StatCard label="Blocked"         value={counts.blocked}  icon={BlockedIcon}            color="text-red-600"   bg="bg-red-50"   />
      </div>

      {/* Table with filters */}
      <div data-tour="dashboard-clients">
      {activeClients.length === 0 && handedOverClients.length === 0 ? (
        <div className="py-20 text-center bg-white rounded-xl border border-gray-200">
          <ClientIcon className="w-12 h-12 text-gray-200 mx-auto mb-4" />
          <p className="text-gray-500 font-medium">No clients found</p>
          {profile?.role !== 'visitor' && (
            <Link href="/clients/new" className="text-blue-600 text-sm font-medium mt-2 inline-flex items-center gap-1.5 hover:underline">
              Create your first client <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          )}
        </div>
      ) : (
        <DashboardTable
          clients={activeClients as any}
          handedOverClients={handedOverClients as any}
          isAdmin={profile?.role === 'admin'}
          isVisitor={profile?.role === 'visitor'}
          userId={profile?.id ?? null}
          storeCounts={storeCounts}
          latestNotes={latestNotes}
        />
      )}
      </div>
    </div>
  )
}

