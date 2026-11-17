'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil } from 'lucide-react'
import Select from '@/components/ui/Select'
import { SCOPE_ROW_STATUSES, SCOPE_ROW_TYPES } from '@/lib/implementations'
import { saveGoLiveConfirmationAction, updateScopeRowAction, type GoLiveConfirmationFields, type ScopeRowFields } from '../../account-actions'
import type { ClientPhase, ClientScopeRow } from '@/lib/types'

const input = 'w-full text-sm border border-gray-300 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'
const editButton = 'no-print inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50'

export const NARRATIVE: { key: keyof GoLiveConfirmationFields; label: string; hint: string; internal?: boolean }[] = [
  { key: 'summary', label: 'Summary', hint: 'How the onboarding went, in a few lines.' },
  { key: 'configured', label: 'What we configured', hint: 'Checklists, audits, forms, workflows, users and anything else set up.' },
  { key: 'outstanding', label: 'Outstanding and next steps', hint: 'What is still open, who owns it and by when.' },
  { key: 'clientFeedback', label: 'Client feedback', hint: 'What the client said at go-live or sign-off.' },
  { key: 'notes', label: 'Internal notes', hint: 'Anything the team should know. Left out of the client copy.', internal: true },
]

/** The written part of the report: shown as text, edited in place by the SPOC or an admin. */
export function ReportNarrative({ clientId, phaseId, initial, canEdit, clientCopy }: {
  clientId: string; phaseId: string | null; initial: Record<keyof GoLiveConfirmationFields, string>; canEdit: boolean; clientCopy: boolean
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
    <section data-pdf-block>
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="text-base font-semibold text-gray-900">Onboarding summary</h2>
        {canEdit && !editing && <button type="button" onClick={() => setEditing(true)} className={editButton}><Pencil className="w-3 h-3" aria-hidden="true" />Edit</button>}
      </div>
      {editing ? (
        <div className="no-print space-y-3">
          {NARRATIVE.map(s => (
            <label key={s.key} className="block text-sm font-medium text-gray-800">
              {s.label}<span className="block text-xs font-normal text-gray-500">{s.hint}</span>
              <textarea value={values[s.key]} onChange={e => setValues(v => ({ ...v, [s.key]: e.target.value }))} rows={s.key === 'summary' || s.key === 'configured' ? 5 : 3} maxLength={5000} className={`${input} mt-1 resize-y font-normal`} />
            </label>
          ))}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setValues(initial); setEditing(false) }} className="px-3 py-1.5 text-sm border border-gray-300 rounded-md">Cancel</button>
            <button type="button" onClick={save} disabled={pending} className="px-4 py-1.5 text-sm font-semibold text-white bg-blue-600 rounded-md disabled:opacity-50">{pending ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {sections.map(s => (
            <div key={s.key} data-pdf-block>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{s.label}</h3>
              {values[s.key]
                ? <p className="mt-1 text-sm text-gray-800 whitespace-pre-wrap">{values[s.key]}</p>
                : <p className="mt-1 text-sm text-gray-400">Not written yet.{canEdit && <span className="no-print"> Use Edit to add it.</span>}</p>}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

const num = (v: number | null) => (v === null ? '' : String(v))
const statusLabel = (s: string) => SCOPE_ROW_STATUSES.find(x => x.value === s)?.label ?? s
const typeLabel = (t: string) => SCOPE_ROW_TYPES.find(x => x.value === t)?.label ?? t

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
    <tr className="border-t border-gray-100 align-top">
      <td className="py-1.5 pr-2 text-sm text-gray-900">{row.label || 'Untitled'}{row.is_extra && <span className="ml-1 text-[10px] font-semibold text-amber-800">Extra</span>}{phaseName && <span className="block text-[11px] text-gray-500">{phaseName}</span>}{error && <span role="alert" className="block text-xs text-red-600">{error}</span>}</td>
      <td className="py-1.5 px-1 w-20"><input type="number" min={0} aria-label={`Agreed for ${row.label}`} value={f.agreed} disabled={pending} onChange={e => setF(p => ({ ...p, agreed: e.target.value }))} onBlur={blur('agreed')} className={`${input} text-right`} /></td>
      <td className="py-1.5 px-1 w-20"><input type="number" min={0} aria-label={`Delivered for ${row.label}`} value={f.delivered} disabled={pending} onChange={e => setF(p => ({ ...p, delivered: e.target.value }))} onBlur={blur('delivered')} className={`${input} text-right`} /></td>
      <td className="py-1.5 px-1 w-32"><Select aria-label={`Status of ${row.label}`} value={row.status} disabled={pending} onChange={e => save({ status: e.target.value })} className={input}>{SCOPE_ROW_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}</Select></td>
      <td className="py-1.5 pl-1 min-w-[160px]"><input aria-label={`Notes for ${row.label}`} value={f.notes} maxLength={1000} disabled={pending} onChange={e => setF(p => ({ ...p, notes: e.target.value }))} onBlur={blur('notes')} className={input} placeholder="Notes" /></td>
    </tr>
  )
}

/** Agreed against delivered, row by row. Numbers from a signed COF are already filled in; delivered is written against them. */
export function ReportScope({ clientId, rows, phases, canEdit, showPhase }: { clientId: string; rows: ClientScopeRow[]; phases: ClientPhase[]; canEdit: boolean; showPhase: boolean }) {
  const [editing, setEditing] = useState(false)
  const phaseName = (id: string | null) => (showPhase ? (id ? phases.find(p => p.id === id)?.name ?? 'Phase' : 'Account') : null)
  const counted = rows.filter(r => r.status !== 'dropped')
  const agreed = counted.reduce((n, r) => n + (r.agreed ?? 0), 0)
  const delivered = counted.reduce((n, r) => n + (r.delivered ?? 0), 0)
  const done = counted.filter(r => r.status === 'delivered').length

  return (
    <section data-pdf-block>
      <div className="flex items-center justify-between gap-3 mb-2">
        <h2 className="text-base font-semibold text-gray-900">Agreed scope and what was delivered</h2>
        {canEdit && rows.length > 0 && <button type="button" onClick={() => setEditing(e => !e)} className={editButton}><Pencil className="w-3 h-3" aria-hidden="true" />{editing ? 'Done' : 'Edit numbers'}</button>}
      </div>
      {rows.length === 0 ? <p className="text-sm text-gray-500">No scope rows yet. Add them under Agreed scope on the account page.</p> : (
        <>
          <div className="grid grid-cols-3 gap-2 mb-3">
            {[
              { label: 'Items delivered', value: `${done} of ${counted.length}` },
              { label: 'Total agreed', value: agreed.toLocaleString('en-IN') },
              { label: 'Total delivered', value: `${delivered.toLocaleString('en-IN')}${agreed ? ` (${Math.round((delivered / agreed) * 100)}%)` : ''}` },
            ].map(t => <div key={t.label} className="rounded-lg border border-gray-200 px-3 py-2"><p className="text-[11px] text-gray-500">{t.label}</p><p className="text-lg font-semibold text-gray-900">{t.value}</p></div>)}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] uppercase tracking-wide text-gray-500">
                <th className="py-1 pr-2 font-semibold">Item</th>
                {!editing && <th className="py-1 px-1 font-semibold">Type</th>}
                <th className="py-1 px-1 font-semibold text-right">Agreed</th>
                <th className="py-1 px-1 font-semibold text-right">Delivered</th>
                {!editing && <th className="py-1 px-1 font-semibold text-right">%</th>}
                <th className="py-1 px-1 font-semibold">Status</th>
                <th className="py-1 pl-1 font-semibold">Notes</th>
              </tr></thead>
              <tbody>
                {rows.map(r => editing ? <EditRow key={r.id} row={r} clientId={clientId} phaseName={phaseName(r.phase_id)} /> : (
                  <tr key={r.id} className={`border-t border-gray-100 align-top ${r.status === 'dropped' ? 'text-gray-400 line-through' : ''}`}>
                    <td className="py-1.5 pr-2 text-gray-900">{r.label || 'Untitled'}{r.is_extra && <span className="ml-1 text-[10px] font-semibold text-amber-800 no-underline">Extra request</span>}{phaseName(r.phase_id) && <span className="block text-[11px] text-gray-500">{phaseName(r.phase_id)}</span>}</td>
                    <td className="py-1.5 px-1 text-gray-600">{typeLabel(r.row_type)}</td>
                    <td className="py-1.5 px-1 text-right tabular-nums">{r.agreed ?? '—'}</td>
                    <td className="py-1.5 px-1 text-right tabular-nums">{r.delivered ?? '—'}</td>
                    <td className="py-1.5 px-1 text-right tabular-nums text-gray-600">{r.agreed && r.delivered !== null ? `${Math.round((r.delivered / r.agreed) * 100)}%` : '—'}</td>
                    <td className="py-1.5 px-1">{statusLabel(r.status)}</td>
                    <td className="py-1.5 pl-1 text-gray-600 whitespace-pre-wrap">{r.notes ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-[11px] text-gray-500">Dropped items are left out of the totals.</p>
        </>
      )}
    </section>
  )
}
