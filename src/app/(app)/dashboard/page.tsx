import { getSessionUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import type { Client } from '@/lib/types'
import { effectiveStatus } from '@/lib/utils'
import { ArrowRight, CirclePlus } from 'lucide-react'
import { ClientIcon, CompleteIcon, RiskIcon, BlockedIcon } from '@/components/icons'
import { IS_DEV_BYPASS, MOCK_PROFILE, MOCK_CLIENTS } from '@/lib/dev-mock'
import DashboardTable from './DashboardTable'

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
  let profile = IS_DEV_BYPASS ? MOCK_PROFILE : null
  let rawClients: Client[] = IS_DEV_BYPASS ? MOCK_CLIENTS : []

  if (!IS_DEV_BYPASS) {
    const { supabase, user } = await getSessionUser()
    if (!user) redirect('/login')

    const [{ data: p, error: profileError }, { data: c, error: clientsError }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).single(),
      supabase
        .from('clients')
        .select(`*, owner:profiles!owner_id(id, full_name, email, role),
                 plan_steps(id, status, step_order, step_name, ideated_day_range, real_date_completed)`)
        .order('created_at', { ascending: false }),
    ])
    if (profileError || clientsError) throw new Error('Could not load the client portfolio.')
    profile = p
    rawClients = (c as Client[]) ?? []
  }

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
          <p className="page-eyebrow">Workspace overview</p>
          <h1 className="text-2xl font-semibold text-gray-900">Implementations</h1>
          <p className="text-gray-500 mt-0.5 text-sm">
            Manage delivery from kickoff to KAM handover.
          </p>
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
      {IS_DEV_BYPASS && <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
        <span className="font-medium">COF workflow examples</span>
        <Link className="underline underline-offset-2" href="/clients/demo-cof-workflow#delivery-workflow">Fee and dependency controls</Link>
        <Link className="underline underline-offset-2" href="/clients/demo-cof-report/go-live-report">Completed Go-Live Report</Link>
      </div>}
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
        />
      )}
      </div>
    </div>
  )
}

