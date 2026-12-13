'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, FileText, Flag, SquarePen } from 'lucide-react'
import AccountFlag from '@/components/AccountFlag'
import FirstLoginGuideButton from '@/components/FirstLoginGuideButton'
import RefreshButton from '@/components/RefreshButton'
import { countryClock } from '@/lib/timezones'
import { ClientUpdateIcon } from '@/components/icons'
import { setAccountFlagAction } from '@/app/(app)/flag-actions'
import { TicketSizeBadge } from './ClientMetaEditor'
import { STAGE_COLOR, STAGE_LABEL, accountStatus, paidMarker, phaseAsPlan, daysLeft, formatShort, markerMap, onboardingDay, periodOf, startOf } from '@/lib/implementations'
import { formatUsd } from '@/lib/trials'
import { formatDate, subdomainOf } from '@/lib/utils'
import MarkerBoxes, { MarkerHeadings, PhaseMarkerStack, accountTarget } from '../MarkerBoxes'
import PhaseForm from './PhaseForm'
import { addPhaseAction } from '../account-actions'
import AccountDetailsForm from './AccountDetailsForm'
import ComposeEmail from '@/components/email/ComposeEmail'
import type { Client, ClientDocument, ClientMarker, ClientPhase, ConfigOption, Profile } from '@/lib/types'
import { documentHref } from '@/lib/client-documents'

/** One column of the summary strip; each holds one or two facts so the strip stays two lines tall. */
function Cell({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`bg-white px-4 py-2.5 min-w-0 space-y-2 ${className}`}>{children}</div>
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-0.5">{label}</p>
      <div className="text-sm text-gray-900 truncate">{children}</div>
    </div>
  )
}

function DocLink({ doc, label, fallback }: { doc?: ClientDocument; label: string; fallback?: string }) {
  if (doc) return <a href={documentHref(doc)} target="_blank" rel="noopener noreferrer" title={`${doc.reference} · signed ${formatDate(doc.signed_on)}`} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50"><FileText className="w-3.5 h-3.5" aria-hidden="true" />{label}</a>
  // A COF uploaded at creation is on file as its signed scope.
  if (fallback) return <a href={fallback} title={`${label}: see the signed COF scope`} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50"><FileText className="w-3.5 h-3.5" aria-hidden="true" />{label}</a>
  return <a href="#documents" title={`No ${label} yet: add it under Signed documents`} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-dashed border-red-300 text-red-600 hover:bg-red-50"><FileText className="w-3.5 h-3.5" aria-hidden="true" />{label}</a>
}

/** The account at a glance: status, figures, markers, the blocker, and its edit panel. */
export default function AccountHeader({ client, phases, phaseMarkers, goLive, liveStores, documents, hasSignedScope, configOptions, members, isAdmin, isVisitor, canEdit, currentUserId }: {
  client: Client
  phases: ClientPhase[]
  phaseMarkers: Record<string, ClientMarker[]>
  goLive: string | null
  liveStores: number | null
  documents: ClientDocument[]
  hasSignedScope: boolean
  configOptions: ConfigOption[]
  members: Profile[]
  isAdmin: boolean
  isVisitor: boolean
  canEdit: boolean
  currentUserId: string | null
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [editTab, setEditTab] = useState<string>('account')
  const [adding, startAdding] = useTransition()
  const [resolving, startResolve] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // A phased account is measured on its current phase: its dates, its payment, its progress.
  const status = accountStatus({ ...client, phases, phaseMarkers })
  const { stage, plan } = status
  const day = onboardingDay(plan)
  const left = daysLeft(plan)
  const period = periodOf(plan)
  const paid = paidMarker({ ...client, phases, phaseMarkers })
  const running = ['in_progress', 'ending_soon', 'overdue'].includes(stage)
  const start = startOf(plan)
  const laterDue = status.duePhases.filter(p => p.id !== status.phase?.id)
  const owner = client.owner as Profile | null
  const flaggedBy = client.flagger?.full_name || client.flagger?.email
  const cof = documents.find(d => d.doc_type === 'cof')
  const scope = documents.find(d => d.doc_type === 'scope')

  function resolve() {
    setError(null)
    startResolve(async () => {
      const result = await setAccountFlagAction('client', client.id, false, null)
      if (result.error) setError(result.error)
      else router.refresh()
    })
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-start gap-3 px-4 py-3">
        <AccountFlag kind="client" id={client.id} name={client.name} state={client} canEdit={!isVisitor} size="md" />
        <div className="min-w-0 mr-auto">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-semibold text-gray-900">{client.name}</h1>
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${STAGE_COLOR[stage]}`}>{status.phase ? `${status.phase.name} · ` : ''}{STAGE_LABEL[stage]}</span>
            {laterDue.map(p => <span key={p.id} className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">{p.name} payment due</span>)}
          </div>
          <p className="text-xs text-gray-500 mt-0.5">{[client.business_name && client.business_name.toLowerCase() !== client.name.toLowerCase() && client.business_name, client.industry, client.country, client.cof_number && `COF ${client.cof_number}`, client.payment_reference && `Payment ref ${client.payment_reference}`].filter(Boolean).join(' · ')}{countryClock(client.country) && <span className="ml-2 text-indigo-600" suppressHydrationWarning>{countryClock(client.country)?.replace(' local time', '')}</span>}</p>
          {client.modules && client.modules.length > 0 && <div className="flex flex-wrap gap-1 mt-1.5">{client.modules.map(m => <span key={m} className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{m}</span>)}</div>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <DocLink doc={cof} label="COF" fallback={hasSignedScope ? '#cof-scope' : undefined} />
          <DocLink doc={scope} label="Scope" fallback={hasSignedScope ? '#cof-scope' : undefined} />
          {client.account_url && <a href={client.account_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50">{subdomainOf(client.account_url) ?? 'Account'}<ExternalLink className="w-3 h-3" aria-hidden="true" /></a>}
          <RefreshButton />
          <FirstLoginGuideButton accountUrl={client.account_url} className="px-2.5 py-1.5 text-xs" />
          {/* The owner or an admin, the same people the server lets send. */}
          {canEdit && <ComposeEmail kind="client" accountId={client.id} />}
          <Link href={`/clients/${client.id}/client-update`} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"><ClientUpdateIcon className="w-3.5 h-3.5" />Client update</Link>
          {canEdit && <button type="button" onClick={() => setEditing(!editing)} aria-expanded={editing} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border ${editing ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}><SquarePen className="w-3.5 h-3.5" aria-hidden="true" />Edit details</button>}
        </div>
      </div>

      {editing && (
        <div className="border-t border-gray-100 bg-gray-50/60">
          {(client.rollout === 'phased' || phases.length > 0) && (
            <div className="flex flex-wrap items-center gap-1 px-5 pt-3" role="tablist" aria-label="What to edit">
              {[{ id: 'account', name: 'Account' }, ...phases].map(p => (
                <button key={p.id} type="button" role="tab" aria-selected={editTab === p.id} onClick={() => setEditTab(p.id)}
                  className={`px-3 py-1 text-xs rounded-md border ${editTab === p.id ? 'bg-white border-gray-300 font-semibold text-gray-900' : 'border-transparent text-gray-600 hover:bg-white'}`}>
                  {p.name}{p.id !== 'account' && !documents.some(d => d.doc_type === 'pao' && d.phase_id === p.id) && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-red-500 align-middle" title="Phase Activation Order not linked" />}
                </button>
              ))}
              <button type="button" disabled={adding} onClick={() => startAdding(async () => { const r = await addPhaseAction(client.id); if (r.error) setError(r.error); else { if (r.id) setEditTab(r.id); router.refresh() } })} className="px-2 py-1 text-xs font-medium text-blue-700 hover:underline disabled:opacity-50">+ Add phase</button>
            </div>
          )}
          {editTab === 'account' || !phases.some(p => p.id === editTab)
            ? <AccountDetailsForm client={client} configOptions={configOptions} members={members} isAdmin={isAdmin} currentUserId={currentUserId} onDone={() => setEditing(false)} />
            : <div className="px-5 py-3"><PhaseForm key={editTab} phase={phases.find(p => p.id === editTab) as ClientPhase} clientId={client.id} account={client} otherPhases={phases.filter(p => p.id !== editTab)} members={members} pao={documents.find(d => d.doc_type === 'pao' && d.phase_id === editTab)} onDone={() => setEditing(false)} onAddPao={() => { setEditing(false); window.location.hash = 'documents' }} /></div>}
          {error && <p role="alert" className="text-xs text-red-600 px-5 pb-2">{error}</p>}
        </div>
      )}

      {/* One strip of six columns, each holding a related pair (wide screens); laptops wrap it into two rows,
          phones into two columns. The gap-px over gray draws the dividers. */}
      <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto_minmax(0,1.2fr)] gap-px bg-gray-100 border-t border-gray-100">
        <Cell>
          <Fact label="Stores">{client.stores_subscribed ?? <span className="text-gray-400">—</span>}{liveStores != null && <span className="text-xs text-gray-500"> · {liveStores} live</span>}</Fact>
          <Fact label="Ticket · MRR">{client.ticket_size ? <TicketSizeBadge size={client.ticket_size} /> : <span className="text-gray-400">—</span>}{formatUsd(client.mrr_usd) && <span className="text-xs text-gray-500"> {formatUsd(client.mrr_usd)}</span>}</Fact>
        </Cell>
        <Cell>
          <Fact label="Paid on">{paid ? formatShort(paid.done_on) : <span className="font-semibold text-amber-700">Not yet</span>}</Fact>
          <Fact label="Start">{start ? formatShort(start) : <span className="text-gray-400">Not set</span>}{!client.kickoff_date && client.tentative_start && <span className="text-xs text-gray-500"> · tentative</span>}</Fact>
        </Cell>
        <Cell>
          <Fact label="Period">{period} days</Fact>
          <Fact label="Go-live">{goLive ? <span className="font-semibold">{formatShort(goLive)}</span> : <span className="text-gray-400">Not confirmed</span>}</Fact>
        </Cell>
        <Cell>
          <Fact label="Progress">{running && day !== null
            ? <span className="flex items-center gap-2 pt-1"><span className="h-1.5 flex-1 min-w-[48px] rounded-full bg-gray-100 overflow-hidden"><span className={`block h-full rounded-full ${stage === 'overdue' ? 'bg-red-600' : stage === 'ending_soon' ? 'bg-amber-500' : 'bg-blue-600'}`} style={{ width: `${Math.min(100, Math.max(6, Math.round(day / period * 100)))}%` }} /></span><span className="text-xs text-gray-600">Day {day}/{period}</span></span>
            : <span className="text-gray-500">{STAGE_LABEL[stage]}</span>}</Fact>
          {running && left !== null && <p className={`text-sm font-semibold ${left < 0 ? 'text-red-600' : stage === 'ending_soon' ? 'text-amber-700' : 'text-gray-700'}`}>{left < 0 ? `${-left} days over` : `${left} days left`}</p>}
        </Cell>
        <div className="bg-white px-4 py-2.5 min-w-0 col-span-2 xl:col-span-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-0.5">Markers</p>
          <MarkerHeadings />
          {phases.length
            ? <PhaseMarkerStack handedOver={client.is_handed_over || !!markerMap(client.markers).handed_over} rows={phases.map(p => { const plan = phaseAsPlan(p, phaseMarkers[p.id] ?? []); return { name: p.name, plan, markers: plan.markers } })} />
            : <MarkerBoxes target={accountTarget(client)} canEdit={canEdit} />}
        </div>
        <Cell className="col-span-2 xl:col-span-1">
          <Fact label="Sales"><span title={client.sales_spoc ?? undefined}>{client.sales_spoc ?? '—'}</span></Fact>
          <Fact label="Impl"><span title={owner?.full_name ?? owner?.email ?? undefined}>{owner?.full_name ?? owner?.email ?? 'Unassigned'}</span></Fact>
        </Cell>
      </div>

      {client.flagged && (
        <div className="flex flex-wrap items-start gap-3 border-t border-red-100 bg-red-50 px-4 py-2.5">
          <Flag className="w-4 h-4 text-red-600 mt-0.5 shrink-0" fill="currentColor" aria-hidden="true" />
          <div className="min-w-0 mr-auto">
            <p className="text-sm text-red-800"><span className="font-semibold">Blocked:</span> {client.flag_note || 'No comment.'}</p>
            {(flaggedBy || client.flagged_at) && <p className="text-[11px] text-red-700/80">Raised{flaggedBy ? ` by ${flaggedBy}` : ''}{client.flagged_at ? ` · ${formatDate(client.flagged_at)}` : ''}</p>}
            {error && <p role="alert" className="text-xs text-red-700 mt-1">{error}</p>}
          </div>
          {!isVisitor && <button type="button" onClick={resolve} disabled={resolving} className="px-3 py-1 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50">{resolving ? 'Resolving…' : 'Resolve'}</button>}
        </div>
      )}
    </div>
  )
}
