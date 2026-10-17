import { notFound } from 'next/navigation'
import Link from 'next/link'
import { getSandboxClient } from '@/lib/local-cof-sandbox'
import GoLiveReportDocument from '@/components/GoLiveReportDocument'

export const metadata = { title: 'Go-Live Report (simulation)' }

export const dynamic = 'force-dynamic'

export default async function SandboxReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const data = await getSandboxClient(id)
  if (!data) notFound()
  if (!data.report) return <main className="mx-auto max-w-3xl p-8"><h1 className="text-xl font-semibold">Go-Live Report not saved yet</h1><p className="mt-3 text-gray-600">Complete the delivery review at the end of the COF period.</p><Link className="mt-5 inline-block text-blue-600" href={`/sandbox/cof/${id}`}>Back to client</Link></main>
  return <GoLiveReportDocument savedReport={data.report} backHref={`/sandbox/cof/${id}`} simulation />
}
