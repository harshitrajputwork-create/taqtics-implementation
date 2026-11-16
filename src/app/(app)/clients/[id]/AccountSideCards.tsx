'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, Pencil, Trash2 } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { DOCUMENT_TYPES, STAGE_LABEL, accountStage, formatShort, markerMap, type AccountTodo } from '@/lib/implementations'
import { formatDate, todayIso } from '@/lib/utils'
import { addDocumentAction, deleteDocumentAction, setGoLiveDateAction, setHoldStatusAction } from '../account-actions'
import type { Client, ClientDateChange, ClientDocument, Profile } from '@/lib/types'

const card = 'bg-white border border-gray-200 rounded-xl overflow-hidden'
const head = 'flex items-center justify-between gap-2 px-4 py-2.5 border-b border-gray-100'
const inputCls = 'w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'

/** The go-live date. Changing it needs a reason; every change stays in the log and finance is emailed. */
export function GoLiveCard({ clientId, goLive, changes, canEdit, children }: {
  clientId: string; goLive: string | null; changes: ClientDateChange[]; canEdit: boolean; children?: React.ReactNode
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [date, setDate] = useState(goLive ?? '')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const log = changes.filter(c => c.field === 'go_live')

  function save() {
    setError(null); setMessage(null)
    start(async () => {
      const result = await setGoLiveDateAction(clientId, date, reason)
      if (result.error) { setError(result.error); return }
      setEditing(false); setReason('')
      setMessage(result.emailed === true ? 'Saved. Finance has been emailed.' : result.emailed === false ? 'Saved, but the finance email could not be sent.' : 'Saved.')
      router.refresh()
    })
  }

  return (
    <div id="go-live" className="rounded-xl border border-amber-300 bg-amber-50/50 overflow-hidden scroll-mt-24">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5">
        <p className="text-sm font-semibold text-amber-900">Go-live confirmation</p>
        {canEdit && !editing && <button type="button" onClick={() => { setDate(goLive ?? ''); setEditing(true) }} className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border border-amber-200 bg-white text-gray-700 hover:bg-amber-50"><Pencil className="w-3 h-3" aria-hidden="true" />{goLive ? 'Change' : 'Set'}</button>}
      </div>
      <div className="px-4 pb-3">
        <p className={`text-2xl font-semibold ${goLive ? 'text-gray-900' : 'text-amber-700 text-base'}`}>{goLive ? formatDate(goLive) : 'Not confirmed'}</p>
        {editing && (
          <div className="mt-2 space-y-2 rounded-lg border border-amber-200 bg-white p-3">
            <label className="block text-xs text-gray-600">New date<DateInput value={date} onChange={e => setDate(e.target.value)} className={`${inputCls} mt-1`} /></label>
            <label className="block text-xs text-gray-600">Reason{goLive ? ' *' : ' (optional)'}<textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={1000} placeholder="Why is the date changing? Who asked for it?" className={`${inputCls} mt-1 resize-y`} /></label>
            <p className="text-[11px] text-gray-500">Every change is logged with who made it and when, and finance is emailed.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(false)} className="px-2.5 py-1 text-xs border border-gray-200 rounded-md">Cancel</button>
              <button type="button" onClick={save} disabled={pending || !date || (!!goLive && !reason.trim() && date !== goLive)} className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 rounded-md disabled:opacity-40">{pending ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}
        {message && <p role="status" className="text-xs text-green-700 mt-1">{message}</p>}
        {children && <div className="mt-2">{children}</div>}
        {log.length > 0 && (
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-gray-600">Change log · {log.length} {log.length === 1 ? 'entry' : 'entries'}</summary>
            <ul className="mt-1.5 space-y-1.5">
              {log.map(c => (
                <li key={c.id}>
                  <p className="font-medium text-gray-800">{c.old_value ? formatShort(c.old_value) : '—'} → {c.new_value ? formatShort(c.new_value) : '—'}</p>
                  <p className="text-gray-600">{c.reason}</p>
                  <p className="text-[11px] text-gray-400">{c.changed_by_name ?? 'Someone'} · {formatDate(c.changed_at)}</p>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  )
}

export function TodoCard({ todos, owner }: { todos: AccountTodo[]; owner: string }) {
  return (
    <div className={card}>
      <div className={head}><p className="text-sm font-semibold text-gray-900">To do</p><span className={`text-xs font-semibold ${todos.some(t => t.overdue) ? 'text-red-600' : 'text-gray-500'}`}>{todos.length}</span></div>
      {todos.length === 0 ? <p className="px-4 py-3 text-xs text-gray-400">Nothing open.</p> : (
        <ul className="divide-y divide-gray-50 max-h-72 overflow-y-auto">
          {todos.map(t => (
            <li key={t.key}>
              <a href={t.href ?? '#'} className="flex items-start gap-2 px-4 py-2 hover:bg-gray-50">
                <span className={`mt-0.5 w-3.5 h-3.5 shrink-0 rounded-full border-2 border-dashed ${t.overdue ? 'border-red-400' : 'border-amber-400'}`} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-gray-900">{t.text}</span>
                  <span className="block text-[11px] text-gray-500">{owner}{t.due ? <> · <span className={t.overdue ? 'text-red-600 font-medium' : ''}>{t.overdue ? 'Overdue' : 'Due'} {formatShort(t.due)}</span></> : ''}{t.detail ? ` · ${t.detail}` : ''}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Who has the account: sales sold it, implementation onboards it, then a Customer Success Manager. */
export function JourneyCard({ client }: { client: Client }) {
  const owner = client.owner as Profile | null
  const paid = markerMap(client.markers).paid
  const handed = markerMap(client.markers).handed_over
  const steps = [
    { label: 'Sales', who: client.sales_spoc, dot: 'bg-amber-400', extra: null },
    { label: 'Implementation', who: owner?.full_name ?? owner?.email, dot: 'bg-blue-600', extra: paid ? `paid ${formatShort(paid.done_on)}` : null },
    { label: 'Customer Success Manager', who: client.csm_name, dot: handed ? 'bg-green-600' : 'border border-gray-300 bg-white', extra: handed ? `since ${formatShort(handed.done_on)}` : null },
  ]
  return (
    <div className={card}>
      <div className={head}><p className="text-sm font-semibold text-gray-900">Journey</p></div>
      <ol className="px-4 py-3 space-y-2.5">
        {steps.map(s => (
          <li key={s.label} className="flex gap-2.5">
            <span className={`mt-1 w-2.5 h-2.5 shrink-0 rounded-full ${s.dot}`} aria-hidden="true" />
            <span><span className="block text-[11px] text-gray-500">{s.label}</span><span className="text-sm font-semibold text-gray-900">{s.who || 'Not assigned'}</span>{s.extra && <span className="text-xs text-gray-500"> · {s.extra}</span>}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Automatic follows the plan; On hold and Cancelled are set by hand. */
export function AccountStatusCard({ client, canEdit }: { client: Client; canEdit: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const auto = accountStage({ ...client, hold_status: null })
  const current = client.hold_status ?? null
  const choose = (value: 'on_hold' | 'cancelled' | null) => {
    if (value === current) return
    setError(null)
    start(async () => { const r = await setHoldStatusAction(client.id, value); if (r.error) setError(r.error); else router.refresh() })
  }
  const options: { value: 'on_hold' | 'cancelled' | null; label: string }[] = [{ value: null, label: `Automatic: ${STAGE_LABEL[auto]}` }, { value: 'on_hold', label: 'On hold' }, { value: 'cancelled', label: 'Cancelled' }]
  return (
    <div className={card}>
      <div className={head}><p className="text-sm font-semibold text-gray-900">Account status</p><span className="text-[11px] text-gray-500">Automatic follows the plan</span></div>
      <div className="flex flex-wrap gap-1.5 px-4 py-3" role="radiogroup" aria-label="Account status">
        {options.map(o => (
          <button key={o.label} type="button" role="radio" aria-checked={current === o.value} disabled={!canEdit || pending} onClick={() => choose(o.value)}
            className={`px-2.5 py-1 text-xs rounded-full border ${current === o.value ? 'border-blue-400 bg-blue-50 text-blue-700 font-semibold' : 'border-gray-200 text-gray-600 hover:border-gray-300'} disabled:cursor-default`}>{o.label}</button>
        ))}
      </div>
      {error && <p role="alert" className="text-xs text-red-600 px-4 pb-2">{error}</p>}
    </div>
  )
}

/** Signed documents as links (Drive, HubSpot, DocuSign…). Uploading files comes later. */
export function DocumentsCard({ clientId, documents, currentUserId, canEdit, canAdd, children }: {
  clientId: string; documents: ClientDocument[]; currentUserId: string | null; canEdit: boolean; canAdd: boolean; children?: React.ReactNode
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const blank = { docType: 'cof', reference: '', signedOn: '', title: '', url: '' }
  const [f, setF] = useState(blank)
  const set = (key: keyof typeof blank) => (value: string) => setF(prev => ({ ...prev, [key]: value }))
  const label = (type: string) => DOCUMENT_TYPES.find(t => t.value === type)?.label ?? type

  function save() {
    setError(null)
    start(async () => { const r = await addDocumentAction(clientId, f); if (r.error) setError(r.error); else { setF(blank); router.refresh() } })
  }
  function remove(id: string) {
    if (!window.confirm('Remove this document link?')) return
    start(async () => { const r = await deleteDocumentAction(id, clientId); if (r.error) setError(r.error); else router.refresh() })
  }

  return (
    <div id="documents" className={`${card} scroll-mt-24`}>
      <div className={head}><p className="text-sm font-semibold text-gray-900">Signed documents</p><span className="text-xs text-gray-500">{documents.length}</span></div>
      {documents.length === 0 && !children && <p className="px-4 py-3 text-xs text-gray-500">No signed documents yet. Add the signed COF and scope document first: they decide what this onboarding covers.</p>}
      {children}
      {documents.length > 0 && (
        <ul className="divide-y divide-gray-50">
          {documents.map(d => (
            <li key={d.id} className="flex items-start gap-2 px-4 py-2">
              <div className="min-w-0 flex-1">
                <span className="inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">{label(d.doc_type)}</span>
                <a href={d.url} target="_blank" rel="noopener noreferrer" className="block text-sm font-medium text-blue-700 hover:underline truncate">{d.title || d.reference}<ExternalLink className="inline w-3 h-3 ml-1" aria-hidden="true" /></a>
                <p className="text-[11px] text-gray-500">{d.reference} · signed {formatShort(d.signed_on)}{d.created_by_name ? ` · added by ${d.created_by_name}` : ''}</p>
              </div>
              {(canEdit || d.created_by === currentUserId) && <button type="button" onClick={() => remove(d.id)} disabled={pending} aria-label={`Remove ${d.reference}`} className="p-1 text-gray-300 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button>}
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <fieldset disabled={pending} className="border-t border-gray-100 px-4 py-3 space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Add a document</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-gray-600">Type<Select value={f.docType} onChange={e => set('docType')(e.target.value)} className={`${inputCls} mt-0.5`}>{DOCUMENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></label>
            <label className="text-[11px] text-gray-600">Reference no. *<input value={f.reference} onChange={e => set('reference')(e.target.value)} placeholder="TQ-COF-ACME-2026" className={`${inputCls} mt-0.5`} /></label>
            <label className="text-[11px] text-gray-600">Signed on *<DateInput value={f.signedOn} max={todayIso()} onChange={e => set('signedOn')(e.target.value)} className={`${inputCls} mt-0.5`} /></label>
            <label className="text-[11px] text-gray-600">Title<input value={f.title} onChange={e => set('title')(e.target.value)} placeholder="Shown as the link text" className={`${inputCls} mt-0.5`} /></label>
          </div>
          <label className="block text-[11px] text-gray-600">Link (Drive, HubSpot, DocuSign…) *<input value={f.url} onChange={e => set('url')(e.target.value)} placeholder="https://" className={`${inputCls} mt-0.5`} /></label>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setF(blank)} className="px-2.5 py-1 text-xs border border-gray-200 rounded-md">Clear</button>
            <button type="button" onClick={save} disabled={!f.reference.trim() || !f.signedOn || !f.url.trim()} className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 rounded-md disabled:opacity-40">{pending ? 'Saving…' : 'Save document'}</button>
          </div>
        </fieldset>
      )}
    </div>
  )
}
