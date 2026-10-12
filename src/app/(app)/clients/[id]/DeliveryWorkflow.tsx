'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Banknote, CalendarDays, CheckCircle2, ClipboardList, FileCheck2, FileText, Loader2, LockKeyhole, Save, ShieldCheck, TriangleAlert } from 'lucide-react'
import type { CofScope } from '@/lib/cof-types'
import { dependencyState, getImplementationEnd, getScopeDeliverables, validateReportDeliveries, type ClientDependency, type DeliveryRecord, type GoLiveReport } from '@/lib/cof-workflow'
import { formatDate } from '@/lib/utils'
import { useClientMutation } from './useClientMutation'
import { localDateInput } from './plan-dates'
import { activateWorkflowAction, recordFeeAction, saveDependencyAction, publishGoLiveReportAction } from './workflow-actions'

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-500'
const label = 'mb-1.5 block text-xs font-medium text-gray-600'
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50'
const stateLabels = { not_requested: 'Not requested', waiting: 'Waiting for input', overdue: 'Past due', received: 'Received', late: 'Received late · Professional Support', support: 'Outstanding · Professional Support' }

export default function DeliveryWorkflow({ clientId, scope, delivery, dependencies, report, canEdit, preview = false, simulation = false, actions, reportHref }: {
  clientId: string
  scope: CofScope
  delivery: DeliveryRecord | null
  dependencies: ClientDependency[]
  report: GoLiveReport | null
  canEdit: boolean
  preview?: boolean
  simulation?: boolean
  actions?: {
    recordFee: (id: string, data: FormData) => Promise<void>
    saveDependency: (id: string, data: FormData) => Promise<void>
    publishReport: (id: string, data: FormData) => Promise<void>
  }
  reportHref?: string
}) {
  const { isPending, error, setError, start } = useClientMutation()
  const [saved, setSaved] = useState('')
  const [deliveries, setDeliveries] = useState(() => getScopeDeliverables(scope).map((item) => ({ ...item, delivered: '', notes: '' })))
  const conditions = delivery?.conditions ?? scope.conditions
  const today = localDateInput()
  const end = getImplementationEnd(delivery?.fee_received_on ?? null, scope.implementationDays)
  const canRecordDependencies = canEdit && !preview && Boolean(delivery?.fee_received_on)
  const editable = canEdit && !preview && !report
  const publishReady = Boolean(editable && delivery?.fee_received_on && end && today >= end)
  const received = dependencies.filter((item) => Boolean(item.received_on)).length
  const recordFee = actions?.recordFee ?? recordFeeAction
  const saveDependency = actions?.saveDependency ?? saveDependencyAction
  const publishReport = actions?.publishReport ?? publishGoLiveReportAction

  function submit(event: FormEvent<HTMLFormElement>, action: (id: string, data: FormData) => Promise<void>, message: string) {
    event.preventDefault()
    if (isPending || !(action === saveDependency ? canRecordDependencies : editable)) return
    const data = new FormData(event.currentTarget)
    setSaved('')
    if (action === publishReport) {
      try { validateReportDeliveries(deliveries, scope) }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Review the delivered quantities before saving.'); return }
    }
    start(async () => { await action(clientId, data); setSaved(message) })
  }

  return <section id="delivery-workflow" className="space-y-4" aria-labelledby="delivery-workflow-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 id="delivery-workflow-title" className="flex items-center gap-2 text-lg font-semibold text-gray-900"><ShieldCheck className="h-5 w-5 text-gray-500" />Delivery conditions</h2><p className="mt-1 text-sm text-gray-600">Fee, client inputs and closure follow COF {scope.reference}.</p></div>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600"><LockKeyhole className="h-3.5 w-3.5" />{simulation ? 'COF terms · simulation' : 'Signed terms'}</span>
    </div>
    {preview && <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">Illustrative workflow data. This is not a real signed client or fee receipt; the original DEMO COF is unsigned. Changes are disabled.</p>}
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {saved && <p role="status" className="flex items-center gap-2 text-sm text-green-700"><CheckCircle2 className="h-4 w-4" />{saved}</p>}

    {!delivery ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-900"><TriangleAlert className="h-4 w-4" />Workflow not activated</h3>
      <p className="mt-2 text-sm text-amber-800">This client predates the delivery controls. Activate them from the saved signed COF before recording fee receipt or changing the plan.</p>
      {editable && !simulation && <button type="button" disabled={isPending} onClick={() => { setSaved(''); start(async () => { await activateWorkflowAction(clientId); setSaved('Delivery workflow activated from the signed scope.') }) }} className={`${button} mt-4`}>{isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}Activate signed COF workflow</button>}
    </div> : <>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="rounded-xl border border-gray-200 bg-white p-5" aria-labelledby="fee-title">
          <h3 id="fee-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><Banknote className="h-4 w-4 text-gray-500" />Fee receipt & kickoff</h3>
          {delivery.fee_received_on ? <>
            <p className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-green-700"><CheckCircle2 className="h-4 w-4" />Fee received {formatDate(delivery.fee_received_on)}</p>
            <p className="mt-2 break-words text-sm text-gray-600">Reference: {delivery.fee_reference}</p>
            <p className="mt-2 text-xs leading-relaxed text-gray-500">The receipt date is fixed as Day 1. Changes to client inputs do not move this date.</p>
          </> : <>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">Record the received fee before starting any plan step. The receipt date becomes the kickoff date.</p>
            {canEdit && <form className="mt-4 space-y-3" onSubmit={(event) => submit(event, recordFee, 'Fee receipt recorded. The implementation period has started.')}>
              <fieldset disabled={!editable || isPending} className="space-y-3">
                <label className="block"><span className={label}>Fee received on</span><input type="date" name="fee_received_on" required max={today} className={input} /></label>
                <label className="block"><span className={label}>Payment reference or retained evidence</span><input name="fee_reference" required maxLength={1000} placeholder="Receipt number, finance confirmation or document link" className={input} /></label>
                <label className="flex items-start gap-2.5 text-sm text-gray-700"><input type="checkbox" name="fee_confirmed" value="true" required className="mt-1 h-4 w-4 shrink-0 accent-blue-600" /><span>{simulation ? 'Simulate confirmation of fee receipt for this local demo.' : 'I checked that the fee specified in the COF has been received.'}</span></label>
                <button className={button} type="submit">{isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Record fee receipt</button>
              </fieldset>
            </form>}
          </>}
        </section>
        <section className="rounded-xl border border-gray-200 bg-white p-5" aria-labelledby="period-title">
          <h3 id="period-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><CalendarDays className="h-4 w-4 text-gray-500" />Agreed implementation period</h3>
          <p className="mt-3 text-2xl font-semibold text-gray-900">{scope.implementationDays} <span className="text-sm font-normal text-gray-500">calendar days</span></p>
          <dl className="mt-4 space-y-3 text-sm"><div className="flex justify-between gap-4"><dt className="text-gray-500">Day 1</dt><dd className="text-right font-medium text-gray-800">{delivery.fee_received_on ? formatDate(delivery.fee_received_on) : 'Awaiting fee receipt'}</dd></div><div className="flex justify-between gap-4"><dt className="text-gray-500">Period ends</dt><dd className="text-right font-medium text-gray-800">{end ? formatDate(end) : 'Set on fee receipt'}</dd></div></dl>
          <p className="mt-4 border-t border-gray-100 pt-3 text-sm leading-relaxed text-gray-600">Inputs received after the period ends use monthly Professional Support hours. Late submissions do not extend the signed period.</p>
        </section>
      </div>

      <section className="rounded-xl border border-gray-200 bg-white p-5" aria-labelledby="dependencies-title">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 id="dependencies-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><ClipboardList className="h-4 w-4 text-gray-500" />Client dependencies</h3><span className="text-xs text-gray-500">{received} of {dependencies.length} received</span></div>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">Record requests and submissions handled by the team. Due dates track follow-up; the signed period remains fixed.</p>
        <div className="mt-4 divide-y divide-gray-100">
          {dependencies.map((item) => {
            const state = dependencyState(item, end, today)
            const late = state === 'late' || state === 'support'
            return <details key={`${item.id}:${item.requested_on}:${item.received_on}:${item.due_on}`} className="group py-3 first:pt-0 last:pb-0">
              <summary className="cursor-pointer rounded-lg py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"><span className="ml-1 inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 align-middle"><span className="text-sm font-medium text-gray-800">{item.label}</span><span className={`rounded-full px-2 py-1 text-xs ${late || state === 'overdue' ? 'bg-amber-50 text-amber-800' : state === 'received' ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>{stateLabels[state]}</span>{item.due_on && <span className="text-xs text-gray-500">Due {formatDate(item.due_on)}</span>}</span></summary>
              {late && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{item.received_on ? `Received ${formatDate(item.received_on)}, after the period ended.` : 'Still outstanding at the end of the implementation period.'} Complete the related work through monthly Professional Support hours; keep the original cutoff.</p>}
              <form onSubmit={(event) => submit(event, saveDependency, `${item.label} updated.`)} className="mt-3">
                <input type="hidden" name="dependency_id" value={item.dependency_key} />
                <fieldset disabled={!canRecordDependencies || isPending} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label><span className={label}>Requested on</span><input type="date" name="requested_on" readOnly={Boolean(item.received_on)} max={today} defaultValue={item.requested_on ?? ''} className={input} /></label>
                    <label><span className={label}>Client input due on</span><input type="date" name="due_on" min={item.requested_on ?? undefined} readOnly={Boolean(item.received_on)} defaultValue={item.due_on ?? ''} className={input} /></label>
                    <label><span className={label}>Received on</span><input type="date" name="received_on" readOnly={Boolean(item.received_on)} max={today} defaultValue={item.received_on ?? ''} className={input} /></label>
                  </div>
                  <label className="block"><span className={label}>Evidence or document reference</span><input name="reference" readOnly={Boolean(item.received_on)} maxLength={2000} defaultValue={item.reference ?? ''} className={input} placeholder="Link or reference to the supplied material" /></label>
                  <label className="block"><span className={label}>Notes</span><textarea name="notes" maxLength={4000} rows={2} defaultValue={item.notes ?? ''} className={input} placeholder="What is missing, or the next follow-up" /></label>
                  {canEdit && <button type="submit" className={button}>{isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save dependency</button>}
                </fieldset>
              </form>
            </details>
          })}
        </div>
      </section>
    </>}

    <section className="rounded-xl border border-gray-200 bg-white p-5" aria-labelledby="exclusions-title">
      <h3 id="exclusions-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><LockKeyhole className="h-4 w-4 text-gray-500" />Excluded from this scope</h3>
      {conditions?.exclusions.length ? <ul className="mt-3 grid list-inside list-disc grid-cols-1 gap-2 text-sm text-gray-700 sm:grid-cols-2">{conditions.exclusions.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="mt-2 text-sm text-amber-800">Exclusions have not been identified. Review the saved COF before starting work.</p>}
      <p className="mt-4 border-t border-gray-100 pt-3 text-sm text-gray-600">Extra items and quantities need a separate change request or Professional Services agreement. <a href="#deviation-log" className="font-medium text-blue-600 underline underline-offset-2">Record an extra scope request</a>.</p>
    </section>

    <section className="rounded-xl border border-gray-200 bg-white p-5" aria-labelledby="go-live-report-title">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 id="go-live-report-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><FileCheck2 className="h-4 w-4 text-gray-500" />Go-Live Report</h3><p className="mt-2 text-sm text-gray-600">Record delivered work against the signed quantities, then close implementation.</p></div>{report && <Link href={reportHref ?? `/clients/${clientId}/go-live-report`} className={button}><FileText className="h-4 w-4" />Open report</Link>}</div>
      {report ? <p className="mt-4 flex items-center gap-2 text-sm text-green-700"><CheckCircle2 className="h-4 w-4" />Saved {formatDate(report.created_at)}. The report is fixed. Record later submissions under Client dependencies for Professional Support.</p> : <>
        <p className="mt-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-600">{end ? `Save the final report on or after ${formatDate(end)}. Handover stays locked until it is saved.` : 'Record fee receipt to set the reporting date. Handover stays locked until the report is saved.'}</p>
        {canEdit && delivery && <details className="mt-4"><summary className="cursor-pointer py-2 text-sm font-medium text-blue-700">Prepare Go-Live Report</summary><form className="mt-3 space-y-4" onSubmit={(event) => submit(event, publishReport, 'Go-Live Report saved. It is ready to download.')}>
          <fieldset disabled={!editable || isPending} className="space-y-4">
            <label className="block"><span className={label}>Configured work summary</span><textarea name="summary" required maxLength={5000} rows={3} className={input} placeholder="Describe the configuration delivered and the checks completed." /></label>
            <div className="space-y-3">{deliveries.map((item, index) => <div key={item.key} className="rounded-lg border border-gray-200 p-3"><div className="mb-3"><p className="text-sm font-medium text-gray-800">{item.label}</p><p className="mt-1 text-xs text-gray-500">Agreed: {item.agreed}</p></div><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label><span className={label}>Delivered</span>{item.key.startsWith('module:') ? <select required value={item.delivered} onChange={(event) => setDeliveries((items) => items.map((entry, i) => i === index ? { ...entry, delivered: event.target.value } : entry))} className={input}><option value="">Select result</option><option>Configured</option><option>Not configured</option></select> : <input required maxLength={200} value={item.delivered} onChange={(event) => setDeliveries((items) => items.map((entry, i) => i === index ? { ...entry, delivered: event.target.value } : entry))} className={input} placeholder="Actual quantity or result" />}</label><label><span className={label}>Evidence or reason for shortfall</span><input maxLength={2000} value={item.notes} onChange={(event) => setDeliveries((items) => items.map((entry, i) => i === index ? { ...entry, notes: event.target.value } : entry))} className={input} /></label></div></div>)}</div>
            <input type="hidden" name="deliveries" value={JSON.stringify(deliveries)} />
            <label className="block"><span className={label}>Outstanding work and next owner</span><textarea name="outstanding" required maxLength={5000} rows={3} className={input} placeholder="List open work, late inputs and support follow-up. Enter None if there are no open items." /></label>
            <p className="text-xs leading-relaxed text-gray-500">Saving creates the final internal report, including dependency dates and exclusions. It does not send the report to the client or change the subscription terms.</p>
            <button type="submit" disabled={!publishReady || isPending} className={button}>{isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />}Save final Go-Live Report</button>
          </fieldset>
        </form></details>}
      </>}
    </section>
  </section>
}
