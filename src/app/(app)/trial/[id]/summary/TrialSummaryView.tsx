import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { formatDate, todayIso } from '@/lib/utils'
import { trialEndsOn } from '@/lib/trials'
import { istDateTime } from '@/lib/ist'
import { summarizeTrial, summaryFindings, type SummarySubmission } from '@/lib/trial-summary'
import BrandDocument, { DocSection, DocTable, KpiCard, StatusBadge, type BadgeTone } from '@/components/brand/BrandDocument'
import ReportDownloadButton from '../../../clients/ReportDownloadButton'
import type { TrialAccount, TrialUseCase } from '@/lib/types'

export type SummaryTrial = TrialAccount & { owner: { full_name: string | null; email: string } | null }

const USE_CASE_BADGE: Record<string, [BadgeTone, string]> = {
  in_use: ['success', 'In use'], shared: ['info', 'Shared with your team'], configured: ['info', 'Configured'], to_build: ['neutral', 'Planned'],
}
const fmtPct = (v: number | null) => v === null ? '—' : `${v}%`
const dayLabel = (day: string) => formatDate(day).replace(/ \d{4}$/, '')

/**
 * The closure-call summary for the prospect, in the Taqtics brand: what their team did during the trial
 * and what the checks found, from the live submissions (the Taqtics team's own submissions left out).
 * Client-facing: no notes, no pricing, nothing internal.
 */
export default function TrialSummaryView({ trial, useCases: allUseCases, submissions: rows }: { trial: SummaryTrial; useCases: TrialUseCase[]; submissions: SummarySubmission[] }) {
  const id = trial.id
  const useCases = allUseCases.filter(u => u.status !== 'dropped' && (u.title || u.form_id))
  const end = trialEndsOn(trial)
  const s = summarizeTrial(rows, { start: trial.trial_start_date, end: end && end < todayIso() ? end : null })
  const findings = summaryFindings(s)
  const maxDay = Math.max(1, ...s.days.map(d => d.submissions))
  const ranked = s.storeRows.filter(r => r.avgCompliance !== null)
  const best = ranked.length >= 2 ? [...ranked].sort((a, b) => b.avgCompliance! - a.avgCompliance!)[0] : null
  const worst = ranked.length >= 2 ? [...ranked].sort((a, b) => a.avgCompliance! - b.avgCompliance!)[0] : null
  const showExtremes = !!best && !!worst && best.avgCompliance! - worst.avgCompliance! >= 5
  const modules = [...new Set([...useCases.map(u => u.module).filter((m): m is string => !!m), ...(trial.modules ?? [])])]
  const implementation = trial.owner?.full_name || null
  let n = 0
  const next = () => ++n

  const toolbar = (
    <>
      <Link href={`/trial/${id}`} className="inline-flex items-center gap-2"><ArrowLeft className="w-4 h-4" aria-hidden="true" />Back to trial</Link>
      <ReportDownloadButton clientName={trial.name} report="trial-summary" />
    </>
  )

  return (
    <BrandDocument
      toolbar={toolbar}
      label="Free Trial Summary"
      eyebrow="Free Trial Summary"
      title={trial.name}
      subtitle="What your team did with Taqtics during the trial, and what the checks found."
      notice={!s.submissions ? <p className="text-xs text-amber-800 bg-amber-50 rounded-md px-3 py-2">No client submissions have reached the tracker for this trial yet. Check that the trial&apos;s Taqtics URL and use case Form IDs are set.</p> : undefined}
      meta={[
        ['Trial period', trial.trial_start_date ? `${formatDate(trial.trial_start_date)} – ${end ? formatDate(end) : 'ongoing'}` : 'Not scheduled'],
        ['Stores in the trial', trial.stores_in_trial != null ? String(trial.stores_in_trial) : s.stores ? String(s.stores) : null],
        ['Checklists', s.forms ? String(s.forms) : null],
        ['Implementation lead', implementation],
        ['Sales', trial.sales_spoc],
        ['Prepared', formatDate(todayIso())],
      ]}
      footerNote={`Confidential · prepared for ${trial.name}`}
    >
      <DocSection number={next()} eyebrow="At a glance" title="Trial at a Glance">
        <div className="tq-kpis">
          <KpiCard label="Checklists submitted" value={s.submissions} note={s.activeDays ? `over ${s.activeDays} ${s.activeDays === 1 ? 'day' : 'days'}` : undefined} />
          <KpiCard label="Stores active" value={s.stores} note={trial.stores_in_trial ? `of ${trial.stores_in_trial} in the trial` : undefined} />
          <KpiCard label="People submitting" value={s.users} />
          <KpiCard label="Average compliance" value={fmtPct(s.avgCompliance)} />
          <KpiCard label="Submitted on time" value={fmtPct(s.onTimePct)} />
          <KpiCard label="Action points raised" value={s.actionPoints} note={s.nonCompliances ? `for ${s.nonCompliances} non-compliances` : undefined} />
        </div>
      </DocSection>

      {findings.length > 0 && (
        <DocSection number={next()} eyebrow="Findings" title="What We Saw">
          <ul className="tq-list" data-pdf-block>
            {findings.map(f => <li key={f}>{f}</li>)}
          </ul>
        </DocSection>
      )}

      {s.days.length > 0 && (
        <DocSection number={next()} eyebrow="Activity" title="Day by Day">
          <DocTable head={<><th>Day</th><th>Checklists submitted</th><th className="tq-num">Stores</th><th className="tq-num">Avg compliance</th></>}>
            {s.days.map(d => (
              <tr key={d.day}>
                <td className="tq-strong">{dayLabel(d.day)}</td>
                <td>
                  <span className="flex items-center gap-2" title={`${d.submissions} submitted`}>
                    <span className="tq-num" style={{ minWidth: 24 }}>{d.submissions}</span>
                    {d.submissions > 0 && <span aria-hidden="true" style={{ display: 'inline-block', height: 8, width: `${Math.max(4, (d.submissions / maxDay) * 160)}px`, background: '#0056A5', borderRadius: '0 4px 4px 0' }} />}
                  </span>
                </td>
                <td className="tq-num">{d.stores || '—'}</td>
                <td className="tq-num">{fmtPct(d.avgCompliance)}</td>
              </tr>
            ))}
          </DocTable>
        </DocSection>
      )}

      {s.storeRows.length > 0 && (
        <DocSection number={next()} eyebrow="Stores" title="Store by Store">
          <DocTable head={<><th>Store</th><th className="tq-num">Submitted</th><th className="tq-num">Avg compliance</th><th className="tq-num">Non-compliances</th><th>Last submission</th></>}>
            {s.storeRows.map(r => (
              <tr key={r.store}>
                <td className="tq-strong">
                  {r.store}
                  {showExtremes && r.store === best!.store && <> <StatusBadge tone="success">Highest compliance</StatusBadge></>}
                  {showExtremes && r.store === worst!.store && <> <StatusBadge tone="warning">Most room to improve</StatusBadge></>}
                </td>
                <td className="tq-num">{r.submissions}</td>
                <td className="tq-num">{fmtPct(r.avgCompliance)}</td>
                <td className="tq-num">{r.nonCompliances}</td>
                <td className="tq-muted">{istDateTime(r.lastAt)}</td>
              </tr>
            ))}
          </DocTable>
        </DocSection>
      )}

      {s.formRows.length > 0 && (
        <DocSection number={next()} eyebrow="Checklists" title="Checklists Used">
          <DocTable head={<><th>Checklist</th><th className="tq-num">Submitted</th><th className="tq-num">Avg compliance</th><th className="tq-num">On time</th><th className="tq-num">Avg time</th></>}>
            {s.formRows.map(f => (
              <tr key={`${f.formId}-${f.form}`}>
                <td className="tq-strong">{f.form}{f.formId && <span className="tq-sub">{f.formId}</span>}</td>
                <td className="tq-num">{f.submissions}</td>
                <td className="tq-num">{fmtPct(f.avgCompliance)}</td>
                <td className="tq-num">{fmtPct(f.onTimePct)}</td>
                <td className="tq-num">{f.avgMinutes !== null ? `${f.avgMinutes} min` : '—'}</td>
              </tr>
            ))}
          </DocTable>
        </DocSection>
      )}

      {(trial.use_case_notes || useCases.length > 0) && (
        <DocSection number={next()} eyebrow="Your requirements" title="What You Asked For">
          {trial.use_case_notes && <p className="tq-text" data-pdf-block style={{ whiteSpace: 'pre-line', marginBottom: 12 }}>{trial.use_case_notes}</p>}
          {useCases.length > 0 && (
            <DocTable head={<><th>Use case</th><th>Module</th><th>Who uses it</th><th>Status</th></>}>
              {useCases.map(u => {
                const [tone, label] = USE_CASE_BADGE[u.status] ?? ['neutral', u.status]
                return (
                  <tr key={u.id}>
                    <td className="tq-strong">{u.title || u.form_id}{u.details && <span className="tq-sub">{u.details}</span>}</td>
                    <td className="tq-muted">{u.module ?? '—'}</td>
                    <td className="tq-muted">{u.assigned_to ?? '—'}</td>
                    <td><StatusBadge tone={tone}>{label}</StatusBadge></td>
                  </tr>
                )
              })}
            </DocTable>
          )}
        </DocSection>
      )}

      <DocSection number={next()} eyebrow="Next steps" title="Taking It Live">
        <dl className="tq-meta" style={{ marginTop: 0 }}>
          <div data-pdf-block><dt>Stores to roll out</dt><dd>{trial.total_stores ?? 'To be agreed'}{trial.stores_in_trial && trial.total_stores ? ` (the trial covered ${trial.stores_in_trial})` : ''}</dd></div>
          <div data-pdf-block><dt>Checklists ready to go live</dt><dd>{s.forms ? s.formRows.map(f => f.form).join(', ') : useCases.filter(u => u.status === 'in_use' || u.status === 'configured').map(u => u.title).join(', ') || 'To be agreed'}</dd></div>
          <div data-pdf-block style={{ gridColumn: '1 / -1' }}><dt>Modules</dt><dd>{modules.join(', ') || 'To be agreed'}</dd></div>
        </dl>
        {s.lastAt && <p className="tq-caption" data-pdf-block style={{ marginTop: 12 }}>Figures from {istDateTime(s.firstAt!)} to {istDateTime(s.lastAt)} (India time). Submissions by the Taqtics team are not included.</p>}
      </DocSection>
    </BrandDocument>
  )
}
