'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, FileText, Loader2, Paperclip, Pencil, Trash2, Upload, X } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { DOCUMENT_TYPES, STAGE_LABEL, accountStage, formatShort, markerMap, type AccountTodo } from '@/lib/implementations'
import { formatDate, todayIso } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'
import { DOCUMENT_ACCEPT, DOCUMENT_BUCKET, DOCUMENT_MAX_BYTES, DOCUMENT_TOO_BIG, documentContentType, documentHref, formatFileSize } from '@/lib/client-documents'
import { addDocumentAction, deleteDocumentAction, documentUploadUrlAction, setGoLiveDateAction, setHoldStatusAction, setMarkerAction, setPhaseGoLiveAction, updateAccountAction } from '../account-actions'
import { addSpocAction } from './actions'
import { MAX_COF_UPLOAD_BYTES } from '@/lib/cof-upload'
import type { CofDetails } from '@/lib/cof-details'
import { cofAccountChanges, invoiceAccountChanges, type CofChange } from '@/lib/cof-fill'
import type { InvoiceDetails } from '@/lib/invoice-details'
import type { AccountFields } from '../account-actions'
import type { Client, ClientDateChange, ClientDocument, ClientPhase, ClientSpoc, Profile } from '@/lib/types'

const card = 'bg-white border border-gray-200 rounded-xl overflow-hidden'
const head = 'flex items-center justify-between gap-2 px-4 py-2.5 border-b border-gray-100'
const inputCls = 'w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'

function ChangeLog({ log }: { log: ClientDateChange[] }) {
  if (!log.length) return null
  return (
    <details className="mt-1 text-xs">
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
  )
}

function PhaseGoLive({ clientId, phase, log, canEdit }: { clientId: string; phase: ClientPhase; log: ClientDateChange[]; canEdit: boolean }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [date, setDate] = useState(phase.go_live_date ?? '')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [pending, start] = useTransition()
  function save() {
    setError(null); setMessage(null)
    start(async () => {
      const r = await setPhaseGoLiveAction(phase.id, clientId, date || null, reason)
      if (r.error) { setError(r.error); return }
      setMessage(r.emailed === true ? 'Saved. Finance has been emailed.' : r.emailed === false ? 'Saved, but the finance email could not be sent.' : null)
      setEditing(false); setReason(''); router.refresh()
    })
  }
  return (
    <div className="border-t border-amber-200 pt-2 first:border-t-0 first:pt-0">
      <p className="text-xs"><span className="font-semibold text-gray-900">{phase.name}</span><span className="text-gray-500">{[phase.additional_stores ? ` · ${phase.additional_stores} stores` : '', ...phase.modules.map(m => ` · ${m}`)].join('')}</span></p>
      <div className="flex items-center justify-between gap-2">
        <p className={`font-semibold ${phase.go_live_date ? 'text-lg text-gray-900' : 'text-sm text-amber-700'}`}>{phase.go_live_date ? formatDate(phase.go_live_date) : 'Not confirmed'}</p>
        {canEdit && !editing && <button type="button" onClick={() => { setDate(phase.go_live_date ?? ''); setEditing(true) }} className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-md border border-amber-200 bg-white text-gray-700"><Pencil className="w-3 h-3" aria-hidden="true" />{phase.go_live_date ? 'Change' : 'Set'}</button>}
      </div>
      {editing && (
        <div className="mt-1 space-y-1.5 rounded-lg border border-amber-200 bg-white p-2">
          <DateInput value={date} onChange={e => setDate(e.target.value)} className={inputCls} />
          <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={1000} placeholder={phase.go_live_date ? 'Why is the date changing? Who asked for it? *' : 'Note (optional)'} className={`${inputCls} resize-y`} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="px-2 py-0.5 text-xs border border-gray-200 rounded-md">Cancel</button>
            <button type="button" onClick={save} disabled={pending || (!!phase.go_live_date && date !== phase.go_live_date && !reason.trim())} className="px-2.5 py-0.5 text-xs font-semibold text-white bg-blue-600 rounded-md disabled:opacity-40">{pending ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      {message && <p role="status" className="text-xs text-gray-600">{message}</p>}
      <Link href={`/clients/${clientId}/go-live-confirmation?phase=${phase.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"><FileText className="w-3 h-3" aria-hidden="true" />{phase.name} report</Link>
      <ChangeLog log={log} />
    </div>
  )
}

/** The go-live date. Changing it needs a reason; every change stays in the log and finance is emailed. */
export function GoLiveCard({ clientId, goLive, changes, canEdit, children, phases = [] }: {
  clientId: string; goLive: string | null; changes: ClientDateChange[]; canEdit: boolean; children?: React.ReactNode; phases?: ClientPhase[]
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [date, setDate] = useState(goLive ?? '')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const log = changes.filter(c => c.field === 'go_live' && !c.phase_id)
  const confirmed = phases.filter(p => p.go_live_date).length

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
        {canEdit && !editing && !phases.length && <button type="button" onClick={() => { setDate(goLive ?? ''); setEditing(true) }} className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border border-amber-200 bg-white text-gray-700 hover:bg-amber-50"><Pencil className="w-3 h-3" aria-hidden="true" />{goLive ? 'Change' : 'Set'}</button>}
      </div>
      <div className="px-4 pb-3">
        {phases.length > 0 && <div className="space-y-2 mb-2"><p className="text-xs font-medium text-amber-800">{confirmed} of {phases.length} phases confirmed</p>{phases.map(p => <PhaseGoLive key={p.id} clientId={clientId} phase={p} canEdit={canEdit} log={changes.filter(c => c.field === 'go_live' && c.phase_id === p.id)} />)}</div>}
        {!phases.length && <p className={`text-2xl font-semibold ${goLive ? 'text-gray-900' : 'text-amber-700 text-base'}`}>{goLive ? formatDate(goLive) : 'Not confirmed'}</p>}
        {editing && (
          <div className="mt-2 space-y-2 rounded-lg border border-amber-200 bg-white p-3">
            <label className="block text-xs text-gray-600">New date<DateInput value={date} onChange={e => setDate(e.target.value)} className={`${inputCls} mt-1`} /></label>
            <label className="block text-xs text-gray-600">Reason{goLive ? ' *' : ' (optional)'}<textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={1000} placeholder="Why is the date changing? Who asked for it?" className={`${inputCls} mt-1 resize-y`} /></label>
            <p className="text-[11px] text-gray-500">Changing it emails finance.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(false)} className="px-2.5 py-1 text-xs border border-gray-200 rounded-md">Cancel</button>
              <button type="button" onClick={save} disabled={pending || !date || (!!goLive && !reason.trim() && date !== goLive)} className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 rounded-md disabled:opacity-40">{pending ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}
        {message && <p role="status" className="text-xs text-green-700 mt-1">{message}</p>}
        <Link href={`/clients/${clientId}/go-live-confirmation`} className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-amber-300 bg-white text-amber-900 hover:bg-amber-50"><FileText className="w-3.5 h-3.5" aria-hidden="true" />Go-Live Confirmation Report</Link>
        {children && <div className="mt-1.5">{children}</div>}
        {!phases.length && log.length > 0 && (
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

/** Signed documents: uploaded files (kept privately in the app) or links (Drive, HubSpot, DocuSign…). */
/** For filling the account from a COF or invoice uploaded here: what the account has now and whom the names match. */
export type CofFillContext = { client: Client; spocLabels: string[]; moduleLabels: string[]; members: Profile[]; contacts: ClientSpoc[]; paidMarked: boolean; phased: boolean }

/** A COF or invoice chosen in the card, read so the account can be filled from it on save. */
type ReadDocument = { kind: 'cof' | 'invoice'; reading: boolean; cof: CofDetails | null; invoice: InvoiceDetails | null; note: string | null }
const READABLE: Record<ReadDocument['kind'], { mode: string; noun: string }> = { cof: { mode: 'details', noun: 'COF' }, invoice: { mode: 'invoice', noun: 'invoice' } }
const isReadable = (type: string): type is ReadDocument['kind'] => type === 'cof' || type === 'invoice'

export function DocumentsCard({ clientId, documents, currentUserId, canEdit, canAdd, children, phases = [], fill }: {
  clientId: string; documents: ClientDocument[]; currentUserId: string | null; canEdit: boolean; canAdd: boolean; children?: React.ReactNode; phases?: ClientPhase[]; fill?: CofFillContext
}) {
  const [filter, setFilter] = useState<string>('all')
  const phaseName = (id: string | null | undefined) => phases.find(p => p.id === id)?.name
  const shown = filter === 'all' ? documents : filter === 'account' ? documents.filter(d => !d.phase_id) : documents.filter(d => d.phase_id === filter)
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const blank = { docType: 'cof', reference: '', signedOn: '', title: '', url: '', phaseId: '' }
  const [f, setF] = useState(blank)
  const set = (key: keyof typeof blank) => (value: string) => setF(prev => ({ ...prev, [key]: value }))
  const label = (type: string) => DOCUMENT_TYPES.find(t => t.value === type)?.label ?? type
  const [mode, setMode] = useState<'file' | 'link'>('file')
  const [file, setFile] = useState<File | null>(null)
  const [picker, setPicker] = useState(0) // remounts the file input so the same file can be picked again
  const [uploading, setUploading] = useState(false)
  // A COF or invoice chosen here is read too, so the account's empty details can be filled from it on save.
  const [doc, setDoc] = useState<ReadDocument | null>(null)
  const [changes, setChanges] = useState<CofChange[]>([])
  const [picked, setPicked] = useState<Set<CofChange['key']>>(new Set())
  const [addContact, setAddContact] = useState(false)
  const [markPaid, setMarkPaid] = useState(false)
  const [paidOn, setPaidOn] = useState('')
  const found = doc?.cof?.contact
  const newContact = found && fill && !fill.contacts.some(c => c.name.trim().toLowerCase() === found.name.toLowerCase() || (!!c.email && !!found.email && c.email.toLowerCase() === found.email.toLowerCase())) ? found : null
  // A paid invoice ticks Paid, once, on a single go-live account; phases are paid for one by one on the plan.
  const offerPaid = !!doc?.invoice?.paid && !!fill && !fill.paidMarked && !fill.phased

  async function readDocument(next: File, kind: ReadDocument['kind']) {
    if (!fill || !canEdit || !/\.(pdf|docx)$/i.test(next.name)) return
    const { mode: readMode, noun } = READABLE[kind]
    setChanges([]); setPicked(new Set()); setMarkPaid(false)
    if (next.size > MAX_COF_UPLOAD_BYTES) { setDoc({ kind, reading: false, cof: null, invoice: null, note: 'Too big to read here; it is still saved.' }); return }
    setDoc({ kind, reading: true, cof: null, invoice: null, note: null })
    let cof: CofDetails | null = null, invoice: InvoiceDetails | null = null, note: string | null = null
    try {
      const body = new FormData()
      body.append('file', next)
      body.append('mode', readMode)
      const response = await fetch('/api/cof/parse', { method: 'POST', body })
      const result = await response.json() as { details?: CofDetails | InvoiceDetails | null; unreadable?: string; error?: string }
      if (!response.ok || result.error) note = result.error ?? `The ${noun} could not be read.`
      else if (!result.details) note = result.unreadable ?? `The ${noun} could not be read.`
      else if (kind === 'cof') cof = result.details as CofDetails
      else invoice = result.details as InvoiceDetails
    } catch { note = `The ${noun} could not be read.` }
    if (invoice && !invoice.invoiceNumber && invoice.total === null) { invoice = null; note = 'This does not look like a Taqtics invoice, so nothing was read from it.' }
    setDoc({ kind, reading: false, cof, invoice, note })
    const options = { spocLabels: fill.spocLabels, members: fill.members, moduleLabels: fill.moduleLabels }
    const list = cof ? cofAccountChanges(cof, fill.client, options) : invoice ? invoiceAccountChanges(invoice, fill.client, options) : []
    setChanges(list)
    // Empty account fields are ticked; values someone already entered are only replaced if they tick them.
    setPicked(new Set(list.filter(c => c.empty).map(c => c.key)))
    setAddContact(true)
    if (cof) { const d = cof; setF(prev => ({ ...prev, reference: prev.reference.trim() || d.cofNumber, signedOn: prev.signedOn || d.signedOn })) }
    if (invoice) {
      const v = invoice
      const status = v.paid ? 'Paid' : v.balanceDue ? `${v.currency} ${v.balanceDue.toLocaleString('en-US', { minimumFractionDigits: 2 })} due` : ''
      setF(prev => ({ ...prev, reference: prev.reference.trim() || v.invoiceNumber, signedOn: prev.signedOn || v.invoiceDate, title: prev.title.trim() || ['Invoice', v.totalWritten, status].filter(Boolean).join(' · ') }))
      setMarkPaid(v.paid); setPaidOn(v.invoiceDate || todayIso())
    }
  }

  function choose(next: File | null | undefined) {
    setError(null)
    if (!next) return
    if (!documentContentType(next.name)) { setError('Upload a PDF, Word, Excel, CSV, PNG or JPG file.'); return }
    if (next.size > DOCUMENT_MAX_BYTES) { setError(DOCUMENT_TOO_BIG); return }
    setFile(next)
    if (isReadable(f.docType)) void readDocument(next, f.docType)
  }
  function clearRead() { setDoc(null); setChanges([]); setPicked(new Set()); setMarkPaid(false) }
  function clear() { setF(blank); setFile(null); setPicker(n => n + 1); setError(null); clearRead() }
  const filling = mode === 'file' && !!doc && doc.kind === f.docType && (!!doc.cof || !!doc.invoice) && (picked.size > 0 || (!!newContact && addContact) || (offerPaid && markPaid))

  /** Fills the ticked account details, adds the COF's contact and ticks Paid. The document is already saved. */
  async function applyRead(): Promise<string | null> {
    const chosen = changes.filter(c => picked.has(c.key))
    if (chosen.length) {
      const fields = Object.fromEntries(chosen.map(c => [c.key, c.value])) as AccountFields
      const r = await updateAccountAction(clientId, fields, null)
      if (r.error) return `The document was saved, but the account details were not filled: ${r.error}`
    }
    if (newContact && addContact) {
      try { await addSpocAction(clientId, { name: newContact.name, department: newContact.role, email: newContact.email, phone: newContact.phone }) }
      catch (reason) { return `The document was saved, but the contact was not added: ${reason instanceof Error ? reason.message : 'try again'}` }
    }
    if (offerPaid && markPaid) {
      const r = await setMarkerAction(clientId, 'paid', true, paidOn || null)
      if (r.error) return `The document was saved, but Paid was not ticked: ${r.error}`
    }
    return null
  }

  function save() {
    setError(null)
    start(async () => {
      let uploaded: { path: string; name: string; size: number } | null = null
      if (mode === 'file') {
        if (!file) return
        setUploading(true)
        try {
          // The browser sends the file straight to private storage; the app only hands out a one-time upload link.
          const target = await documentUploadUrlAction(clientId, file.name, file.size)
          if ('error' in target) { setError(target.error ?? 'Could not start the upload. Try again.'); return }
          const { error: uploadError } = await createClient().storage.from(DOCUMENT_BUCKET).uploadToSignedUrl(target.path, target.token, file, { contentType: target.contentType })
          if (uploadError) { setError('The file could not be uploaded. Check your connection and try again.'); return }
          uploaded = { path: target.path, name: file.name, size: file.size }
        } finally { setUploading(false) }
      }
      const r = await addDocumentAction(clientId, { ...f, url: mode === 'link' ? f.url : null, file: uploaded })
      if (r.error) { setError(r.error); return }
      const filled = filling ? await applyRead() : null
      clear()
      if (filled) setError(filled)
      router.refresh()
    })
  }
  function remove(d: ClientDocument) {
    if (!window.confirm(d.file_path ? 'Remove this document? The uploaded file is deleted too.' : 'Remove this document link?')) return
    start(async () => { const r = await deleteDocumentAction(d.id, clientId); if (r.error) setError(r.error); else router.refresh() })
  }

  return (
    <div id="documents" className={`${card} scroll-mt-24`}>
      <div className={head}><p className="text-sm font-semibold text-gray-900">Signed documents</p><span className="text-xs text-gray-500">{documents.length}</span></div>
      {documents.length === 0 && !children && <p className="px-4 py-3 text-xs text-gray-500">No signed documents yet.</p>}
      {children}
      {phases.length > 0 && documents.length > 0 && (
        <div className="flex flex-wrap gap-1 px-4 pt-2">
          {[{ id: 'all', name: 'All', n: documents.length }, { id: 'account', name: 'Account-wide', n: documents.filter(d => !d.phase_id).length }, ...phases.map(p => ({ id: p.id, name: p.name, n: documents.filter(d => d.phase_id === p.id).length }))].map(t => (
            <button key={t.id} type="button" onClick={() => setFilter(t.id)} aria-pressed={filter === t.id} className={`px-2 py-0.5 text-[11px] rounded ${filter === t.id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{t.name} {t.n}</button>
          ))}
        </div>
      )}
      {shown.length > 0 && (
        <ul className="divide-y divide-gray-50">
          {shown.map(d => (
            <li key={d.id} className="flex items-start gap-2 px-4 py-2">
              <div className="min-w-0 flex-1">
                <span className="inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">{label(d.doc_type)}</span>{d.phase_id && <span className="ml-1 inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">{phaseName(d.phase_id) ?? 'Phase'}</span>}
                <a href={documentHref(d)} target="_blank" rel="noopener noreferrer" title={d.file_name ?? undefined} className="block text-sm font-medium text-blue-700 hover:underline truncate">{d.file_path && <Paperclip className="inline w-3 h-3 mr-1" aria-hidden="true" />}{d.title || d.reference}{!d.file_path && <ExternalLink className="inline w-3 h-3 ml-1" aria-hidden="true" />}</a>
                <p className="text-[11px] text-gray-500">{d.reference} · signed {formatShort(d.signed_on)}{d.file_path ? ` · ${formatFileSize(d.file_size)}` : ''}{d.created_by_name ? ` · added by ${d.created_by_name}` : ''}</p>
              </div>
              {(canEdit || d.created_by === currentUserId) && <button type="button" onClick={() => remove(d)} disabled={pending} aria-label={`Remove ${d.reference}`} className="p-1 text-gray-300 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button>}
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <fieldset disabled={pending} className="border-t border-gray-100 px-4 py-3 space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Add a document</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-gray-600">Type<Select value={f.docType} onChange={e => { const type = e.target.value; set('docType')(type); if (!isReadable(type)) clearRead(); else if (file && mode === 'file') void readDocument(file, type) }} className={`${inputCls} mt-0.5`}>{DOCUMENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></label>
            {phases.length > 0 && <label className="text-[11px] text-gray-600 col-span-2">Applies to<Select value={f.phaseId} onChange={e => set('phaseId')(e.target.value)} className={`${inputCls} mt-0.5`}><option value="">Account (all phases)</option>{phases.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>}
            <label className="text-[11px] text-gray-600">Reference no. *<input value={f.reference} onChange={e => set('reference')(e.target.value)} placeholder="TQ-COF-ACME-2026" className={`${inputCls} mt-0.5`} /></label>
            <label className="text-[11px] text-gray-600">Signed on *<DateInput value={f.signedOn} max={todayIso()} onChange={e => set('signedOn')(e.target.value)} className={`${inputCls} mt-0.5`} /></label>
            <label className="text-[11px] text-gray-600">Title<input value={f.title} onChange={e => set('title')(e.target.value)} placeholder="Shown as the document name" className={`${inputCls} mt-0.5`} /></label>
          </div>
          <div role="radiogroup" aria-label="Add the document as" className="inline-flex p-0.5 rounded-md bg-gray-100 text-[11px]">
            {([['file', 'Upload file'], ['link', 'Paste link']] as const).map(([value, text]) => (
              <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={() => { setMode(value); setError(null) }}
                className={`px-2.5 py-1 rounded font-medium ${mode === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>{text}</button>
            ))}
          </div>
          {mode === 'file' ? (
            file ? (
              <div className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-2.5 py-2">
                <FileText className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="block text-xs font-medium text-gray-900 truncate">{file.name}</span><span className="block text-[11px] text-gray-500">{formatFileSize(file.size)}</span></span>
                <button type="button" onClick={() => { setFile(null); setPicker(n => n + 1) }} aria-label="Remove the chosen file" className="p-1 text-gray-400 hover:text-gray-700"><X className="w-3.5 h-3.5" /></button>
              </div>
            ) : (
              <label onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); choose(e.dataTransfer.files?.[0]) }}
                className="flex flex-col items-center gap-1 rounded-md border border-dashed border-gray-300 px-3 py-4 text-center cursor-pointer hover:border-blue-400 hover:bg-blue-50/40">
                <Upload className="w-4 h-4 text-gray-400" aria-hidden="true" />
                <span className="text-xs font-medium text-gray-700">Choose a file or drop it here *</span>
                <span className="text-[11px] text-gray-500">PDF, Word, Excel, CSV, PNG or JPG, up to 25 MB</span>
                <input key={picker} type="file" accept={DOCUMENT_ACCEPT} onChange={e => choose(e.target.files?.[0])} className="sr-only" />
              </label>
            )
          ) : (
            <label className="block text-[11px] text-gray-600">Link (Drive, HubSpot, DocuSign…) *<input value={f.url} onChange={e => set('url')(e.target.value)} placeholder="https://" className={`${inputCls} mt-0.5`} /></label>
          )}
          {mode === 'file' && doc && doc.kind === f.docType && (
            <div className="rounded-md border border-blue-100 bg-blue-50/50 px-2.5 py-2 text-[11px] text-gray-700 space-y-1.5">
              {doc.reading && <p className="flex items-center gap-1.5 text-gray-500"><Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />Reading the {READABLE[doc.kind].noun}…</p>}
              {doc.note && <p className="text-amber-700">{doc.note} Fill the account in Edit details.</p>}
              {doc.invoice && <p className="text-gray-600">
                {[doc.invoice.stores !== null && `${doc.invoice.stores} stores`,
                  doc.invoice.monthlyAmount !== null && `${doc.invoice.currency} ${doc.invoice.monthlyAmount.toLocaleString('en-US')}/month${doc.invoice.monthsBilled ? ` × ${doc.invoice.monthsBilled} months` : ''}`,
                  doc.invoice.onboardingFee !== null && `onboarding ${doc.invoice.currency} ${doc.invoice.onboardingFee.toLocaleString('en-US')}`].filter(Boolean).join(' · ')}
                {' · '}<b className={doc.invoice.paid ? 'text-green-700' : 'text-amber-700'}>{doc.invoice.paid ? 'Paid' : doc.invoice.balanceDue ? `${doc.invoice.currency} ${doc.invoice.balanceDue.toLocaleString('en-US')} due` : 'Payment not shown'}</b>
                {doc.invoice.currency && doc.invoice.currency !== 'USD' && doc.invoice.monthlyAmount !== null && <span className="text-gray-500"> · MRR is in USD, so enter it yourself</span>}
              </p>}
              {(doc.cof || doc.invoice) && (changes.length === 0 && !newContact && !offerPaid
                ? <p className="text-gray-500">The account already has everything this {READABLE[doc.kind].noun} says.</p>
                : <>
                  <p className="font-semibold text-gray-800">Fill the account from this {READABLE[doc.kind].noun} on save</p>
                  <ul className="space-y-1">
                    {offerPaid && <li><div className="flex items-center gap-1.5 flex-wrap">
                      <label className="flex items-center gap-1.5"><input type="checkbox" checked={markPaid} onChange={e => setMarkPaid(e.target.checked)} /><span><span className="text-gray-500">Tick</span> <b className="font-medium text-gray-900">Paid</b> <span className="text-gray-500">on</span></span></label>
                      <span className="w-32"><DateInput value={paidOn} max={todayIso()} onChange={e => setPaidOn(e.target.value)} aria-label="Paid on" className={inputCls} /></span>
                    </div></li>}
                    {changes.map(c => (
                      <li key={c.key}><label className="flex items-start gap-1.5">
                        <input type="checkbox" checked={picked.has(c.key)} onChange={e => setPicked(prev => { const next = new Set(prev); if (e.target.checked) next.add(c.key); else next.delete(c.key); return next })} className="mt-0.5" />
                        <span className="min-w-0"><span className="text-gray-500">{c.label}:</span> {c.empty ? <b className="font-medium text-gray-900">{c.next}</b> : <><span className="line-through text-gray-400">{c.current}</span> → <b className="font-medium text-gray-900">{c.next}</b></>}</span>
                      </label></li>
                    ))}
                    {newContact && <li><label className="flex items-start gap-1.5">
                      <input type="checkbox" checked={addContact} onChange={e => setAddContact(e.target.checked)} className="mt-0.5" />
                      <span><span className="text-gray-500">Add contact:</span> <b className="font-medium text-gray-900">{newContact.name}</b>{[newContact.role, newContact.email, newContact.phone].filter(Boolean).map(v => ` · ${v}`).join('')}</span>
                    </label></li>}
                  </ul>
                  {changes.some(c => !c.empty) && <p className="text-gray-500">Crossed-out values are what the account has now; tick them only to replace them.</p>}
                  {offerPaid && <p className="text-gray-500">The invoice shows no payment date, so Paid defaults to the invoice date.</p>}
                  {doc.cof && doc.cof.missing.length > 0 && <p className="text-gray-500">Not in the COF: {doc.cof.missing.join(', ')}.</p>}
                </>)}
            </div>
          )}
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={clear} className="px-2.5 py-1 text-xs border border-gray-200 rounded-md">Clear</button>
            <button type="button" onClick={save} disabled={!f.reference.trim() || !f.signedOn || (mode === 'file' ? !file : !f.url.trim())} className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 rounded-md disabled:opacity-40">{uploading ? 'Uploading…' : pending ? 'Saving…' : filling ? 'Save and fill details' : 'Save document'}</button>
          </div>
        </fieldset>
      )}
    </div>
  )
}
