'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { Mail, Paperclip, Plus, Save, Trash2, X } from 'lucide-react'
import EmailEditor, { FillInMenu } from '@/components/email/EmailEditor'
import { createClient } from '@/lib/supabase/client'
import { actionErrorMessage } from '@/lib/action-error'
import { FILL_INS } from '@/lib/email-fillins'
import type { EmailTemplate, EmailTemplateFile, GmailStatus } from '@/lib/types'
import { disconnectGmailAction } from '../email-actions'
import { addTemplateFileAction, deleteTemplateAction, removeTemplateFileAction, saveTemplateAction, templateUploadUrlAction } from './actions'

export type TemplateRow = EmailTemplate & { editorName: string | null; files: EmailTemplateFile[] }
type Notice = { ok: boolean; text: string } | null

const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1 lg:!min-h-[32px] focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'
const primaryBtn = 'inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-40 lg:!min-h-[32px]'
const secondaryBtn = 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 lg:!min-h-[32px]'
const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
const readableSubject = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (token, key: string) => { const f = FILL_INS.find(x => x.key === key); return f ? `{${f.label}}` : token })

export default function TemplatesClient({ templates, gmail, notice }: { templates: TemplateRow[]; gmail: GmailStatus; notice: Notice }) {
  const [editing, setEditing] = useState<string | null>(null)
  const dirty = useRef(false)
  // Every way of leaving the open form (Close, another row, New template) asks first when it has unsaved changes.
  function open(id: string | null) {
    if (dirty.current && !window.confirm('Discard your unsaved changes?')) return
    dirty.current = false
    setEditing(id)
  }
  const formProps = {
    onClose: () => open(null),
    onDone: (id: string | null) => { dirty.current = false; setEditing(id) },
    onDirty: (d: boolean) => { dirty.current = d },
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Templates</h1>
          <p className="text-xs text-gray-500">Shared emails the team sends to account contacts. Fill-ins are completed for each contact when you send.</p>
        </div>
        <button type="button" onClick={() => open('new')} disabled={editing === 'new'} className={primaryBtn}><Plus className="w-3.5 h-3.5" aria-hidden="true" />New template</button>
      </div>

      <GmailStrip gmail={gmail} notice={notice} />

      {editing === 'new' && <TemplateForm {...formProps} />}

      {templates.length === 0 && editing !== 'new' ? (
        <p className="rounded-xl border border-dashed border-gray-200 bg-white px-4 py-6 text-center text-sm text-gray-500">No templates yet. Create one to reuse it whenever you email an account&apos;s contacts.</p>
      ) : templates.length > 0 && (
        <ul className="rounded-xl border border-gray-200 bg-white divide-y divide-gray-100">
          {templates.map(t => editing === t.id ? (
            <li key={t.id}><TemplateForm key={t.id} template={t} {...formProps} /></li>
          ) : (
            <li key={t.id}>
              <button type="button" onClick={() => open(t.id)} className="w-full text-left px-4 py-2.5 flex items-center gap-3 hover:bg-gray-50">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-gray-900 truncate">{t.name}</span>
                  <span className="block text-xs text-gray-500 truncate">{t.subject ? readableSubject(t.subject) : 'No subject'}</span>
                </span>
                <span className="hidden sm:block text-xs text-gray-500 whitespace-nowrap">{t.editorName ? `${t.editorName} · ` : ''}{format(parseISO(t.updated_at), 'd MMM yyyy')}</span>
                <span className="inline-flex items-center gap-1 text-xs text-gray-500 w-10 justify-end" title={`${t.files.length} attachment${t.files.length === 1 ? '' : 's'}`}>
                  <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />{t.files.length}<span className="sr-only"> attachments</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function GmailStrip({ gmail, notice }: { gmail: GmailStatus; notice: Notice }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  function disconnect() {
    setError('')
    start(async () => {
      const r = await disconnectGmailAction()
      if (r.error) setError(r.error)
      else { router.replace('/templates'); router.refresh() }
    })
  }
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      <Mail className="w-4 h-4 text-gray-500 flex-shrink-0" aria-hidden="true" />
      {!gmail.configured ? <span className="text-gray-600">Gmail sending isn&apos;t set up yet.</span>
        : gmail.connected ? <>
          <span className="text-gray-700 min-w-0 truncate">Gmail connected as <span className="font-medium text-gray-900">{gmail.email}</span></span>
          {!gmail.canReadThreads && <>
            <span className="text-amber-800">Reconnect Gmail to reply in threads</span>
            <a href="/api/gmail/connect?return=/templates" className={secondaryBtn}>Reconnect Gmail</a>
          </>}
          <button type="button" onClick={disconnect} disabled={pending} className={`${secondaryBtn} ml-auto`}>{pending ? 'Disconnecting…' : 'Disconnect'}</button>
        </> : <>
          <span className="text-gray-600">Connect Gmail to send templates from your own account.</span>
          {/* A plain link: the route redirects to Google's consent screen. */}
          <a href="/api/gmail/connect?return=/templates" className={`${primaryBtn} ml-auto`}>Connect Gmail</a>
        </>}
      {gmail.configured && notice && <p role="status" className={`w-full text-xs ${notice.ok ? 'text-green-700' : 'text-red-600'}`}>{notice.text}</p>}
      {error && <p role="alert" className="w-full text-xs text-red-600">{error}</p>}
    </div>
  )
}

function TemplateForm({ template, onClose, onDone, onDirty }: { template?: TemplateRow; onClose: () => void; onDone: (id: string | null) => void; onDirty: (dirty: boolean) => void }) {
  const [name, setName] = useState(template?.name ?? '')
  const [subject, setSubject] = useState(template?.subject ?? '')
  const [body, setBody] = useState(template?.body_html ?? '')
  const [error, setError] = useState('')
  // What was last saved from this form; the server copy is sanitised, so it can't be compared with the editor's HTML.
  const [savedAs, setSavedAs] = useState({ name, subject, body })
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()
  const subjectInput = useRef<HTMLInputElement>(null)
  const dirty = name !== savedAs.name || subject !== savedAs.subject || body !== savedAs.body
  useEffect(() => onDirty(dirty), [dirty, onDirty])

  function insertSubjectFill(key: string) {
    const el = subjectInput.current
    const at = el?.selectionStart ?? subject.length
    const token = `{{${key}}}`
    setSubject(subject.slice(0, at) + token + subject.slice(el?.selectionEnd ?? at))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length) })
  }

  function save() {
    setError(''); setSaved(false)
    // A thrown action (e.g. a request over the size limit) must not reach the error boundary and lose the form.
    start(async () => {
      try {
        const r = await saveTemplateAction({ id: template?.id, name, subject, bodyHtml: body })
        if (r.error) return setError(r.error)
        if (!template && r.id) return onDone(r.id)
        setSavedAs({ name, subject, body }); setSaved(true)
      } catch (e) { setError(actionErrorMessage(e, 'Could not save the template. Try again.')) }
    })
  }

  function remove() {
    if (!template || !window.confirm(`Delete "${template.name}"? Emails already sent keep their record.`)) return
    setError('')
    start(async () => {
      try {
        const r = await deleteTemplateAction(template.id)
        if (r.error) setError(r.error); else onDone(null)
      } catch (e) { setError(actionErrorMessage(e, 'Could not delete the template. Try again.')) }
    })
  }

  return (
    <div className={`px-4 py-3 space-y-2.5 ${template ? 'bg-gray-50/60' : 'rounded-xl border border-gray-200 bg-white'}`}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2">
        <label className="tracker-field"><span>Name</span><input value={name} onChange={e => setName(e.target.value)} maxLength={200} placeholder="e.g. Kick-off details" className={inputCls} /></label>
        <div className="tracker-field">
          <span id={`subject-${template?.id ?? 'new'}`}>Subject</span>
          <div className="flex gap-1.5">
            <input ref={subjectInput} value={subject} onChange={e => setSubject(e.target.value)} maxLength={500} aria-labelledby={`subject-${template?.id ?? 'new'}`} className={inputCls} />
            <FillInMenu onPick={insertSubjectFill} />
          </div>
        </div>
      </div>
      <div className="tracker-field">
        <span>Body</span>
        <EmailEditor value={body} onChange={setBody} />
      </div>
      {template ? <TemplateFiles template={template} /> : <p className="text-xs text-gray-500">Save the template to add attachments.</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={save} disabled={pending || !name.trim()} className={primaryBtn}><Save className="w-3.5 h-3.5" aria-hidden="true" />{pending ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onClose} disabled={pending} className={secondaryBtn}>Close</button>
        {saved && !dirty && <span role="status" className="text-xs text-green-700">Saved.</span>}
        {template && <button type="button" onClick={remove} disabled={pending} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-red-600 rounded-lg hover:bg-red-50 disabled:opacity-40 lg:!min-h-[32px]"><Trash2 className="w-3.5 h-3.5" aria-hidden="true" />Delete template</button>}
      </div>
    </div>
  )
}

function TemplateFiles({ template }: { template: TemplateRow }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  async function upload(file: File | undefined) {
    if (!file) return
    setError(''); setBusy(true)
    try {
      const contentType = file.type || 'application/octet-stream'
      const target = await templateUploadUrlAction(template.id, file.name, file.size, contentType)
      if ('error' in target) throw new Error(target.error)
      const { error: uploadError } = await createClient().storage.from('email-files').uploadToSignedUrl(target.path, target.token, file, { contentType })
      if (uploadError) throw new Error('Could not upload the file. Try again.')
      const r = await addTemplateFileAction(template.id, { path: target.path, name: file.name, size: file.size, contentType })
      if (r.error) throw new Error(r.error)
    } catch (e) { setError(actionErrorMessage(e, 'Could not add the file. Try again.')) }
    finally { setBusy(false) }
  }

  async function removeFile(f: EmailTemplateFile) {
    if (!window.confirm(`Remove ${f.name} from this template?`)) return
    setError(''); setBusy(true)
    try {
      const r = await removeTemplateFileAction(f.id)
      if (r.error) setError(r.error)
    } catch (e) { setError(actionErrorMessage(e, 'Could not remove the file. Try again.')) }
    finally { setBusy(false) }
  }

  const total = template.files.reduce((sum, f) => sum + f.size, 0)
  return (
    <div className="tracker-field">
      <span>Attachments{template.files.length > 0 && ` · ${fileSize(total)} of 25 MB`}</span>
      {template.files.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {template.files.map(f => (
            <li key={f.id} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white pl-2.5 pr-1 py-0.5 text-xs text-gray-700">
              <Paperclip className="w-3 h-3 text-gray-400" aria-hidden="true" />{f.name}<span className="text-gray-400">{fileSize(f.size)}</span>
              <button type="button" onClick={() => removeFile(f)} disabled={busy} aria-label={`Remove ${f.name}`} className="p-0.5 rounded text-gray-400 hover:text-red-600 disabled:opacity-40"><X className="w-3.5 h-3.5" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <button type="button" onClick={() => picker.current?.click()} disabled={busy} className={secondaryBtn}><Paperclip className="w-3.5 h-3.5" aria-hidden="true" />{busy ? 'Working…' : 'Add file'}</button>
        <input ref={picker} type="file" hidden onChange={e => { upload(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  )
}
