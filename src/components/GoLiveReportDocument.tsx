import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { DELIVERY_STATUSES, dependencyState, type GoLiveReport } from '@/lib/cof-workflow'
import { needsNoSetup } from '@/lib/cof-plan'
import { formatDate } from '@/lib/utils'
import ReportDownloadButton from '@/app/(app)/clients/ReportDownloadButton'
import BrandDocument from '@/components/brand/BrandDocument'
import { DocSection, DocTable, KpiCard, StatusBadge, type BadgeTone } from '@/components/brand/DocParts'

const inputLabels = { received: 'Received', missing: 'Not received', late: 'Received late · Professional Support', support: 'Missing · Professional Support' }
const inputTone: Record<keyof typeof inputLabels, BadgeTone> = { received: 'success', missing: 'error', late: 'warning', support: 'warning' }
const resultLabel = (row: { label: string; status: string }) => row.status === 'configured' && needsNoSetup(row) ? 'Included' : DELIVERY_STATUSES.find(item => item.value === row.status)?.label ?? row.status
const resultTone = (status: string): BadgeTone => status === 'configured' ? 'success' : status === 'partial' ? 'warning' : 'error'
const stepTone = (status: string): BadgeTone => status === 'done' ? 'success' : status === 'in_progress' ? 'info' : 'neutral'

/** The saved COF Go-Live Report (accounts created from a signed COF), in the Taqtics document style. */
export default function GoLiveReportDocument({ savedReport, backHref, simulation = false }: { savedReport: GoLiveReport; backHref: string; simulation?: boolean }) {
  const report = savedReport.report
  const scope = report.scope
  const clientName = scope.client.name
  const recordedOn = savedReport.created_at.slice(0, 10)
  const professionalSupport = savedReport.report.conditions.lateSubmissionPolicy !== 'not_in_cof'
  const agreement = report.source.agreement

  return (
    <BrandDocument
      toolbar={<>
        <Link href={backHref} className="inline-flex items-center gap-2"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to client</Link>
        <ReportDownloadButton clientName={clientName} report="go-live-report" />
      </>}
      label={`Go-Live Report · COF ${scope.reference}`}
      eyebrow="Go-live report"
      title={clientName}
      subtitle={`COF ${scope.reference} · saved ${formatDate(savedReport.created_at)}`}
      notice={simulation ? <p className="tq-callout text-sm">Local simulation using the uploaded COF. Signing, fee receipt and delivery events are demo records. The original COF is unsigned.</p> : undefined}
      footerNote={`Report reference ${savedReport.id}`}
    >
      <DocSection number={1} eyebrow="Onboarding period" title="Onboarding Period">
        <div className="tq-kpis">
          <KpiCard label="Fee received · Day 1" value={formatDate(report.fee_received_on)} />
          <KpiCard label="Onboarding period" value={`${scope.implementationDays} days`} note="Calendar days" />
          <KpiCard label="Period ended" value={formatDate(report.period_end)} />
        </div>
      </DocSection>

      <DocSection number={2} eyebrow="Configured work" title="Configured Work">
        <p className="tq-text">{report.summary}</p>
      </DocSection>

      <DocSection number={3} eyebrow="Scope" title="Agreed Scope and What Was Configured">
        <DocTable minWidth={620} head={<><th>Row</th><th>Agreed</th><th>Result</th><th>Delivered</th><th>Note</th></>}>
          {report.deliveries.map((item) => (
            <tr key={item.key}>
              <td className="tq-strong">{item.label}</td>
              <td className="tq-muted" style={{ whiteSpace: 'pre-wrap' }}>{item.agreed}</td>
              <td><StatusBadge tone={resultTone(item.status)}>{resultLabel(item)}</StatusBadge></td>
              <td style={{ whiteSpace: 'pre-wrap' }}>{item.delivered || '—'}</td>
              <td className="tq-muted" style={{ whiteSpace: 'pre-wrap' }}>{item.notes || '—'}</td>
            </tr>
          ))}
        </DocTable>
      </DocSection>

      <DocSection number={4} eyebrow="Client inputs" title="Client Inputs">
        <DocTable head={<><th>Input</th><th>Status</th><th>Received</th><th>Note</th></>}>
          {report.dependencies.map((item) => {
            const state = dependencyState(item, report.period_end, recordedOn, professionalSupport)
            return (
              <tr key={item.dependency_key}>
                <td className="tq-strong">{item.label}</td>
                <td><StatusBadge tone={inputTone[state]}>{inputLabels[state]}</StatusBadge></td>
                <td className="tq-muted">{item.received_on ? formatDate(item.received_on) : '—'}</td>
                <td className="tq-muted" style={{ whiteSpace: 'pre-wrap' }}>{item.notes || '—'}</td>
              </tr>
            )
          })}
        </DocTable>
        {professionalSupport && <p className="tq-caption mt-3">Inputs missing at the end of the period, or received after it, are completed under monthly Professional Support hours.</p>}
      </DocSection>

      <DocSection number={5} eyebrow="Follow-up" title="Outstanding Work and Follow-Up">
        <p className="tq-text">{report.outstanding}</p>
      </DocSection>

      <DocSection number={6} eyebrow="Exclusions" title="Exclusions and Changes">
        <ul className="list-disc pl-5 space-y-2 tq-text">{report.conditions.exclusions.map((item) => <li key={item}>{item}</li>)}</ul>
        <p className="tq-muted mt-4">{report.conditions.clauses.changeControl}</p>
      </DocSection>

      <DocSection number={7} eyebrow="Plan" title="Plan Status When This Report Was Saved">
        <DocTable head={<><th>Day</th><th>Work</th><th>Status</th></>}>
          {report.steps.map((step) => (
            <tr key={step.id}>
              <td className="tq-muted whitespace-nowrap">{step.ideated_day_range}</td>
              <td className="tq-strong">{step.step_name}</td>
              <td><StatusBadge tone={stepTone(step.status)}>{step.status === 'done' ? 'Done' : step.status === 'in_progress' ? 'In progress' : 'Not started'}</StatusBadge></td>
            </tr>
          ))}
        </DocTable>
      </DocSection>

      <p className="tq-caption">Source: {report.source.fileName}{agreement ? ` · ${simulation ? 'Simulated signing' : 'Signed COF'}${agreement.signedOn ? ` ${formatDate(agreement.signedOn)}` : ''}${agreement.signerName ? ` · ${agreement.signerName}` : ` · confirmed ${formatDate(agreement.confirmedAt)}`}` : ''}</p>
    </BrandDocument>
  )
}
