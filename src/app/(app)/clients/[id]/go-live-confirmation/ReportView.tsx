import Link from 'next/link'
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { ArrowLeft } from 'lucide-react'
import ReportDownloadButton from '../../ReportDownloadButton'
import { ReportNarrative, ReportScope } from './ReportEditors'
import BrandDocument from '@/components/brand/BrandDocument'
import { DocSection, DocTable, KpiCard, StatusBadge } from '@/components/brand/DocParts'
import { DOCUMENT_TYPES, MARKERS, PHASE_MARKERS, STAGE_LABEL, accountStage, markerMap, periodOf, phaseAsPlan, phaseStage, plannedOn, type withPhases } from '@/lib/implementations'
import { formatDate } from '@/lib/utils'
import type { ClientDependency } from '@/lib/cof-workflow'
import type { Client, ClientDateChange, ClientDocument, ClientMarker, ClientPhase, ClientScopeRow, ClientSpoc, DeviationLogEntry, Profile } from '@/lib/types'

export interface Confirmation {
  phase_id: string | null
  summary: string | null
  configured: string | null
  outstanding: string | null
  client_feedback: string | null
  notes: string | null
  updated_by_name: string | null
  updated_at: string
}

export interface ReportData {
  documents: ClientDocument[]
  dateChanges: ClientDateChange[]
  scopeRows: ClientScopeRow[]
  deviations: DeviationLogEntry[]
  spocs: ClientSpoc[]
  inputs: ClientDependency[]
  saved: Confirmation | null
  goLive: string | null
  liveStores: { functional: number; snapshot_date: string } | null
  hasOldReport: boolean
}

const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const earliest = (dates: (string | null | undefined)[]) => dates.filter((d): d is string => !!d).sort()[0] ?? null
const latest = (dates: (string | null | undefined)[]) => dates.filter((d): d is string => !!d).sort().at(-1) ?? null
const endOf = (start: string | null, days: number) => (start ? iso(addDays(parseISO(start), days)) : null)
const docLabel = (t: string) => DOCUMENT_TYPES.find(d => d.value === t)?.label ?? t
const FIELD_LABEL: Record<ClientDateChange['field'], string> = { go_live: 'Go-live', start: 'Start', tentative_start: 'Tentative start', onboarding_period: 'Onboarding period' }
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

function Variance({ planned, done }: { planned: string | null; done: string | null }) {
  if (!planned || !done) return <span className="tq-faint">—</span>
  const diff = differenceInCalendarDays(parseISO(done), parseISO(planned))
  if (diff === 0) return <StatusBadge tone="success">On plan</StatusBadge>
  return diff > 0 ? <StatusBadge tone="error">{days(diff)} late</StatusBadge> : <StatusBadge tone="success">{days(-diff)} early</StatusBadge>
}

const NotYet = () => <span className="tq-faint">Not yet</span>

/** The Go-Live Confirmation Report for an account, or one phase of it, in the Taqtics document style. */
export default function GoLiveConfirmationView({ id, client, phase, clientCopy, canEdit, data }: {
  id: string
  client: ReturnType<typeof withPhases<Client>>
  phase: ClientPhase | null
  clientCopy: boolean
  canEdit: boolean
  data: ReportData
}) {
  const phases = client.phases ?? []
  const phaseId = phase?.id ?? null
  const owner = client.owner as Profile | null
  const inScope = <T extends { phase_id?: string | null }>(items: T[]) => (phase ? items.filter(i => i.phase_id === phase.id) : items)

  const documents = inScope(data.documents)
  const dateChanges = inScope(data.dateChanges)
  const scopeRows = inScope(data.scopeRows)
  const deviationLog = data.deviations.filter(d => !clientCopy || d.client_visible)
  const clientSpocs = data.spocs
  const inputs = data.inputs
  const saved = data.saved
  const phaseMarkersOf = (p: ClientPhase): ClientMarker[] => client.phaseMarkers[p.id] ?? []
  const allMarkers = [...(client.markers ?? []), ...Object.values(client.phaseMarkers).flat()]
  const handedOver = markerMap(client.markers).handed_over
  const csm = client.csm_name || client.handed_over_to_kam || null

  // Billing figures (MRR, ticket size, payment reference) are internal and stay on the account page.
  // Key dates: the phase's own when it is a phase report, the account's (across every phase) otherwise.
  const plan = phase ? phaseAsPlan(phase, phaseMarkersOf(phase)) : client
  const period = periodOf(plan)
  const own = markerMap(phase ? phaseMarkersOf(phase) : client.markers)
  const cofSigned = earliest(data.documents.filter(d => d.doc_type === 'cof').map(d => d.signed_on))
  const firstPaid = phase ? own.paid?.done_on ?? null : earliest(allMarkers.filter(m => m.marker === 'paid').map(m => m.done_on))
  const plannedStart = phase ? phase.tentative_start : client.tentative_start ?? earliest(phases.map(p => p.tentative_start))
  const actualStart = phase ? phase.actual_start : client.kickoff_date ?? earliest(phases.map(p => p.actual_start))
  const goLive = phase ? phase.go_live_date : data.goLive ?? earliest(phases.map(p => p.go_live_date))
  const onboarded = phase || !phases.length ? own.onboarded?.done_on ?? null
    : phases.every(p => markerMap(phaseMarkersOf(p)).onboarded) ? latest(phases.map(p => markerMap(phaseMarkersOf(p)).onboarded?.done_on)) : null
  // A whole phased account: dates run from its first phase to its last.
  const wholePhased = !phase && phases.length > 0
  const plannedEnd = wholePhased
    ? latest(phases.map(p => plannedOn(phaseAsPlan(p, phaseMarkersOf(p)), 'onboarded')))
    : plannedOn(plan, 'onboarded') ?? endOf(actualStart, Math.max(0, period - 1))
  const status = phase ? STAGE_LABEL[phaseStage(phase, phaseMarkersOf(phase))] : STAGE_LABEL[accountStage(client)]

  const stores = phase ? phase.additional_stores : client.stores_subscribed
  const modules = phase ? phase.modules : client.modules ?? []
  const pao = phase ? documents.find(d => d.doc_type === 'pao') : null
  const implementation = phase?.owner?.full_name ?? owner?.full_name ?? owner?.email ?? null
  const reportHref = (next: { phase?: string | null; copy?: boolean }) => {
    const q = new URLSearchParams()
    if (next.phase) q.set('phase', next.phase)
    if (next.copy) q.set('copy', 'client')
    const s = q.toString()
    return `/clients/${id}/go-live-confirmation${s ? `?${s}` : ''}`
  }

  const keyDates: { label: string; planned?: string | null; actual: string | null; note?: string }[] = [
    { label: 'COF signed', actual: cofSigned },
    { label: phase ? 'Phase paid' : 'First payment received', actual: firstPaid },
    { label: 'Onboarding start', planned: plannedStart, actual: actualStart, note: wholePhased ? phases[0].name : `${period}-day onboarding period` },
    { label: wholePhased ? 'First go-live' : 'Go-live', actual: goLive, note: wholePhased ? phases.find(p => p.go_live_date === goLive)?.name : undefined },
    { label: 'Onboarding completed', planned: plannedEnd, actual: onboarded, note: wholePhased ? 'Every phase' : undefined },
    ...(!phase ? [{ label: 'Handed over to Customer Success', actual: handedOver?.done_on ?? client.handover_date, note: csm ? `CSM: ${csm}` : undefined }] : []),
  ]

  const journey = (phase ? PHASE_MARKERS : MARKERS).map(m => ({ ...m, planned: plannedOn(plan, m.key), done: own[m.key] }))
  const narrative = {
    summary: saved?.summary ?? '', configured: saved?.configured ?? '', outstanding: saved?.outstanding ?? '',
    clientFeedback: saved?.client_feedback ?? '', notes: saved?.notes ?? '',
  }
  const counted = scopeRows.filter(r => r.status !== 'dropped')
  const agreedTotal = counted.reduce((n, r) => n + (r.agreed ?? 0), 0)
  const deliveredTotal = counted.reduce((n, r) => n + (r.delivered ?? 0), 0)
  const generatedOn = format(new Date(), 'd MMMM yyyy')
  let section = 0
  const next = () => ++section

  const details: [string, React.ReactNode][] = [
    ...(!clientCopy ? [['Status', status] as [string, React.ReactNode]] : []),
    ['Sector', client.industry],
    ['Country', client.country],
    ['Account URL', client.account_url],
    [phase ? 'Stores in this phase' : 'Stores subscribed', stores ?? null],
    ...(!phase ? [['Stores live', data.liveStores ? `${data.liveStores.functional} on ${formatDate(data.liveStores.snapshot_date)}` : null] as [string, React.ReactNode]] : []),
    ['Modules', modules.length ? modules.join(', ') : null],
    ...(phase ? [['Phase adds', phase.scope_label ?? phase.adds.replace('_', ' + ')] as [string, React.ReactNode], ['PAO', pao ? `${pao.reference} · ${formatDate(pao.signed_on)}` : null] as [string, React.ReactNode]] : []),
  ]

  const toolbar = (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/clients/${id}`} className="inline-flex items-center gap-2"><ArrowLeft className="w-4 h-4" aria-hidden="true" />Back to account</Link>
        {phases.length > 0 && (
          <nav aria-label="Report for" className="flex flex-wrap gap-1">
            {[{ id: null as string | null, name: 'Whole account' }, ...phases].map(p => (
              <Link key={p.id ?? 'account'} href={reportHref({ phase: p.id, copy: clientCopy })} aria-current={p.id === phaseId ? 'page' : undefined} className="tq-pill">{p.name}</Link>
            ))}
          </nav>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label="Copy" className="flex gap-1">
          <Link href={reportHref({ phase: phaseId })} aria-current={!clientCopy ? 'page' : undefined} className="tq-pill">Internal</Link>
          <Link href={reportHref({ phase: phaseId, copy: true })} aria-current={clientCopy ? 'page' : undefined} className="tq-pill">Client copy</Link>
        </nav>
        <ReportDownloadButton clientName={phase ? `${client.name} ${phase.name}` : client.name} report="go-live-confirmation" />
      </div>
    </>
  )

  return (
    <BrandDocument
      toolbar={toolbar}
      label={`Go-Live Confirmation Report${phase ? ` · ${phase.name}` : ''}${clientCopy ? '' : ' · Internal'}`}
      eyebrow="Go-Live Confirmation Report"
      title={client.name}
      subtitle={phase ? `${phase.name}${phase.scope_label ? ` · ${phase.scope_label}` : ''}` : 'Onboarding and go-live summary'}
      notice={data.hasOldReport && !clientCopy ? <Link href={`/clients/${id}/go-live-report`} className="text-xs font-medium text-[#0056A5] hover:underline">Open the earlier COF Go-Live Report</Link> : undefined}
      meta={[
        ['Go-live', goLive ? formatDate(goLive) : 'To be confirmed'],
        ['COF number', client.cof_number],
        ['Implementation lead', implementation],
        ['Customer Success Manager', csm],
        ['Sales', client.sales_spoc],
        ['Prepared', generatedOn],
      ]}
      footerNote={clientCopy
        ? `Confidential · prepared for ${client.name}`
        : saved ? `Internal · last edited by ${saved.updated_by_name ?? 'a team member'} on ${formatDate(saved.updated_at)}` : 'Internal · built from the account record'}
    >
      <DocSection number={next()} eyebrow="At a glance" title="Onboarding at a Glance">
        <div className="tq-kpis">
          <KpiCard label="Go-live" value={goLive ? formatDate(goLive) : 'To be confirmed'} note={wholePhased ? `${phases.filter(p => p.go_live_date).length} of ${phases.length} phases confirmed` : undefined} />
          <KpiCard label="Onboarding completed" value={onboarded ? formatDate(onboarded) : 'In progress'} note={plannedEnd ? `Planned ${formatDate(plannedEnd)}` : undefined} />
          <KpiCard label={phase ? 'Stores in this phase' : 'Stores'} value={phase ? stores ?? '—' : data.liveStores ? `${data.liveStores.functional} live` : stores ?? '—'} note={!phase && stores ? `${stores} subscribed` : undefined} />
          <KpiCard label="Scope delivered" value={agreedTotal ? `${Math.round((deliveredTotal / agreedTotal) * 100)}%` : '—'} note={agreedTotal ? `${deliveredTotal.toLocaleString('en-IN')} of ${agreedTotal.toLocaleString('en-IN')} agreed` : 'No numbers agreed yet'} />
        </div>
      </DocSection>

      <DocSection number={next()} eyebrow="Account" title="Account Details">
        <dl className="tq-meta" style={{ marginTop: 0 }}>
          {details.map(([k, v]) => <div key={k} data-pdf-block style={k === 'Modules' ? { gridColumn: '1 / -1' } : undefined}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
        </dl>
      </DocSection>

      <DocSection number={next()} eyebrow="Timeline" title="Key Dates">
        <DocTable head={<><th>Milestone</th><th>Planned</th><th>Actual</th><th>Against plan</th></>}>
          {keyDates.map(d => (
            <tr key={d.label}>
              <td className="tq-strong">{d.label}{d.note && <span className="tq-sub">{d.note}</span>}</td>
              <td className="tq-muted">{d.planned ? formatDate(d.planned) : '—'}</td>
              <td className="tq-strong">{d.actual ? formatDate(d.actual) : <NotYet />}</td>
              <td><Variance planned={d.planned ?? null} done={d.actual} /></td>
            </tr>
          ))}
        </DocTable>
      </DocSection>

      {wholePhased && (
        <DocSection number={next()} eyebrow="Phases" title="Phase by Phase">
          <DocTable minWidth={600} head={<><th>Phase</th><th>Paid</th><th>Started</th><th>Go-live</th><th>Onboarded</th><th className="tq-num">Stores</th><th>Modules</th></>}>
            {phases.map(p => {
              const pm = markerMap(phaseMarkersOf(p))
              return (
                <tr key={p.id}>
                  <td className="tq-strong"><Link href={reportHref({ phase: p.id, copy: clientCopy })} className="hover:underline">{p.name}</Link>{!clientCopy && <span className="tq-sub">{STAGE_LABEL[phaseStage(p, phaseMarkersOf(p))]}</span>}</td>
                  <td>{pm.paid ? formatDate(pm.paid.done_on) : <NotYet />}</td>
                  <td>{p.actual_start ? formatDate(p.actual_start) : p.tentative_start ? <>{formatDate(p.tentative_start)}<span className="tq-sub">planned</span></> : <NotYet />}</td>
                  <td>{p.go_live_date ? formatDate(p.go_live_date) : <NotYet />}</td>
                  <td>{pm.onboarded ? <StatusBadge tone="success">{formatDate(pm.onboarded.done_on)}</StatusBadge> : <NotYet />}</td>
                  <td className="tq-num">{p.additional_stores ?? '—'}</td>
                  <td className="tq-muted">{p.modules.join(', ') || '—'}</td>
                </tr>
              )
            })}
          </DocTable>
        </DocSection>
      )}

      <DocSection number={next()} eyebrow="Journey" title="Onboarding Journey">
        {wholePhased ? (
          <DocTable minWidth={480} head={<><th>Step</th>{phases.map(p => <th key={p.id}>{p.name}</th>)}</>}>
            {PHASE_MARKERS.map(m => (
              <tr key={m.key}>
                <td className="tq-strong">{m.label}</td>
                {phases.map(p => {
                  const done = markerMap(phaseMarkersOf(p))[m.key]
                  return <td key={p.id}>{done ? formatDate(done.done_on) : <NotYet />}</td>
                })}
              </tr>
            ))}
            <tr>
              <td className="tq-strong">Handed over to Customer Success</td>
              <td colSpan={phases.length}>{handedOver ? `${formatDate(handedOver.done_on)}${csm ? ` · ${csm}` : ''}` : <NotYet />}</td>
            </tr>
          </DocTable>
        ) : (
          <DocTable minWidth={480} head={<><th>Step</th><th>Planned</th><th>Done</th><th>Against plan</th>{!clientCopy && <th>Ticked by</th>}</>}>
            {journey.map(m => (
              <tr key={m.key}>
                <td className="tq-strong">{m.label}{m.key === 'handed_over' && csm && <span className="tq-sub">CSM: {csm}</span>}</td>
                <td className="tq-muted">{formatDate(m.planned)}</td>
                <td>{m.done ? formatDate(m.done.done_on) : <NotYet />}</td>
                <td><Variance planned={m.planned} done={m.done?.done_on ?? null} /></td>
                {!clientCopy && <td className="tq-muted">{m.done?.done_by_name ?? ''}</td>}
              </tr>
            ))}
          </DocTable>
        )}
      </DocSection>

      <ReportScope number={next()} clientId={id} rows={scopeRows} phases={phases} canEdit={canEdit} showPhase={wholePhased} />

      {inputs.length > 0 && (
        <DocSection number={next()} eyebrow="Client inputs" title="Inputs from the Client">
          <p className="tq-caption" style={{ marginTop: -8, marginBottom: 12 }}>{inputs.filter(i => i.received_on).length} of {inputs.length} received</p>
          <DocTable head={<><th>Input</th><th>Received</th><th>Notes</th></>}>
            {inputs.map(i => (
              <tr key={i.id}>
                <td className="tq-strong">{i.label}</td>
                <td>{i.received_on ? <StatusBadge tone="success">{formatDate(i.received_on)}</StatusBadge> : <StatusBadge tone="warning">Not received</StatusBadge>}</td>
                <td className="tq-muted">{i.notes ?? ''}</td>
              </tr>
            ))}
          </DocTable>
        </DocSection>
      )}

      <ReportNarrative number={next()} clientId={id} phaseId={phaseId} initial={narrative} canEdit={canEdit} clientCopy={clientCopy} />

      {dateChanges.length > 0 && (
        <DocSection number={next()} eyebrow="Changes" title="Date Changes">
          <DocTable minWidth={520} head={<><th>Date</th><th>Change</th><th>Reason</th>{!clientCopy && <th>By</th>}</>}>
            {dateChanges.map(c => (
              <tr key={c.id}>
                <td className="whitespace-nowrap">{formatDate(c.changed_at)}</td>
                <td className="tq-strong">{FIELD_LABEL[c.field]}{!phase && c.phase_id ? ` · ${phases.find(p => p.id === c.phase_id)?.name ?? 'phase'}` : ''}<span className="tq-sub">{c.field === 'onboarding_period' ? `${c.old_value ?? '—'} → ${c.new_value ?? '—'} days` : `${formatDate(c.old_value)} → ${formatDate(c.new_value)}`}</span></td>
                <td>{c.reason}</td>
                {!clientCopy && <td className="tq-muted">{c.changed_by_name ?? ''}</td>}
              </tr>
            ))}
          </DocTable>
        </DocSection>
      )}

      {deviationLog.length > 0 && (
        <DocSection number={next()} eyebrow="Deviations" title="Deviations and Blockers">
          <ul className="tq-list">
            {deviationLog.map(d => (
              <li key={d.id} data-pdf-block className="tq-callout">
                <p className="tq-text">{d.note}</p>
                <p className="tq-caption mt-1">{formatDate(d.created_at)}{d.cause ? ` · ${d.cause === 'client_caused' ? 'Client side' : d.cause === 'internal' ? 'Taqtics side' : 'Other'}` : ''}{!clientCopy && !d.client_visible ? ' · internal' : ''}{!clientCopy && d.author ? ` · ${d.author.full_name ?? d.author.email}` : ''}</p>
              </li>
            ))}
          </ul>
        </DocSection>
      )}

      {(documents.length > 0 || clientSpocs.length > 0) && (
        <DocSection number={next()} eyebrow="Records" title="Documents and Contacts">
          <div className="grid sm:grid-cols-2 gap-6">
            {documents.length > 0 && (
              <div data-pdf-block>
                <h3 className="tq-h3 mb-2">Documents</h3>
                <ul className="space-y-2">{documents.map(d => (
                  <li key={d.id}><span className="tq-strong">{docLabel(d.doc_type)}</span><span className="tq-sub tq-faint" style={{ display: 'block', fontSize: 12 }}>{d.reference} · {formatDate(d.signed_on)}{!phase && d.phase_id ? ` · ${phases.find(p => p.id === d.phase_id)?.name ?? ''}` : ''}</span></li>
                ))}</ul>
              </div>
            )}
            {clientSpocs.length > 0 && (
              <div data-pdf-block>
                <h3 className="tq-h3 mb-2">Client contacts</h3>
                <ul className="space-y-2">{clientSpocs.map(s => (
                  <li key={s.id}><span className="tq-strong">{s.name}</span><span className="tq-faint" style={{ display: 'block', fontSize: 12 }}>{[s.department, s.email].filter(Boolean).join(' · ')}</span></li>
                ))}</ul>
              </div>
            )}
          </div>
        </DocSection>
      )}
    </BrandDocument>
  )
}
