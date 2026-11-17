'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil } from 'lucide-react'
import Select from '@/components/ui/Select'
import { DocSection, DocTable, KpiCard, StatusBadge, type BadgeTone } from '@/components/brand/DocParts'
import { SCOPE_ROW_STATUSES, SCOPE_ROW_TYPES } from '@/lib/implementations'
import { saveGoLiveConfirmationAction, updateScopeRowAction, type GoLiveConfirmationFields, type ScopeRowFields } from '../../account-actions'
import type { ClientPhase, ClientScopeRow } from '@/lib/types'

export const NARRATIVE: { key: keyof GoLiveConfirmationFields; label: string; hint: string; internal?: boolean }[] = [
  { key: 'summary', label: 'Summary', hint: 'How the onboarding went, in a few lines.' },
  { key: 'configured', label: 'What we configured', hint: 'Checklists, audits, forms, workflows, users and anything else set up.' },
  { key: 'outstanding', label: 'Outstanding and next steps', hint: 'What is still open, who owns it and by when.' },
  { key: 'clientFeedback', label: 'Client feedback', hint: 'What the client said at go-live or sign-off.' },
  { key: 'notes', label: 'Internal notes', hint: 'Anything the team should know. Left out of the client copy.', internal: true },
]

/** The written part of the report: shown as text, edited in place by the SPOC or an admin. */
export function ReportNarrative({ number, clientId, phaseId, initial, canEdit, clientCopy }: {
  number: number; clientId: string; phaseId: string | null; initial: Record<keyof GoLiveConfirmationFields, string>; canEdit: boolean; clientCopy: boolean
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [values, setValues] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  useEffect(() => { if (!editing) setValues(initial) }, [initial, editing])
  // The client copy leaves out internal notes and anything not written yet.
  const sections = NARRATIVE.filter(s => !(clientCopy && (s.internal || !values[s.key].trim())))

  function save() {
    setError(null)
    start(async () => {
      const r = await saveGoLiveConfirmationAction(clientId, phaseId, values)
      if (r.error) { setError(r.error); return }
      setEditing(false); router.refresh()
    })
  }

  return (
    <DocSection number={number} eyebrow="Summary" title="Onboarding Summary"
      action={canEdit && !editing ? <button type="button" onClick={() => setEditing(true)} className="tq-btn-secondary"><Pencil className="w-3 h-3" aria-hidden="true" />Edit</button> : undefined}>
      {editing ? (
        <div className="no-print space-y-4">
          {NARRATIVE.map(s => (
            <label key={s.key} className="block">
              <span className="tq-h3 block">{s.label}</span>
              <span className="tq-caption block">{s.hint}</span>
              <textarea value={values[s.key]} onChange={e => setValues(v => ({ ...v, [s.key]: e.target.value }))} rows={s.key === 'summary' || s.key === 'configured' ? 5 : 3} maxLength={5000} className="tq-input mt-1 resize-y" />
            </label>
          ))}
          {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setValues(initial); setEditing(false) }} className="tq-btn-secondary">Cancel</button>
            <button type="button" onClick={save} disabled={pending} className="tq-btn-primary disabled:opacity-50">{pending ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      ) : sections.length === 0 ? <p className="tq-faint">Nothing written yet.</p> : (
        <div className="space-y-5">
          {sections.map(s => (
            <div key={s.key} data-pdf-block className={s.internal ? 'tq-callout' : undefined}>
              <h3 className="tq-h3">{s.label}</h3>
              {values[s.key]
                ? <p className="tq-text mt-1">{values[s.key]}</p>
                : <p className="tq-faint mt-1">Not written yet.{canEdit && <span className="no-print"> Use Edit to add it.</span>}</p>}
            </div>
          ))}
        </div>
      )}
    </DocSection>
  )
}

const num = (v: number | null) => (v === null ? '' : String(v))
const typeLabel = (t: string) => SCOPE_ROW_TYPES.find(x => x.value === t)?.label ?? t
const STATUS_TONE: Record<ClientScopeRow['status'], BadgeTone> = { delivered: 'success', in_progress: 'info', planned: 'neutral', dropped: 'neutral' }
const statusLabel = (s: string) => SCOPE_ROW_STATUSES.find(x => x.value === s)?.label ?? s

function EditRow({ row, clientId, phaseName }: { row: ClientScopeRow; clientId: string; phaseName?: string | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [f, setF] = useState({ agreed: num(row.agreed), delivered: num(row.delivered), notes: row.notes ?? '' })
  useEffect(() => { setF({ agreed: num(row.agreed), delivered: num(row.delivered), notes: row.notes ?? '' }) }, [row.agreed, row.delivered, row.notes])
  function save(fields: ScopeRowFields) {
    setError(null)
    start(async () => { const r = await updateScopeRowAction(row.id, clientId, fields); if (r.error) setError(r.error); else router.refresh() })
  }
  const blur = (key: 'agreed' | 'delivered' | 'notes') => () => {
    const before = key === 'notes' ? row.notes ?? '' : num(row[key])
    if (f[key] !== before) save({ [key]: f[key] })
  }
  return (
    <tr>
      <td className="tq-strong">{row.label || 'Untitled'}{row.is_extra && <span className="tq-sub">Extra request</span>}{phaseName && <span className="tq-sub">{phaseName}</span>}{error && <span role="alert" className="tq-sub" style={{ color: '#B42318' }}>{error}</span>}</td>
      <td style={{ width: 88 }}><input type="number" min={0} aria-label={`Agreed for ${row.label}`} value={f.agreed} disabled={pending} onChange={e => setF(p => ({ ...p, agreed: e.target.value }))} onBlur={blur('agreed')} className="tq-input text-right" /></td>
      <td style={{ width: 88 }}><input type="number" min={0} aria-label={`Delivered for ${row.label}`} value={f.delivered} disabled={pending} onChange={e => setF(p => ({ ...p, delivered: e.target.value }))} onBlur={blur('delivered')} className="tq-input text-right" /></td>
      <td style={{ width: 140 }}><Select aria-label={`Status of ${row.label}`} value={row.status} disabled={pending} onChange={e => save({ status: e.target.value })} className="tq-input">{SCOPE_ROW_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}</Select></td>
      <td style={{ minWidth: 160 }}><input aria-label={`Notes for ${row.label}`} value={f.notes} maxLength={1000} disabled={pending} onChange={e => setF(p => ({ ...p, notes: e.target.value }))} onBlur={blur('notes')} className="tq-input" placeholder="Notes" /></td>
    </tr>
  )
}

/** Agreed against delivered, row by row. Numbers from a signed COF are already filled in; delivered is written against them. */
export function ReportScope({ number, clientId, rows, phases, canEdit, showPhase }: { number: number; clientId: string; rows: ClientScopeRow[]; phases: ClientPhase[]; canEdit: boolean; showPhase: boolean }) {
  const [editing, setEditing] = useState(false)
  const phaseName = (id: string | null) => (showPhase ? (id ? phases.find(p => p.id === id)?.name ?? 'Phase' : 'Whole account') : null)
  const counted = rows.filter(r => r.status !== 'dropped')
  const agreed = counted.reduce((n, r) => n + (r.agreed ?? 0), 0)
  const delivered = counted.reduce((n, r) => n + (r.delivered ?? 0), 0)
  const done = counted.filter(r => r.status === 'delivered').length

  return (
    <DocSection number={number} eyebrow="Scope" title="Agreed Scope and Delivery"
      action={canEdit && rows.length > 0 ? <button type="button" onClick={() => setEditing(e => !e)} className="tq-btn-secondary"><Pencil className="w-3 h-3" aria-hidden="true" />{editing ? 'Done' : 'Edit numbers'}</button> : undefined}>
      {rows.length === 0 ? <p className="tq-faint">No scope rows yet. Add them under Agreed scope on the account page.</p> : (
        <>
          <div className="tq-kpis mb-4">
            <KpiCard label="Items delivered" value={`${done} of ${counted.length}`} />
            <KpiCard label="Total agreed" value={agreed.toLocaleString('en-IN')} />
            <KpiCard label="Total delivered" value={delivered.toLocaleString('en-IN')} note={agreed ? `${Math.round((delivered / agreed) * 100)}% of agreed` : undefined} />
          </div>
          {editing ? (
            <DocTable minWidth={620} head={<><th>Item</th><th className="tq-num">Agreed</th><th className="tq-num">Delivered</th><th>Status</th><th>Notes</th></>}>
              {rows.map(r => <EditRow key={r.id} row={r} clientId={clientId} phaseName={phaseName(r.phase_id)} />)}
            </DocTable>
          ) : (
            <DocTable minWidth={560} head={<><th>Item</th><th className="tq-num">Agreed</th><th className="tq-num">Delivered</th><th className="tq-num">%</th><th>Status</th><th>Notes</th></>}>
              {rows.map(r => (
                <tr key={r.id} className={r.status === 'dropped' ? 'tq-row-muted' : undefined}>
                  <td className="tq-strong">{r.label || 'Untitled'}<span className="tq-sub">{[typeLabel(r.row_type), r.is_extra ? 'Extra request' : null, phaseName(r.phase_id)].filter(Boolean).join(' · ')}</span></td>
                  <td className="tq-num">{r.agreed ?? '—'}</td>
                  <td className="tq-num">{r.delivered ?? '—'}</td>
                  <td className="tq-num tq-muted">{r.agreed && r.delivered !== null ? `${Math.round((r.delivered / r.agreed) * 100)}%` : '—'}</td>
                  <td><StatusBadge tone={STATUS_TONE[r.status]}>{statusLabel(r.status)}</StatusBadge></td>
                  <td className="tq-muted" style={{ whiteSpace: 'pre-wrap' }}>{r.notes ?? ''}</td>
                </tr>
              ))}
            </DocTable>
          )}
          <p className="tq-caption mt-2">Dropped items are left out of the totals.</p>
        </>
      )}
    </DocSection>
  )
}
