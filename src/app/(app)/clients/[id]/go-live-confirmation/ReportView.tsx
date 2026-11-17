import Link from 'next/link'
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { ArrowLeft } from 'lucide-react'
import ReportDownloadButton from '../../ReportDownloadButton'
import { ReportNarrative, ReportScope } from './ReportEditors'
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

const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const earliest = (dates: (string | null | undefined)[]) => dates.filter((d): d is string => !!d).sort()[0] ?? null
const latest = (dates: (string | null | undefined)[]) => dates.filter((d): d is string => !!d).sort().at(-1) ?? null
const endOf = (start: string | null, days: number) => (start ? iso(addDays(parseISO(start), days)) : null)
const docLabel = (t: string) => DOCUMENT_TYPES.find(d => d.value === t)?.label ?? t
const FIELD_LABEL: Record<ClientDateChange['field'], string> = { go_live: 'Go-live', start: 'Start', tentative_start: 'Tentative start', onboarding_period: 'Onboarding period' }

function Variance({ planned, done }: { planned: string | null; done: string | null }) {
  if (!planned || !done) return <span className="text-gray-400">—</span>
  const days = differenceInCalendarDays(parseISO(done), parseISO(planned))
  if (days === 0) return <span className="text-gray-600">On plan</span>
  return <span className={days > 0 ? 'text-red-700' : 'text-green-700'}>{days > 0 ? `${days}d late` : `${-days}d early`}</span>
}

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3">
      {items.map(([label, value]) => (
        <div key={label} data-pdf-block><dt className="text-[11px] uppercase tracking-wide text-gray-500">{label}</dt><dd className="text-sm font-medium text-gray-900 break-words">{value || '—'}</dd></div>
      ))}
    </dl>
  )
}

const H2 = ({ children }: { children: React.ReactNode }) => <h2 className="text-base font-semibold text-gray-900 mb-3">{children}</h2>
const th = 'py-1 px-1 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500'
const td = 'py-1.5 px-1 border-t border-gray-100 align-top'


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

/** The Go-Live Confirmation Report for an account, or one phase of it, built from what the account records. */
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
  const title = phase ? `${client.name} · ${phase.name}` : client.name
  const reportHref = (next: { phase?: string | null; copy?: boolean }) => {
    const q = new URLSearchParams()
    if (next.phase) q.set('phase', next.phase)
    if (next.copy) q.set('copy', 'client')
    const s = q.toString()
    return `/clients/${id}/go-live-confirmation${s ? `?${s}` : ''}`
  }

  const facts: [string, React.ReactNode][] = [
    ['Status', status],
    ['Sector', client.industry],
    ['Country', client.country],
    ['COF number', client.cof_number],
    ['Account URL', client.account_url],
    ['Sales', client.sales_spoc],
    ['Implementation', phase?.owner?.full_name ?? owner?.full_name ?? owner?.email ?? null],
    ['Customer Success Manager', csm],
    [phase ? 'Stores in this phase' : 'Stores subscribed', stores ?? null],
    ...(!phase ? [['Stores live', data.liveStores ? `${data.liveStores.functional} (${formatDate(data.liveStores.snapshot_date)})` : null] as [string, React.ReactNode]] : []),
    ['Modules', modules.length ? modules.join(', ') : null],
    ...(phase ? [['Phase adds', phase.scope_label ?? phase.adds.replace('_', ' + ')] as [string, React.ReactNode], ['PAO', pao ? `${pao.reference} · ${formatDate(pao.signed_on)}` : null] as [string, React.ReactNode]] : []),
  ]

  const keyDates: { label: string; planned?: string | null; actual: string | null; note?: string }[] = [
    { label: 'COF signed', actual: cofSigned },
    { label: phase ? 'Phase paid' : 'First payment received', actual: firstPaid },
    { label: 'Onboarding start', planned: plannedStart, actual: actualStart, note: wholePhased ? `${phases[0].name}` : `${period}-day onboarding period` },
    { label: wholePhased ? 'First go-live' : 'Go-live', actual: goLive, note: wholePhased ? phases.find(p => p.go_live_date === goLive)?.name : undefined },
    { label: 'Onboarding completed', planned: plannedEnd, actual: onboarded, note: wholePhased ? 'Every phase' : undefined },
    ...(!phase ? [{ label: 'Handed over to Customer Success', actual: handedOver?.done_on ?? client.handover_date, note: csm ? `CSM: ${csm}` : undefined }] : []),
  ]

  const journey = (phase ? PHASE_MARKERS : MARKERS).map(m => ({ ...m, planned: plannedOn(plan, m.key), done: own[m.key] }))
  const narrative = {
    summary: saved?.summary ?? '', configured: saved?.configured ?? '', outstanding: saved?.outstanding ?? '',
    clientFeedback: saved?.client_feedback ?? '', notes: saved?.notes ?? '',
  }
  const generatedOn = format(new Date(), 'd MMMM yyyy')

  return (
    <div className="report-page min-h-screen bg-white">
      <div className="no-print bg-gray-900 text-white px-4 sm:px-8 py-3 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link href={`/clients/${id}`} className="inline-flex items-center gap-2 text-gray-300 hover:text-white"><ArrowLeft className="w-4 h-4" />Back to account</Link>
          {phases.length > 0 && (
            <nav aria-label="Report for" className="flex flex-wrap gap-1">
              {[{ id: null as string | null, name: 'Whole account' }, ...phases].map(p => (
                <Link key={p.id ?? 'account'} href={reportHref({ phase: p.id, copy: clientCopy })} aria-current={p.id === phaseId ? 'page' : undefined}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium ${p.id === phaseId ? 'bg-white text-gray-900' : 'bg-gray-800 text-gray-200 hover:bg-gray-700'}`}>{p.name}</Link>
              ))}
            </nav>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Copy" className="flex gap-1 text-xs">
            <Link href={reportHref({ phase: phaseId })} aria-current={!clientCopy ? 'page' : undefined} className={`px-2.5 py-1 rounded-full font-medium ${!clientCopy ? 'bg-white text-gray-900' : 'bg-gray-800 text-gray-200'}`}>Internal</Link>
            <Link href={reportHref({ phase: phaseId, copy: true })} aria-current={clientCopy ? 'page' : undefined} className={`px-2.5 py-1 rounded-full font-medium ${clientCopy ? 'bg-white text-gray-900' : 'bg-gray-800 text-gray-200'}`}>Client copy</Link>
          </nav>
          <ReportDownloadButton clientName={title} report="go-live-confirmation" />
        </div>
      </div>

      <div id="report-content" className="max-w-4xl mx-auto px-4 sm:px-8 py-8 space-y-8">
        <header className="border-b-2 border-gray-900 pb-5">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-2">Go-Live Confirmation Report · Taqtics{clientCopy ? '' : ' · Internal'}</p>
          <h1 className="text-3xl font-semibold text-gray-900">{client.name}</h1>
          {phase && <p className="text-lg text-gray-700 mt-1">{phase.name}</p>}
          <p className="text-sm text-gray-500 mt-2">Prepared {generatedOn}{goLive ? ` · Go-live ${formatDate(goLive)}` : ' · Go-live not confirmed yet'}</p>
          {data.hasOldReport && !clientCopy && <p className="no-print text-xs mt-2"><Link href={`/clients/${id}/go-live-report`} className="text-blue-700 hover:underline">Open the earlier COF Go-Live Report</Link></p>}
        </header>

        <section><H2>Account</H2><Facts items={facts} /></section>

        <section data-pdf-block>
          <H2>Key dates</H2>
          <table className="w-full text-sm">
            <thead><tr><th className={th}>Milestone</th><th className={th}>Planned</th><th className={th}>Actual</th><th className={th}>Against plan</th></tr></thead>
            <tbody>{keyDates.map(d => (
              <tr key={d.label}>
                <td className={`${td} text-gray-900`}>{d.label}{d.note && <span className="block text-[11px] text-gray-500">{d.note}</span>}</td>
                <td className={`${td} text-gray-600`}>{d.planned ? formatDate(d.planned) : '—'}</td>
                <td className={`${td} font-medium text-gray-900`}>{d.actual ? formatDate(d.actual) : 'Not yet'}</td>
                <td className={td}><Variance planned={d.planned ?? null} done={d.actual} /></td>
              </tr>
            ))}</tbody>
          </table>
        </section>

        {!phase && phases.length > 0 && (
          <section data-pdf-block>
            <H2>Phases</H2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr><th className={th}>Phase</th><th className={th}>Paid</th><th className={th}>Started</th><th className={th}>Go-live</th><th className={th}>Onboarded</th><th className={`${th} text-right`}>Stores</th><th className={th}>Modules</th></tr></thead>
                <tbody>{phases.map(p => {
                  const pm = markerMap(phaseMarkersOf(p))
                  return (
                    <tr key={p.id}>
                      <td className={`${td} font-medium text-gray-900`}><Link href={reportHref({ phase: p.id, copy: clientCopy })} className="hover:underline">{p.name}</Link><span className="block text-[11px] font-normal text-gray-500">{STAGE_LABEL[phaseStage(p, phaseMarkersOf(p))]}</span></td>
                      <td className={td}>{formatDate(pm.paid?.done_on)}</td>
                      <td className={td}>{formatDate(p.actual_start ?? p.tentative_start)}{!p.actual_start && p.tentative_start && <span className="block text-[11px] text-gray-500">planned</span>}</td>
                      <td className={td}>{formatDate(p.go_live_date)}</td>
                      <td className={td}>{formatDate(pm.onboarded?.done_on)}</td>
                      <td className={`${td} text-right tabular-nums`}>{p.additional_stores ?? '—'}</td>
                      <td className={`${td} text-gray-600`}>{p.modules.join(', ') || '—'}</td>
                    </tr>
                  )
                })}</tbody>
              </table>
            </div>
          </section>
        )}

        <section data-pdf-block>
          <H2>Onboarding journey</H2>
          {!phase && phases.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr><th className={th}>Step</th>{phases.map(p => <th key={p.id} className={th}>{p.name}</th>)}</tr></thead>
                <tbody>
                  {PHASE_MARKERS.map(m => (
                    <tr key={m.key}>
                      <td className={`${td} text-gray-900`}>{m.label}</td>
                      {phases.map(p => {
                        const done = markerMap(phaseMarkersOf(p))[m.key]
                        return <td key={p.id} className={td}>{done ? formatDate(done.done_on) : <span className="text-gray-400">Not yet</span>}</td>
                      })}
                    </tr>
                  ))}
                  <tr><td className={`${td} text-gray-900`}>Handed over to Customer Success</td><td colSpan={phases.length} className={td}>{handedOver ? `${formatDate(handedOver.done_on)}${csm ? ` · ${csm}` : ''}` : <span className="text-gray-400">Not yet</span>}</td></tr>
                </tbody>
              </table>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Step</th><th className={th}>Planned</th><th className={th}>Done</th><th className={th}>Against plan</th>{!clientCopy && <th className={th}>Ticked by</th>}</tr></thead>
              <tbody>{journey.map(m => (
                <tr key={m.key}>
                  <td className={`${td} text-gray-900`}>{m.label}{m.key === 'handed_over' && csm && <span className="block text-[11px] text-gray-500">CSM: {csm}</span>}</td>
                  <td className={`${td} text-gray-600`}>{formatDate(m.planned)}</td>
                  <td className={`${td} font-medium`}>{m.done ? formatDate(m.done.done_on) : <span className="font-normal text-gray-400">Not yet</span>}</td>
                  <td className={td}><Variance planned={m.planned} done={m.done?.done_on ?? null} /></td>
                  {!clientCopy && <td className={`${td} text-gray-600`}>{m.done?.done_by_name ?? ''}</td>}
                </tr>
              ))}</tbody>
            </table>
          )}
        </section>

        <ReportScope clientId={id} rows={scopeRows} phases={phases} canEdit={canEdit} showPhase={!phase && phases.length > 0} />

        {inputs.length > 0 && (
          <section data-pdf-block>
            <H2>Inputs from the client · {inputs.filter(i => i.received_on).length} of {inputs.length} received</H2>
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Input</th><th className={th}>Received</th><th className={th}>Notes</th></tr></thead>
              <tbody>{inputs.map(i => (
                <tr key={i.id}><td className={`${td} text-gray-900`}>{i.label}</td><td className={td}>{i.received_on ? formatDate(i.received_on) : <span className="text-amber-700">Not received</span>}</td><td className={`${td} text-gray-600`}>{i.notes ?? ''}</td></tr>
              ))}</tbody>
            </table>
          </section>
        )}

        <ReportNarrative clientId={id} phaseId={phaseId} initial={narrative} canEdit={canEdit} clientCopy={clientCopy} />

        {dateChanges.length > 0 && (
          <section data-pdf-block>
            <H2>Date changes</H2>
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Date</th><th className={th}>Change</th><th className={th}>Reason</th>{!clientCopy && <th className={th}>By</th>}</tr></thead>
              <tbody>{dateChanges.map(c => (
                <tr key={c.id}>
                  <td className={`${td} whitespace-nowrap`}>{formatDate(c.changed_at)}</td>
                  <td className={td}>{FIELD_LABEL[c.field]}{!phase && c.phase_id ? ` (${phases.find(p => p.id === c.phase_id)?.name ?? 'phase'})` : ''}: {c.field === 'onboarding_period' ? `${c.old_value ?? '—'} → ${c.new_value ?? '—'} days` : `${formatDate(c.old_value)} → ${formatDate(c.new_value)}`}</td>
                  <td className={`${td} text-gray-700`}>{c.reason}</td>
                  {!clientCopy && <td className={`${td} text-gray-600`}>{c.changed_by_name ?? ''}</td>}
                </tr>
              ))}</tbody>
            </table>
          </section>
        )}

        {deviationLog.length > 0 && (
          <section data-pdf-block>
            <H2>Deviations and blockers</H2>
            <ul className="space-y-2">{deviationLog.map(d => (
              <li key={d.id} data-pdf-block className="text-sm">
                <p className="text-gray-900 whitespace-pre-wrap">{d.note}</p>
                <p className="text-[11px] text-gray-500">{formatDate(d.created_at)}{d.cause ? ` · ${d.cause === 'client_caused' ? 'Client side' : d.cause === 'internal' ? 'Taqtics side' : 'Other'}` : ''}{!clientCopy && !d.client_visible ? ' · internal' : ''}{!clientCopy && d.author ? ` · ${d.author.full_name ?? d.author.email}` : ''}</p>
              </li>
            ))}</ul>
          </section>
        )}

        {(documents.length > 0 || clientSpocs.length > 0) && (
          <section data-pdf-block className="grid sm:grid-cols-2 gap-6">
            {documents.length > 0 && (
              <div>
                <H2>Documents</H2>
                <ul className="space-y-1 text-sm">{documents.map(d => (
                  <li key={d.id}><span className="font-medium text-gray-900">{docLabel(d.doc_type)}</span> · {d.reference} · {formatDate(d.signed_on)}{!phase && d.phase_id ? ` · ${phases.find(p => p.id === d.phase_id)?.name ?? ''}` : ''}</li>
                ))}</ul>
              </div>
            )}
            {clientSpocs.length > 0 && (
              <div>
                <H2>Client contacts</H2>
                <ul className="space-y-1 text-sm">{clientSpocs.map(s => (
                  <li key={s.id}><span className="font-medium text-gray-900">{s.name}</span>{s.department ? ` · ${s.department}` : ''}{s.email ? ` · ${s.email}` : ''}</li>
                ))}</ul>
              </div>
            )}
          </section>
        )}

        <footer className="border-t border-gray-200 pt-3 text-[11px] text-gray-500 flex flex-wrap justify-between gap-2">
          <span>Taqtics · Go-Live Confirmation Report{phase ? ` · ${phase.name}` : ''}</span>
          <span>{saved ? `Last edited by ${saved.updated_by_name ?? 'a team member'} on ${formatDate(saved.updated_at)}` : 'Built from the account record'}</span>
        </footer>
      </div>
    </div>
  )
}
