'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Mail, Paperclip, Send, X } from 'lucide-react'
import EmailEditor, { FillInMenu } from '@/components/email/EmailEditor'
import Select from '@/components/ui/Select'
import { createClient } from '@/lib/supabase/client'
import { actionErrorMessage } from '@/lib/action-error'
import { FILL_INS, fillHtml, fillInValues, fillSubject, hasFillIns } from '@/lib/email-fillins'
import { singleEmail } from '@/lib/contacts'
import type { EmailTemplateFile } from '@/lib/types'
import { composeContextAction, composeUploadUrlAction, sendEmailAction } from '@/app/(app)/email-actions'

type Context = Exclude<Awaited<ReturnType<typeof composeContextAction>>, { error: string }>
type Upload = { path: string; name: string; size: number; contentType: string }
type Sent = Awaited<ReturnType<typeof sendEmailAction>>

const MAX = 25 * 1024 * 1024
const TOO_BIG = "Attachments are over Gmail's 25 MB limit."
const UNFILLED = 'Fill in or remove the highlighted fields first.'
const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1 lg:!min-h-[32px] focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'
const primaryBtn = 'inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-40 lg:!min-h-[32px]'
const secondaryBtn = 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 lg:!min-h-[32px]'
const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
const labelOf = (key: string) => FILL_INS.find(f => f.key === key)?.label ?? key

/** The Send email button and its compose box: a template, the account's contacts, attachments, sent from the user's Gmail. */
export default function ComposeEmail({ kind, accountId }: { kind: 'client' | 'trial'; accountId: string }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={trigger} type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50"><Mail className="w-3.5 h-3.5" aria-hidden="true" />Send email</button>
      {open && <Composer kind={kind} accountId={accountId} onClose={() => { setOpen(false); trigger.current?.focus() }} />}
    </>
  )
}

function Composer({ kind, accountId, onClose }: { kind: 'client' | 'trial'; accountId: string; onClose: () => void }) {
  const router = useRouter()
  const pathname = usePathname()
  const dialog = useRef<HTMLDialogElement>(null)
  const subjectInput = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [ctx, setCtx] = useState<Context | null>(null)
  const [error, setError] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  // Bumped when a template loads, so the editor remounts with its body.
  const [version, setVersion] = useState(0)
  const [ticked, setTicked] = useState<string[]>([])
  const [files, setFiles] = useState<EmailTemplateFile[]>([])
  const [uploads, setUploads] = useState<Upload[]>([])
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState<'' | 'upload' | 'send'>('')
  const [sent, setSent] = useState<Sent | null>(null)

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
    composeContextAction(kind, accountId)
      .then(r => { if ('error' in r) setError(r.error); else setCtx(r) })
      .catch(e => setError(actionErrorMessage(e, 'Could not open the email. Try again.')))
  }, [kind, accountId])

  function close() {
    if (busy) return
    if (touched && !sent?.results.some(r => r.status === 'sent') && !window.confirm('Discard this email?')) return
    dialog.current?.close()
    onClose()
  }

  const first = ctx?.contacts.find(c => ticked.includes(c.id))
  const valuesFor = (contactName: string) => ctx && fillInValues({ ...ctx.base, contactName, senderName: ctx.senderName })
  const values = valuesFor(first?.name ?? '') ?? undefined
  const total = files.reduce((sum, f) => sum + f.size, 0) + uploads.reduce((sum, u) => sum + u.size, 0)
  const gmail = ctx?.gmail
  const reconnect = !!sent?.reconnect
  // Connect Gmail leaves the page, so a draft that differs from what was loaded is confirmed first.
  const dirty = touched || ticked.length > 0
  const canSend = !!gmail?.configured && gmail.connected && !reconnect && ticked.length > 0 && !!subject.trim() && total <= MAX && !busy

  function pickTemplate(id: string) {
    if (!ctx || (touched && !window.confirm('Replace this email with the template?'))) return
    const t = ctx.templates.find(x => x.id === id)
    setTemplateId(id); setSubject(t?.subject ?? ''); setBody(t?.body_html ?? ''); setFiles(t?.files ?? [])
    setVersion(v => v + 1); setTouched(false)
  }

  function insertSubjectFill(key: string) {
    const el = subjectInput.current
    const at = el?.selectionStart ?? subject.length
    const token = `{{${key}}}`
    setSubject(subject.slice(0, at) + token + subject.slice(el?.selectionEnd ?? at)); setTouched(true)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length) })
  }

  async function upload(file: File | undefined) {
    if (!file) return
    setError('')
    if (total + file.size > MAX) return setError(TOO_BIG)
    setBusy('upload')
    try {
      const contentType = file.type || 'application/octet-stream'
      const target = await composeUploadUrlAction(kind, accountId, file.name, file.size, contentType)
      if ('error' in target) throw new Error(target.error)
      const { error: uploadError } = await createClient().storage.from('email-files').uploadToSignedUrl(target.path, target.token, file, { contentType })
      if (uploadError) throw new Error('Could not upload the file. Try again.')
      setUploads(u => [...u, { path: target.path, name: file.name, size: file.size, contentType }]); setTouched(true)
    } catch (e) { setError(actionErrorMessage(e, 'Could not add the file. Try again.')) }
    finally { setBusy('') }
  }

  async function send() {
    if (!ctx || !canSend) return
    setError(''); setSent(null)
    // The server makes the same check; this one answers before anything is uploaded or sent.
    for (const c of ctx.contacts.filter(c => ticked.includes(c.id))) {
      const v = valuesFor(c.name)!
      const s = fillSubject(subject, v), b = fillHtml(body, v)
      if (s.missing.length || b.missing.length || hasFillIns(b.html, s.subject)) return setError(UNFILLED)
    }
    setBusy('send')
    try {
      const r = await sendEmailAction({ kind, accountId, contactIds: ticked, templateId: templateId || null, subject, bodyHtml: body, templateFileIds: files.map(f => f.id), uploads })
      setSent(r)
      if (r.error && !r.reconnect) setError(r.error)
      if (r.results.length) {
        router.refresh()
        // Only the contacts that failed stay ticked, ready to try again.
        const failed = r.results.filter(x => x.status === 'failed').map(x => x.contactId)
        setTicked(failed)
        if (!failed.length) setUploads([])
      }
    } catch (e) { setError(actionErrorMessage(e, 'Could not send the email. Try again.')) }
    finally { setBusy('') }
  }

  const nameOf = (id: string) => ctx?.contacts.find(c => c.id === id)?.name ?? 'a contact'
  const sentTo = sent?.results.filter(r => r.status === 'sent') ?? []
  const failed = sent?.results.filter(r => r.status === 'failed') ?? []
  const notLogged = sentTo.filter(r => r.hubspot === 'failed')
  const subjectPreview = values && /\{\{\w+\}\}/.test(subject) ? fillSubject(subject, values).subject : null

  return (
    <dialog ref={dialog} aria-labelledby="compose-title" onCancel={e => { e.preventDefault(); close() }} style={{ width: 'calc(100% - 2rem)' }}
      className="max-h-[92vh] max-w-4xl overflow-hidden rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-black/30 backdrop:backdrop-blur-sm">
      <div className="flex max-h-[92vh] flex-col">
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-3">
          <h2 id="compose-title" className="flex items-center gap-2 font-semibold text-gray-900"><Mail className="h-4 w-4 text-gray-500" aria-hidden="true" />Send email</h2>
          <button type="button" disabled={!!busy} aria-label="Close" onClick={close} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-3">
          {!ctx ? (error ? <p role="alert" className="text-sm text-red-600">{error}</p> : <p className="text-sm text-gray-500">Loading…</p>) : <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs">
              <Mail className="w-4 h-4 text-gray-500 flex-shrink-0" aria-hidden="true" />
              {!gmail?.configured ? <span className="text-gray-600">Gmail sending isn&apos;t set up yet.</span>
                : gmail.connected && !reconnect ? <span className="text-gray-700 min-w-0 truncate">Sending from <span className="font-medium text-gray-900">{gmail.email}</span></span>
                : <>
                  <span className="text-gray-600">{reconnect ? 'Google no longer accepts your Gmail connection. Nothing was sent.' : 'Connect Gmail to send from your own account.'}</span>
                  {/* A plain link: the route redirects to Google's consent screen, then back to this page. */}
                  <a href={`/api/gmail/connect?return=${encodeURIComponent(pathname)}`} onClick={e => { if (dirty && !window.confirm('Leave this email? Your changes will be lost.')) e.preventDefault() }} className={`${primaryBtn} ml-auto`}>{reconnect ? 'Reconnect Gmail' : 'Connect Gmail'}</a>
                </>}
            </div>

            <label className="tracker-field">
              <span>Template</span>
              <Select value={templateId} onChange={e => pickTemplate(e.target.value)} disabled={!!busy} className={inputCls}>
                <option value="">Blank email</option>
                {ctx.templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </label>

            <fieldset className="tracker-field min-w-0" disabled={!!busy}>
              <legend className="mb-1">To</legend>
              {ctx.contacts.length === 0 ? <p className="text-xs text-gray-500">This account has no contacts yet. Add them in the contacts card first.</p> : (
                <div className="flex flex-wrap gap-1.5">
                  {ctx.contacts.map(c => {
                    const usable = !!c.email && singleEmail(c.email.trim())
                    return (
                      <label key={c.id} title={!c.email ? 'No email address' : usable ? undefined : 'This email address isn\'t valid. Fix it in the contacts card.'}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${usable ? 'border-gray-200 text-gray-800 cursor-pointer hover:bg-gray-50' : 'border-dashed border-gray-200 text-gray-500'}`}>
                        <input type="checkbox" disabled={!usable} checked={ticked.includes(c.id)} className="accent-blue-600"
                          onChange={e => setTicked(t => e.target.checked ? [...t, c.id] : t.filter(x => x !== c.id))} />
                        <span className="font-medium">{c.name}</span><span className="text-gray-500">{c.email ?? 'No email address'}</span>
                        {c.email && !usable && <span className="text-red-600">Email isn&apos;t valid</span>}
                      </label>
                    )
                  })}
                </div>
              )}
            </fieldset>

            <div className="tracker-field">
              <span id="compose-subject">Subject</span>
              <div className="flex gap-1.5">
                <input ref={subjectInput} value={subject} onChange={e => { setSubject(e.target.value); setTouched(true) }} maxLength={500} aria-labelledby="compose-subject" className={inputCls} />
                <FillInMenu onPick={insertSubjectFill} />
              </div>
              {subjectPreview !== null && (
                <p className="text-xs text-gray-600">{first ? `For ${first.name}: ` : 'Preview: '}
                  {subjectPreview.split(/(\{\{\w+\}\})/).map((part, i) => /^\{\{\w+\}\}$/.test(part) ? <span key={i} className="fill-in">{labelOf(part.slice(2, -2))}</span> : part)}
                </p>
              )}
            </div>

            <div className="tracker-field">
              <span>Message</span>
              <p className="text-xs text-gray-500">{first ? `Showing ${first.name}'s copy. Each ticked contact gets their own email with their name filled in.` : 'Tick a contact to see their copy.'} Amber fields have no value: type over or delete them.</p>
              <EmailEditor key={`${version}-${first?.id ?? ''}`} value={body} values={values} onChange={html => { setBody(html); setTouched(true) }} />
            </div>

            <div className="tracker-field">
              <span className={total > MAX ? 'text-red-600' : undefined}>Attachments{total > 0 && ` · ${fileSize(total)} of 25 MB`}</span>
              {(files.length > 0 || uploads.length > 0) && (
                <ul className="flex flex-wrap gap-1.5">
                  {[...files.map(f => ({ key: f.id, name: f.name, size: f.size, remove: () => setFiles(fs => fs.filter(x => x.id !== f.id)) })),
                    ...uploads.map(u => ({ key: u.path, name: u.name, size: u.size, remove: () => setUploads(us => us.filter(x => x.path !== u.path)) }))].map(f => (
                    <li key={f.key} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white pl-2.5 pr-1 py-0.5 text-xs text-gray-700">
                      <Paperclip className="w-3 h-3 text-gray-400" aria-hidden="true" />{f.name}<span className="text-gray-500">{fileSize(f.size)}</span>
                      <button type="button" onClick={() => { f.remove(); setTouched(true) }} disabled={!!busy} aria-label={`Remove ${f.name} from this email`} className="p-0.5 rounded text-gray-400 hover:text-red-600 disabled:opacity-40"><X className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
              )}
              <div>
                <button type="button" onClick={() => picker.current?.click()} disabled={!!busy} className={secondaryBtn}><Paperclip className="w-3.5 h-3.5" aria-hidden="true" />{busy === 'upload' ? 'Uploading…' : 'Add file'}</button>
                <input ref={picker} type="file" hidden onChange={e => { upload(e.target.files?.[0]); e.target.value = '' }} />
              </div>
            </div>
          </>}
        </div>

        <div className="shrink-0 space-y-2 border-t border-gray-100 px-5 py-3">
          {ctx && error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {sent && sent.results.length > 0 && (
            <div role="status" className="space-y-0.5 text-sm">
              {sentTo.length > 0 && <p className="text-green-700">Sent to {sentTo.map(r => nameOf(r.contactId)).join(', ')}.</p>}
              {failed.map(r => <p key={r.contactId} className="text-red-600">Not sent to {nameOf(r.contactId)}: {r.error}</p>)}
              {notLogged.length > 0 && <p className="text-amber-700">Not logged in HubSpot for {notLogged.map(r => nameOf(r.contactId)).join(', ')}.</p>}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={close} disabled={!!busy} className={secondaryBtn}>Close</button>
            <button type="button" onClick={send} disabled={!canSend} className={primaryBtn}><Send className="w-3.5 h-3.5" aria-hidden="true" />{busy === 'send' ? 'Sending…' : ticked.length > 1 ? `Send ${ticked.length} emails` : 'Send'}</button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
