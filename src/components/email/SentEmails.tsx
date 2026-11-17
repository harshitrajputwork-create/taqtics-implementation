'use client'

import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { ChevronDown, Paperclip } from 'lucide-react'
import { actionErrorMessage } from '@/lib/action-error'
import { sentEmailBodyAction } from '@/app/(app)/email-actions'
import type { SentEmail } from '@/lib/types'

/** The columns the account pages load; bodies stay on the server until a row is opened. */
export type SentEmailRow = Pick<SentEmail, 'id' | 'subject' | 'to_name' | 'to_email' | 'cc_emails' | 'gmail_thread_id' | 'sender_email' | 'attachment_names' | 'status' | 'error' | 'hubspot_status' | 'created_at' | 'sent_at'>
  & { sender: { full_name: string | null; email: string } | null }

const STATUS: Record<SentEmail['status'], { label: string; cls: string }> = {
  sent: { label: 'Sent', cls: 'bg-green-50 text-green-700' },
  sending: { label: 'Sending', cls: 'bg-amber-50 text-amber-800' },
  failed: { label: 'Not sent', cls: 'bg-red-50 text-red-700' },
}

/** The Emails tab: every email sent from this account, newest first; open one to read it. */
export default function SentEmails({ emails }: { emails: SentEmailRow[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const [bodies, setBodies] = useState<Record<string, string>>({})
  const [error, setError] = useState('')

  async function toggle(id: string) {
    setError('')
    if (open === id) return setOpen(null)
    setOpen(id)
    if (bodies[id] !== undefined) return
    try {
      const r = await sentEmailBodyAction(id)
      if ('error' in r) setError(r.error); else setBodies(b => ({ ...b, [id]: r.html }))
    } catch (e) { setError(actionErrorMessage(e, 'Could not load the email. Try again.')) }
  }

  if (!emails.length) return <p className="text-xs text-gray-400 text-center py-5">No emails sent from here yet.</p>
  return (
    <ul className="space-y-1.5">
      {emails.map(e => {
        const status = STATUS[e.status]
        return (
          <li key={e.id} className="rounded-lg border border-gray-100 bg-white">
            <button type="button" aria-expanded={open === e.id} onClick={() => toggle(e.id)} className="w-full text-left px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-gray-900">{e.subject}</span>
                <span className="text-gray-500">to {e.to_name ? `${e.to_name} <${e.to_email}>` : e.to_email}{e.cc_emails.length ? `, cc ${e.cc_emails.join(', ')}` : ''}</span>
                {e.gmail_thread_id && <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-700">Reply in thread</span>}
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${status.cls}`} title={e.error ?? undefined}>{status.label}</span>
                {e.hubspot_status === 'failed' && <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-800">Not logged in HubSpot</span>}
                <span className="ml-auto flex items-center gap-1 text-[11px] text-gray-500" suppressHydrationWarning>
                  {e.sender?.full_name ?? e.sender?.email ?? e.sender_email} · {format(parseISO(e.sent_at ?? e.created_at), 'd MMM yyyy, h:mm a')}
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open === e.id ? 'rotate-180' : ''}`} aria-hidden="true" />
                </span>
              </span>
            </button>
            {open === e.id && (
              <div className="border-t border-gray-100">
                {e.status === 'failed' && e.error && <p className="px-3 pt-2 text-xs text-red-600">{e.error}</p>}
                {e.attachment_names.length > 0 && <p className="px-3 pt-2 flex flex-wrap items-center gap-1.5 text-xs text-gray-600"><Paperclip className="w-3 h-3 text-gray-400" aria-hidden="true" />{e.attachment_names.join(', ')}</p>}
                {bodies[e.id] !== undefined
                  // Safe to render: the server sanitised this body and escaped every filled value before storing it.
                  ? <div className="email-body !min-h-0" dangerouslySetInnerHTML={{ __html: bodies[e.id] }} />
                  : error ? <p role="alert" className="px-3 py-2 text-xs text-red-600">{error}</p>
                  : <p className="px-3 py-2 text-xs text-gray-500">Loading…</p>}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
