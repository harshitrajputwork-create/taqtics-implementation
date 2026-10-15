import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Banknote, CheckCircle2, FileCheck2, ListChecks } from 'lucide-react'
import { getSandboxClient } from '@/lib/local-cof-sandbox'
import { getImplementationEnd } from '@/lib/cof-workflow'
import { formatDate } from '@/lib/utils'
import DeliveryWorkflow from '@/app/(app)/clients/[id]/DeliveryWorkflow'
import SandboxScope from '../SandboxScope'
import SandboxPlan from './SandboxPlan'
import { sandboxFeeAction, sandboxInputAction, sandboxPublishAction } from '../actions'

export default async function SandboxClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const state = await getSandboxClient(id)
  if (!state) notFound()
  const { client, scope, source, delivery, dependencies, report, steps } = state
  const end = getImplementationEnd(delivery?.fee_received_on ?? null, scope.implementationDays)
  return <>
    <Link href="/sandbox/cof" className="inline-flex min-h-11 items-center gap-2 rounded text-sm text-gray-600 hover:text-blue-700"><ArrowLeft className="h-4 w-4" />All sandbox clients</Link>
    <div><div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-semibold text-gray-900">{client.name}</h1><span className="rounded-md bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900">Simulated client</span></div><p className="mt-2 break-words text-sm text-gray-600">COF {scope.reference} · {scope.implementationDays} calendar days</p></div>
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="flex items-center gap-2 text-xs text-gray-500"><CheckCircle2 className="h-4 w-4" />Client creation</p><p className="mt-2 text-sm font-medium text-gray-900">Signing simulated</p><p className="mt-1 text-xs text-gray-500">The uploaded document remains unsigned.</p></div>
      <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="flex items-center gap-2 text-xs text-gray-500"><Banknote className="h-4 w-4" />Fee receipt</p><p className="mt-2 text-sm font-medium text-gray-900">{delivery?.fee_received_on ? `Simulated · ${formatDate(delivery.fee_received_on)}` : 'Awaiting simulated receipt'}</p><p className="mt-1 text-xs text-gray-500">{end ? `Fixed cutoff: ${formatDate(end)}` : 'Plan tasks remain locked until fee receipt.'}</p></div>
      <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="flex items-center gap-2 text-xs text-gray-500"><FileCheck2 className="h-4 w-4" />Go-Live Report</p><p className="mt-2 text-sm font-medium text-gray-900">{report ? 'Saved in sandbox' : 'Pending delivery review'}</p><p className="mt-1 text-xs text-gray-500">{report ? 'The report is a fixed snapshot.' : 'Required before handover.'}</p></div>
    </div>
    <nav aria-label="Client sections" className="flex flex-wrap gap-2"><a href="#delivery-workflow" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700"><Banknote className="h-4 w-4" />Fee & client inputs</a><a href="#implementation-plan" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700"><ListChecks className="h-4 w-4" />Implementation plan</a><a href="#go-live-report-title" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700"><FileCheck2 className="h-4 w-4" />Go-Live Report</a></nav>
    <details className="rounded-xl border border-gray-200 bg-white p-4"><summary className="cursor-pointer py-1 text-sm font-medium text-blue-700">View scope extracted from the uploaded COF</summary><div className="mt-4"><SandboxScope scope={scope} source={source} /></div></details>
    <DeliveryWorkflow clientId={id} scope={scope} delivery={delivery} dependencies={dependencies} report={report} openTasks={steps.filter(step => step.status !== 'done' && !step.scope_item_ids?.some(ref => ref === 'go-live-report' || ref === 'handover')).length} canEdit simulation actions={{ recordFee: sandboxFeeAction, saveInput: sandboxInputAction, publishReport: sandboxPublishAction }} reportHref={`/sandbox/cof/${id}/report`} />
    <SandboxPlan clientId={id} scope={scope} delivery={delivery} report={report} steps={steps} />
    <section id="deviation-log" className="rounded-xl border border-gray-200 bg-white p-5"><h2 className="text-sm font-semibold text-gray-900">Additional scope requests</h2><p className="mt-2 text-sm text-gray-600">Extra templates, products or training do not change the saved COF scope. In the team workspace, record them in the deviation log and follow the separate change request or Professional Services agreement.</p></section>
  </>
}
