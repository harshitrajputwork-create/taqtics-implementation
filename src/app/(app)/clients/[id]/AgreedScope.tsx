'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Plus, X } from 'lucide-react'
import Select from '@/components/ui/Select'
import { SCOPE_ROW_STATUSES, SCOPE_ROW_TYPES } from '@/lib/implementations'
import { addScopeRowsAction, deleteScopeRowAction, updateScopeRowAction, type ScopeRowFields } from '../account-actions'
import type { ClientPhase, ClientScopeRow } from '@/lib/types'

const cell = 'w-full text-sm bg-transparent border border-transparent rounded-md px-2 py-1 hover:border-gray-200 focus:border-blue-300 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:hover:border-transparent'
const num = (v: number | null) => (v === null ? '' : String(v))

function Row({ row, clientId, phases, canEdit, onRemoved }: { row: ClientScopeRow; clientId: string; phases: ClientPhase[]; canEdit: boolean; onRemoved: () => void }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [f, setF] = useState({ label: row.label, agreed: num(row.agreed), delivered: num(row.delivered) })
  useEffect(() => { setF({ label: row.label, agreed: num(row.agreed), delivered: num(row.delivered) }) }, [row.label, row.agreed, row.delivered])
  function save(fields: ScopeRowFields) {
    setError(null)
    start(async () => { const r = await updateScopeRowAction(row.id, clientId, fields); if (r.error) setError(r.error); else router.refresh() })
  }
  const blur = (key: 'label' | 'agreed' | 'delivered') => () => {
    const before = key === 'label' ? row.label : num(row[key])
    if (f[key] !== before) save({ [key]: f[key] })
  }
  return (
    <tr className="border-t border-gray-50 align-top">
      <td className="pl-3 py-1 min-w-[200px]">
        <input value={f.label} disabled={!canEdit || pending} onChange={e => setF(p => ({ ...p, label: e.target.value }))} onBlur={blur('label')} aria-label="In-scope item" placeholder="e.g. Store locations" className={`${cell} font-medium text-gray-900`} />
        {row.is_extra && <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">Extra request</span>}
        {row.notes && <span className="block px-2 text-[11px] text-gray-500">{row.notes}</span>}
        {error && <span role="alert" className="block px-2 text-xs text-red-600">{error}</span>}
      </td>
      <td className="px-1 py-1 min-w-[140px]"><Select value={row.row_type} disabled={!canEdit || pending} aria-label="Type" onChange={e => save({ rowType: e.target.value })} className={cell}>{SCOPE_ROW_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></td>
      {phases.length > 0 && <td className="px-1 py-1 min-w-[120px]"><Select value={row.phase_id ?? ''} disabled={!canEdit || pending} aria-label="Phase" onChange={e => save({ phaseId: e.target.value || null })} className={cell}><option value="">Account</option>{phases.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></td>}
      <td className="px-1 py-1 w-24"><input type="number" min={0} value={f.agreed} disabled={!canEdit || pending} onChange={e => setF(p => ({ ...p, agreed: e.target.value }))} onBlur={blur('agreed')} aria-label="Agreed" className={`${cell} text-right`} /></td>
      <td className="px-1 py-1 w-24"><input type="number" min={0} value={f.delivered} disabled={!canEdit || pending} onChange={e => setF(p => ({ ...p, delivered: e.target.value }))} onBlur={blur('delivered')} aria-label="Delivered" className={`${cell} text-right`} /></td>
      <td className="px-1 py-1 min-w-[120px]"><Select value={row.status} disabled={!canEdit || pending} aria-label="Status" onChange={e => save({ status: e.target.value })} className={cell}>{SCOPE_ROW_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}</Select></td>
      <td className="pr-3 py-1 w-8">{canEdit && <button type="button" disabled={pending} aria-label={`Remove ${row.label || 'row'}`} onClick={() => { if (!window.confirm(`Remove "${row.label || 'this row'}"?`)) return; start(async () => { const r = await deleteScopeRowAction(row.id, clientId); if (r.error) setError(r.error); else { onRemoved(); router.refresh() } }) }} className="p-1 text-gray-300 hover:text-red-600"><X className="w-3.5 h-3.5" /></button>}</td>
    </tr>
  )
}

/** What was agreed and what has been delivered, row by row, with a summary tile per kind of row. */
export default function AgreedScope({ clientId, rows: initial, modules, phases, canEdit, hasScopeDocument, signedRecord, notIncluded }: {
  clientId: string
  rows: ClientScopeRow[]
  modules: string[]
  phases: ClientPhase[]
  canEdit: boolean
  hasScopeDocument: boolean
  signedRecord?: React.ReactNode
  notIncluded?: React.ReactNode
}) {
  const router = useRouter()
  const [rows, setRows] = useState(initial)
  useEffect(() => { setRows(initial) }, [initial])
  const [open, setOpen] = useState(true)
  const [showRecord, setShowRecord] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const live = rows.filter(r => r.status !== 'dropped')
  const delivered = live.filter(r => r.status === 'delivered').length
  function add(kind: 'blank' | 'standard' | 'extra') {
    setError(null)
    start(async () => { const r = await addScopeRowsAction(clientId, kind); if (r.error) setError(r.error); else { setOpen(true); router.refresh() } })
  }
  return (
    <div id="cof-scope" className="bg-white border border-gray-200 rounded-xl overflow-hidden scroll-mt-24">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-gray-100">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-1 text-sm font-semibold text-gray-900"><ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />Agreed scope</button>
        {!hasScopeDocument && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-red-50 text-red-700">No signed scope uploaded</span>}
        <span className="text-xs text-gray-500">{delivered}/{live.length} rows delivered{modules.length ? ` · ${modules.join(', ')}` : ''}</span>
        <span className="ml-auto flex items-center gap-3">
          {signedRecord && <button type="button" onClick={() => setShowRecord(!showRecord)} className="text-xs font-medium text-blue-700 hover:underline">{showRecord ? 'Hide' : 'Show'} the signed COF scope sheet</button>}
          {canEdit && <button type="button" disabled={pending} onClick={() => add('extra')} className="text-xs font-medium text-gray-700 hover:text-gray-900">+ Log an extra request</button>}
        </span>
      </div>
      {open && (
        <div className="px-4 py-3 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {SCOPE_ROW_TYPES.filter(t => t.value !== 'other').map(t => {
              const mine = live.filter(r => r.row_type === t.value)
              const agreed = mine.reduce((s, r) => s + (r.agreed ?? 0), 0)
              const done = mine.reduce((s, r) => s + (r.delivered ?? 0), 0)
              return (
                <div key={t.value} className={`rounded-lg border px-2.5 py-1.5 ${mine.length ? 'border-gray-200 bg-white' : 'border-gray-100 bg-gray-50/60'}`}>
                  <p className="text-[11px] text-gray-500">{t.tile}</p>
                  {mine.length ? <>
                    <p className="text-sm font-semibold text-gray-900">{done} <span className="font-normal text-gray-400">/ {agreed || '—'}</span></p>
                    <div className="h-1 rounded-full bg-gray-100 overflow-hidden mt-0.5"><div className="h-full bg-blue-600" style={{ width: `${agreed ? Math.min(100, Math.round(done / agreed * 100)) : 0}%` }} /></div>
                  </> : <p className="text-[11px] text-gray-400">Not in scope</p>}
                </div>
              )
            })}
          </div>
          {rows.length > 0 ? (
            <div className="overflow-x-auto -mx-4">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr className="text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                    <th className="pl-5 py-1.5">In-scope item</th><th className="px-3">Type</th>{phases.length > 0 && <th className="px-3">Phase</th>}<th className="px-3 text-right">Agreed</th><th className="px-3 text-right">Delivered</th><th className="px-3">Status</th><th />
                  </tr>
                </thead>
                <tbody>{rows.map(r => <Row key={r.id} row={r} clientId={clientId} phases={phases} canEdit={canEdit} onRemoved={() => setRows(prev => prev.filter(x => x.id !== r.id))} />)}</tbody>
              </table>
            </div>
          ) : <p className="text-xs text-gray-500">No in-scope rows yet. Add one row per module, location batch, user batch, checklist, audit or form from the signed scope.</p>}
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          {canEdit && (
            <div className="flex gap-4 text-xs">
              <button type="button" disabled={pending} onClick={() => add('blank')} className="inline-flex items-center gap-1 font-medium text-gray-700 hover:text-gray-900"><Plus className="w-3.5 h-3.5" aria-hidden="true" />Add row</button>
              {rows.length === 0 && <button type="button" disabled={pending} onClick={() => add('standard')} className="font-medium text-gray-700 hover:text-gray-900">Start from standard rows</button>}
            </div>
          )}
          {showRecord && signedRecord}
          {notIncluded}
        </div>
      )}
    </div>
  )
}
