import Link from 'next/link'
import { ArrowLeft, Banknote, CalendarDays, ClipboardList, FileCheck2, LockKeyhole } from 'lucide-react'
import { DELIVERY_STATUSES, dependencyState, type GoLiveReport } from '@/lib/cof-workflow'
import { formatDate } from '@/lib/utils'
import ReportDownloadButton from '@/app/(app)/clients/ReportDownloadButton'

const inputLabels = { received: 'Received', missing: 'Not received', late: 'Received late · Professional Support', support: 'Missing · Professional Support' }
const resultLabel = (status: string) => DELIVERY_STATUSES.find(item => item.value === status)?.label ?? status

export default function GoLiveReportDocument({ savedReport, backHref, simulation = false }: { savedReport: GoLiveReport; backHref: string; simulation?: boolean }) {
  const report = savedReport.report
  const scope = report.scope
  const clientName = scope.client.name
  const recordedOn = savedReport.created_at.slice(0, 10)
  const agreement = report.source.agreement

  return <div className="report-page min-h-screen bg-white">
    <div className="no-print flex flex-wrap items-center justify-between gap-4 bg-gray-900 px-4 py-4 text-white sm:px-8">
      <Link href={backHref} className="inline-flex items-center gap-2 text-sm text-gray-200 hover:text-white"><ArrowLeft className="h-4 w-4" />Back to client</Link>
      <ReportDownloadButton clientName={clientName} report="go-live-report" />
    </div>
    <main id="report-content" className="mx-auto max-w-4xl px-4 py-8 sm:px-8 sm:py-12">
      <header className="mb-8 border-b-2 border-gray-900 pb-6">
        <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-gray-500"><FileCheck2 className="h-4 w-4" />Taqtics · Go-Live Report</p>
        <h1 className="text-3xl font-semibold text-gray-900">{clientName}</h1>
        <p className="mt-3 text-sm text-gray-600">COF {scope.reference} · Saved {formatDate(savedReport.created_at)}</p>
        {simulation && <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">Local simulation using the uploaded COF. Signing, fee receipt and delivery events are demo records. The original COF is unsigned.</p>}
        <p className="mt-3 text-xs leading-relaxed text-gray-500">Internal delivery record. Downloading this report does not send it to the client. Subscription dates remain governed by the signed COF.</p>
      </header>

      <section className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3" aria-label="Implementation period">
        <div className="rounded-xl border border-gray-200 p-4"><p className="flex items-center gap-2 text-xs font-medium text-gray-500"><Banknote className="h-4 w-4" />Fee received / Day 1</p><p className="mt-2 text-base font-semibold text-gray-900">{formatDate(report.fee_received_on)}</p></div>
        <div className="rounded-xl border border-gray-200 p-4"><p className="flex items-center gap-2 text-xs font-medium text-gray-500"><CalendarDays className="h-4 w-4" />Onboarding period</p><p className="mt-2 text-base font-semibold text-gray-900">{scope.implementationDays} calendar days</p></div>
        <div className="rounded-xl border border-gray-200 p-4"><p className="flex items-center gap-2 text-xs font-medium text-gray-500"><CalendarDays className="h-4 w-4" />Period ended</p><p className="mt-2 text-base font-semibold text-gray-900">{formatDate(report.period_end)}</p></div>
      </section>
      <p className="mb-8 break-words text-sm text-gray-600">Fee reference: {report.fee_reference}</p>

      <section className="mb-8"><h2 className="mb-3 text-lg font-semibold text-gray-900">Configured work</h2><p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{report.summary}</p></section>

      <section className="mb-8"><h2 className="mb-4 text-lg font-semibold text-gray-900">Agreed scope and what was configured</h2><div className="overflow-x-auto rounded-xl border border-gray-200"><table className="w-full min-w-[620px] text-left text-sm">
        <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-600"><tr><th className="px-4 py-3 font-semibold">Row</th><th className="px-4 py-3 font-semibold">Agreed</th><th className="px-4 py-3 font-semibold">Result</th><th className="px-4 py-3 font-semibold">Delivered</th><th className="px-4 py-3 font-semibold">Note</th></tr></thead>
        <tbody className="divide-y divide-gray-100">{report.deliveries.map((item) => <tr key={item.key}><th className="px-4 py-3 align-top font-medium text-gray-800">{item.label}</th><td className="whitespace-pre-wrap px-4 py-3 align-top text-gray-600">{item.agreed}</td><td className="px-4 py-3 align-top text-gray-800">{resultLabel(item.status)}</td><td className="whitespace-pre-wrap px-4 py-3 align-top text-gray-800">{item.delivered || '—'}</td><td className="whitespace-pre-wrap px-4 py-3 align-top text-gray-600">{item.notes || '—'}</td></tr>)}</tbody>
      </table></div></section>

      <section className="mb-8"><h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-900"><ClipboardList className="h-5 w-5 text-gray-500" />Client inputs</h2><div className="overflow-x-auto rounded-xl border border-gray-200"><table className="w-full text-left text-sm">
        <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-600"><tr><th className="px-4 py-3 font-semibold">Input</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 font-semibold">Received</th><th className="px-4 py-3 font-semibold">Note</th></tr></thead>
        <tbody className="divide-y divide-gray-100">{report.dependencies.map((item) => <tr key={item.dependency_key}><th className="px-4 py-3 align-top font-medium text-gray-800">{item.label}</th><td className="px-4 py-3 align-top text-gray-600">{inputLabels[dependencyState(item, report.period_end, recordedOn)]}</td><td className="px-4 py-3 align-top text-gray-600">{item.received_on ? formatDate(item.received_on) : '—'}</td><td className="whitespace-pre-wrap px-4 py-3 align-top text-gray-600">{item.notes || '—'}</td></tr>)}</tbody>
      </table></div><p className="mt-3 text-sm leading-relaxed text-gray-600">Inputs missing at the end of the period, or received after it, are completed under monthly Professional Support hours. This does not extend the onboarding period.</p></section>

      <section className="mb-8"><h2 className="mb-3 text-lg font-semibold text-gray-900">Outstanding work and follow-up</h2><p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{report.outstanding}</p></section>

      <section className="mb-8"><h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-gray-900"><LockKeyhole className="h-5 w-5 text-gray-500" />Exclusions and changes</h2><ul className="list-inside list-disc space-y-2 text-sm text-gray-700">{report.conditions.exclusions.map((item) => <li key={item}>{item}</li>)}</ul><p className="mt-4 text-sm leading-relaxed text-gray-600">{report.conditions.clauses.changeControl}</p></section>

      <section className="mb-8"><h2 className="mb-4 text-lg font-semibold text-gray-900">Plan status when this report was saved</h2><div className="overflow-x-auto rounded-xl border border-gray-200"><table className="w-full text-left text-sm"><thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-600"><tr><th className="px-4 py-3 font-semibold">Day</th><th className="px-4 py-3 font-semibold">Work</th><th className="px-4 py-3 font-semibold">Status</th></tr></thead><tbody className="divide-y divide-gray-100">{report.steps.map((step) => <tr key={step.id}><td className="px-4 py-3 align-top text-gray-500">{step.ideated_day_range}</td><th className="px-4 py-3 text-left align-top font-medium text-gray-800">{step.step_name}</th><td className="px-4 py-3 align-top text-gray-600">{step.status === 'done' ? 'Done' : step.status === 'in_progress' ? 'In progress' : 'Not started'}</td></tr>)}</tbody></table></div></section>

      <footer className="border-t border-gray-200 pt-5 text-xs leading-relaxed text-gray-500">
        <p>Source: {report.source.fileName}{agreement ? ` · ${simulation ? 'Simulated signing' : 'Signed COF'}${agreement.signedOn ? ` ${formatDate(agreement.signedOn)}` : ''}${agreement.signerName ? ` · ${agreement.signerName}` : ` · confirmed ${formatDate(agreement.confirmedAt)}`}` : ''}</p>
        <p className="mt-2">Report reference: {savedReport.id}. The signed scope and this report remain unchanged after saving.</p>
      </footer>
    </main>
  </div>
}
