'use client'

import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Banknote, CheckCircle2, ClipboardList, FileCheck2, FileText, Loader2, LockKeyhole, Save, Send, ShieldCheck, X } from 'lucide-react'
import type { CofScope } from '@/lib/cof-types'
import { DELIVERY_STATUSES, dependencyState, getImplementationEnd, getScopeDeliverables, validateReportDeliveries, type ClientDependency, type DeliveryRecord, type DeliveryStatus, type GoLiveReport, type InputState, type ReportShare } from '@/lib/cof-workflow'
import { needsNoSetup } from '@/lib/cof-plan'
import { formatDate } from '@/lib/utils'
import { useClientMutation } from './useClientMutation'
import { localDateInput } from './plan-dates'
import { recordFeeAction, recordClientInputAction, publishGoLiveReportAction, recordReportShareAction } from './workflow-actions'

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-500'
const label = 'mb-1.5 block text-xs font-medium text-gray-600'
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50'
// Row-level saves repeat down the list, so they stay quiet; one filled button per section.
const quietButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50'
const inputStates: Record<InputState, { text: string; className: string }> = {
  received: { text: 'Received', className: 'bg-green-50 text-green-700' },
  missing: { text: 'Not received', className: 'bg-gray-100 text-gray-600' },
  late: { text: 'Received late · Professional Support', className: 'bg-amber-50 text-amber-800' },
  support: { text: 'Missing · Professional Support', className: 'bg-amber-50 text-amber-800' },
}

/** The client page places these apart: setup under the plan, the report in the side column, exclusions at the bottom. */
export type WorkflowPart = 'setup' | 'exclusions' | 'report'

export default function DeliveryWorkflow({ clientId, scope, delivery, dependencies, report, share, openTasks, taskDone = {}, canEdit, simulation = false, actions, reportHref, parts = ['setup', 'exclusions', 'report'], compact = false }: {
  clientId: string
  scope: CofScope
  delivery: DeliveryRecord | null
  dependencies: ClientDependency[]
  report: GoLiveReport | null
  /** When the saved report went to the client; undefined where sharing is not tracked (local sandbox). */
  share?: ReportShare | null
  /** Plan tasks still open, excluding the Go-Live Report and handover. */
  openTasks: number
  /** From scopeTaskDone(): whether each scope row's plan tasks are done. */
  taskDone?: Record<string, boolean>
  canEdit: boolean
  simulation?: boolean
  actions?: {
    recordFee: (id: string, data: FormData) => Promise<void>
    saveInput: (id: string, data: FormData) => Promise<void>
    publishReport: (id: string, data: FormData) => Promise<void>
  }
  reportHref?: string
  /** Which parts to show; all of them by default. */
  parts?: WorkflowPart[]
  /** Side-column layout: no card border, and the report form opens in a dialog. */
  compact?: boolean
}) {
  const { isPending, error, setError, start } = useClientMutation()
  const [saved, setSaved] = useState('')
  // Rows whose plan tasks are done start as Configured; the rest wait for a choice.
  const [deliveries, setDeliveries] = useState(() => getScopeDeliverables(scope).map((item) => { const done = taskDone[item.key] || needsNoSetup(item); return { ...item, status: (done ? 'configured' : '') as DeliveryStatus | '', delivered: done ? item.agreed : '', notes: '' } }))
  const planMismatch = (item: { key: string; label: string; status: DeliveryStatus | '' }) => item.status && item.key in taskDone && !needsNoSetup(item) && (item.status === 'configured') !== taskDone[item.key] ? (taskDone[item.key] ? 'Its plan task is marked done.' : 'Its plan task is still open.') : ''
  const mismatches = deliveries.filter(planMismatch).length
  const conditions = delivery?.conditions ?? scope.conditions
  const today = localDateInput()
  const end = getImplementationEnd(delivery?.fee_received_on ?? null, scope.implementationDays)
  const professionalSupport = scope.conditions.lateSubmissionPolicy !== 'not_in_cof'
  const editable = canEdit
  const reportReady = Boolean(editable && !report && delivery?.fee_received_on && end && (today >= end || openTasks === 0))
  const received = dependencies.filter((item) => Boolean(item.received_on)).length
  const recordFee = actions?.recordFee ?? recordFeeAction
  const saveInput = actions?.saveInput ?? recordClientInputAction
  const publishReport = actions?.publishReport ?? publishGoLiveReportAction

  function submit(event: FormEvent<HTMLFormElement>, action: (id: string, data: FormData) => Promise<void>, message: string) {
    event.preventDefault()
    if (isPending || !editable) return
    const data = new FormData(event.currentTarget)
    setSaved('')
    if (action === publishReport) {
      try { validateReportDeliveries(deliveries, scope) }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Check the results before saving.'); return }
    }
    start(async () => { await action(clientId, data); setSaved(message) })
  }

  const updateDelivery = (index: number, patch: Partial<typeof deliveries[number]>) => setDeliveries((items) => items.map((entry, i) => i === index ? { ...entry, ...patch } : entry))
  const show = (part: WorkflowPart) => parts.includes(part)
  const card = compact ? '' : 'rounded-xl border border-gray-200 bg-white p-5'
  // In the side column the report form is too wide, so it opens in a dialog.
  const [reportOpen, setReportOpen] = useState(false)
  const reportDialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!reportOpen) return
    const dialog = reportDialog.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [reportOpen])
  useEffect(() => { if (report) setReportOpen(false) }, [report])

  return <section id={show('setup') ? 'delivery-workflow' : undefined} className="space-y-4" aria-label={show('setup') ? undefined : 'Onboarding'} aria-labelledby={show('setup') ? 'delivery-workflow-title' : undefined}>
    {show('setup') && <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 id="delivery-workflow-title" className="flex items-center gap-2 text-lg font-semibold text-gray-900"><ShieldCheck className="h-5 w-5 text-gray-500" />Onboarding</h2><p className="mt-1 text-sm text-gray-600">COF {scope.reference}</p></div>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600"><LockKeyhole className="h-3.5 w-3.5" />{simulation ? 'COF terms · simulation' : 'Signed terms'}</span>
    </div>}
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {saved && <p role="status" className="flex items-center gap-2 text-sm text-green-700"><CheckCircle2 className="h-4 w-4" />{saved}</p>}

    {show('setup') && <section id="fee-receipt" className="scroll-mt-24 rounded-xl border border-gray-200 bg-white p-5" aria-labelledby="fee-title">
      <h3 id="fee-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><Banknote className="h-4 w-4 text-gray-500" />Fee receipt and onboarding period</h3>
      <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-lg bg-gray-50 p-3"><dt className="text-xs text-gray-500">Onboarding period</dt><dd className="mt-1 font-semibold text-gray-900">{scope.implementationDays} days</dd></div>
        <div className="rounded-lg bg-gray-50 p-3"><dt className="text-xs text-gray-500">Day 1 (fee received)</dt><dd className="mt-1 font-semibold text-gray-900">{delivery?.fee_received_on ? formatDate(delivery.fee_received_on) : 'Waiting for fee'}</dd></div>
        <div className="rounded-lg bg-gray-50 p-3"><dt className="text-xs text-gray-500">Period ends</dt><dd className="mt-1 font-semibold text-gray-900">{end ? formatDate(end) : 'Set when the fee is received'}</dd></div>
      </dl>
      {delivery?.fee_received_on ? <p className="mt-3 break-words text-sm text-gray-600">Payment reference: {delivery.fee_reference}</p> : <>
        <p className="mt-3 text-sm text-gray-600">Record the fee receipt to start the plan.</p>
        {canEdit && delivery && <form className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(event) => submit(event, recordFee, 'Fee receipt recorded. The onboarding period has started.')}>
          <fieldset disabled={!editable || isPending} className="contents">
            <label className="block"><span className={label}>Fee received on</span><DateInput name="fee_received_on" required max={today} className={input} /></label>
            <label className="block"><span className={label}>Payment reference</span><input name="fee_reference" required maxLength={1000} placeholder="Receipt number or finance confirmation" className={input} /></label>
            <label className="flex items-start gap-2.5 text-sm text-gray-700 sm:col-span-2"><input type="checkbox" name="fee_confirmed" value="true" required className="mt-1 h-4 w-4 shrink-0 accent-blue-600" /><span>{simulation ? 'Simulate fee receipt for this local demo.' : 'I checked that the onboarding fee in the COF has been received.'}</span></label>
            <div className="sm:col-span-2"><button className={button} type="submit">{isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Record fee receipt</button></div>
          </fieldset>
        </form>}
      </>}
    </section>}

    {show('setup') && <section id="client-inputs" className="scroll-mt-24 rounded-xl border border-gray-200 bg-white p-5" aria-labelledby="inputs-title">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 id="inputs-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><ClipboardList className="h-4 w-4 text-gray-500" />Client inputs</h3><span className="text-xs text-gray-500">{received} of {dependencies.length} received</span></div>
      <p className="mt-2 text-sm text-gray-600">Enter the date each input arrives.{professionalSupport && ' Anything missing at the end of the period is done later under monthly Professional Support hours.'}</p>
      <ul className="mt-4 divide-y divide-gray-100">
        {dependencies.map((item) => {
          const state = inputStates[dependencyState(item, end, today, professionalSupport)]
          return <li key={`${item.id}:${item.received_on}`} className="py-3 first:pt-0 last:pb-0">
            <form onSubmit={(event) => submit(event, saveInput, `${item.label} saved.`)} className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_160px_minmax(0,1fr)_auto] lg:items-end">
              <input type="hidden" name="input_key" value={item.dependency_key} />
              <div><p className="text-sm font-medium text-gray-800">{item.label}</p>{item.dependency_key === 'configuration-data' && <p className="text-xs text-gray-500">The requirements sheet Taqtics sends the client to fill in</p>}<span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs ${state.className}`}>{state.text}</span></div>
              <fieldset disabled={!editable || isPending} className="contents">
                <label className="block"><span className={label}>Received on</span><DateInput name="received_on" max={today} defaultValue={item.received_on ?? ''} className={input} /></label>
                <label className="block"><span className={label}>Notes</span><input name="notes" maxLength={4000} defaultValue={item.notes ?? ''} placeholder="What was shared or is missing" className={input} /></label>
                {canEdit && <button type="submit" className={quietButton} aria-label={`Save ${item.label}`}>{isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save</button>}
              </fieldset>
            </form>
          </li>
        })}
      </ul>
    </section>}

    {show('exclusions') && <section className="rounded-xl border border-gray-200 bg-white p-5" aria-labelledby="exclusions-title">
      <h3 id="exclusions-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><LockKeyhole className="h-4 w-4 text-gray-500" />Not included</h3>
      <ul className="mt-3 grid list-inside list-disc grid-cols-1 gap-2 text-sm text-gray-700 sm:grid-cols-2">{conditions.exclusions.map((item) => <li key={item}>{item}</li>)}</ul>
      <p className="mt-4 border-t border-gray-100 pt-3 text-sm text-gray-600">Extra items or quantities need a Change Request (CRF) or Professional Services. <a href="#deviation-log" className="font-medium text-blue-600 underline underline-offset-2">Log an extra request</a>.</p>
    </section>}

    {show('report') && <section id="go-live-report" className={`scroll-mt-24 ${card}`} aria-labelledby="go-live-report-title">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 id="go-live-report-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><FileCheck2 className="h-4 w-4 text-gray-500" />Go-Live Report</h3><p className={`mt-2 text-gray-600 ${compact ? 'text-xs' : 'text-sm'}`}>Summarise what was configured against each in-scope row. Handover needs a saved report.</p></div>{report && <Link href={reportHref ?? `/clients/${clientId}/go-live-report`} className={button}><FileText className="h-4 w-4" />Open report</Link>}</div>
      {report ? <>
        <p className="mt-4 flex items-center gap-2 text-sm text-green-700"><CheckCircle2 className="h-4 w-4" />Saved {formatDate(report.created_at)}. The report is final.</p>
        {share !== undefined && <div className="mt-4 border-t border-gray-100 pt-4">
          {share
            ? <p className="flex flex-wrap items-center gap-x-2 text-sm text-gray-700"><Send className="h-4 w-4 text-gray-500" aria-hidden="true" />Sent to {share.sent_to} on {formatDate(share.sent_on)}{share.acknowledged_on && <span className="text-green-700">· Acknowledged {formatDate(share.acknowledged_on)}</span>}</p>
            : <p className="text-sm text-gray-600">Record when you send this report to the client.</p>}
          {canEdit && !share?.acknowledged_on && <form className={`mt-3 grid grid-cols-1 gap-3 ${compact ? '' : 'sm:grid-cols-[1fr_1fr_auto] sm:items-end'}`} onSubmit={(event) => submit(event, recordReportShareAction, share ? 'Acknowledgement recorded.' : 'Recorded as sent.')}>
            {share ? <>
              <input type="hidden" name="sent_on" value={share.sent_on} /><input type="hidden" name="sent_to" value={share.sent_to} />
              <label className="block sm:col-span-2"><span className={label}>Client acknowledged on</span><DateInput name="acknowledged_on" required min={share.sent_on} max={today} className={input} /></label>
            </> : <>
              <label className="block"><span className={label}>Sent on</span><DateInput name="sent_on" required max={today} defaultValue={today} className={input} /></label>
              <label className="block"><span className={label}>Sent to</span><input name="sent_to" required maxLength={320} placeholder="name@client.com" className={input} /></label>
            </>}
            <button type="submit" disabled={isPending} className={quietButton}>{isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{share ? 'Record acknowledgement' : 'Record as sent'}</button>
          </form>}
        </div>}
      </> : <>
        {!reportReady && <p className="mt-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-600">{!delivery?.fee_received_on ? 'Available once the fee is received.' : `Available when all tasks are done or on ${end ? formatDate(end) : 'the last day of the period'}.`}</p>}
        {canEdit && reportReady && compact && <button type="button" onClick={() => setReportOpen(true)} className={`${button} mt-3 w-full`}><FileCheck2 className="h-4 w-4" />Write Go-Live Report</button>}
        {canEdit && reportReady && (!compact || reportOpen) && <ReportFrame dialog={compact ? reportDialog : null} onClose={() => setReportOpen(false)} busy={isPending}>
        {compact && error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <form className="mt-4 space-y-4" onSubmit={(event) => submit(event, publishReport, 'Go-Live Report saved. It is ready to download.')}>
          <fieldset disabled={isPending} className="space-y-4">
            <label className="block"><span className={label}>Summary</span><textarea name="summary" required maxLength={5000} rows={3} className={input} placeholder="What was configured and checked." /></label>
            <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-gray-500"><tr><th className="pb-2 font-medium">Row</th><th className="pb-2 font-medium">Agreed</th><th className="pb-2 font-medium">Result</th><th className="pb-2 font-medium">Delivered</th><th className="pb-2 font-medium">Note</th></tr></thead>
              <tbody className="divide-y divide-gray-100">{deliveries.map((item, index) => <tr key={item.key} className="align-top">
                <th scope="row" className="py-2 pr-3 font-medium text-gray-800">{item.label}</th>
                <td className="py-2 pr-3 text-gray-600">{item.agreed}</td>
                <td className="py-2 pr-3">{needsNoSetup(item) ? <span className="block py-1.5 text-gray-600">Included, no setup</span> : <><Select required aria-label={`${item.label}: result`} value={item.status} onChange={(event) => updateDelivery(index, { status: event.target.value as DeliveryStatus })} className={input}><option value="">Choose</option>{DELIVERY_STATUSES.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}</Select>{planMismatch(item) && <p className="mt-1 text-xs text-amber-700">{planMismatch(item)}</p>}</>}</td>
                <td className="py-2 pr-3"><input aria-label={`${item.label}: delivered`} maxLength={200} value={item.delivered} onChange={(event) => updateDelivery(index, { delivered: event.target.value })} className={input} placeholder="e.g. 20" /></td>
                <td className="py-2"><input aria-label={`${item.label}: note`} maxLength={2000} value={item.notes} required={Boolean(item.status) && item.status !== 'configured'} onChange={(event) => updateDelivery(index, { notes: event.target.value })} className={input} placeholder={item.status && item.status !== 'configured' ? 'What is outstanding' : 'Optional'} /></td>
              </tr>)}</tbody>
            </table></div>
            <input type="hidden" name="deliveries" value={JSON.stringify(deliveries)} />
            <label className="block"><span className={label}>Outstanding work</span><textarea name="outstanding" maxLength={5000} rows={2} required={openTasks > 0} className={input} placeholder={openTasks > 0 ? 'Open tasks and who completes them' : 'Optional'} /></label>
            {mismatches > 0 && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{mismatches === 1 ? "1 row doesn't match" : `${mismatches} rows don't match`} the plan. Check the result or update the task, or save if the difference is intended.</p>}
            <p className="text-xs text-gray-500">You can't edit the report after saving.</p>
            <button type="submit" className={button}>{isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />}Save Go-Live Report</button>
          </fieldset>
        </form>
        </ReportFrame>}
      </>}
    </section>}
  </section>
}

/** The report form in place, or in a modal dialog when the workflow sits in the side column. */
function ReportFrame({ dialog, onClose, busy, children }: { dialog: React.RefObject<HTMLDialogElement | null> | null; onClose: () => void; busy: boolean; children: React.ReactNode }) {
  if (!dialog) return <>{children}</>
  return <dialog ref={dialog} aria-labelledby="report-dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }} style={{ width: 'calc(100% - 2rem)' }} className="max-h-[90vh] max-w-4xl rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-black/30 backdrop:backdrop-blur-sm">
    <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
      <h2 id="report-dialog-title" className="flex items-center gap-2 font-semibold text-gray-900"><FileCheck2 className="h-4 w-4 text-gray-500" />Go-Live Report</h2>
      <button type="button" disabled={busy} aria-label="Close Go-Live Report" onClick={onClose} className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"><X className="h-4 w-4" /></button>
    </div>
    <div className="px-6 pb-6 pt-2">{children}</div>
  </dialog>
}
