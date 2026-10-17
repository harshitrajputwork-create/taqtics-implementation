import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, FileCheck2 } from 'lucide-react'
import { getSessionUser } from '@/lib/supabase/server'
import { type GoLiveReport } from '@/lib/cof-workflow'
import GoLiveReportDocument from '@/components/GoLiveReportDocument'

import { recordTitle } from '@/lib/page-title'

export function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return params.then(({ id }) => recordTitle('clients', id, 'Go-Live Report'))
}


export default async function GoLiveReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')
  const { data: profile, error: profileError } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (profileError) throw new Error('Could not check access to this report. Try again.')
  if (!profile || !['admin', 'member'].includes(profile.role)) notFound()
  const [clientResult, reportResult] = await Promise.all([
    supabase.from('clients').select('name').eq('id', id).maybeSingle(),
    supabase.from('go_live_reports').select('*').eq('client_id', id).maybeSingle(),
  ])
  if (clientResult.error || reportResult.error) throw new Error('Could not load the Go-Live Report. Try again.')
  if (!clientResult.data) notFound()
  const savedReport = reportResult.data as GoLiveReport | null

  if (!savedReport) return <div className="mx-auto max-w-2xl px-4 py-12">
    <Link href={`/clients/${id}#delivery-workflow`} className="inline-flex items-center gap-2 text-sm font-medium text-blue-600"><ArrowLeft className="h-4 w-4" />Back to client</Link>
    <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6"><h1 className="flex items-center gap-2 text-xl font-semibold text-gray-900"><FileCheck2 className="h-5 w-5 text-gray-500" />Go-Live Report</h1><p className="mt-3 text-sm leading-relaxed text-gray-600">No report saved yet. Save it from the client page when all tasks are done or the onboarding period ends.</p></div>
  </div>

  return <GoLiveReportDocument savedReport={savedReport} backHref={`/clients/${id}#delivery-workflow`} />
}
