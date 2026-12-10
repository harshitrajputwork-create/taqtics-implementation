'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, Link2, X } from 'lucide-react'
import { setSlackThreadAction } from '@/app/(app)/flag-actions'
import { SLACK_THREAD_HELP, parseSlackThread } from '@/lib/slack-thread'

/**
 * The account's Slack thread, shown in the notes header. With a thread linked, @mentions in the
 * notes are posted there and replies there come back as notes.
 */
export default function SlackThreadLink({ kind, accountId, url: initial, canEdit }: { kind: 'client' | 'trial'; accountId: string; url: string | null | undefined; canEdit: boolean }) {
  const router = useRouter()
  const [url, setUrl] = useState(initial ?? null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function save(link: string) {
    setError(null)
    if (link.trim() && !parseSlackThread(link)) { setError("That isn't a Slack message link. " + SLACK_THREAD_HELP); return }
    start(async () => {
      const r = await setSlackThreadAction(kind, accountId, link)
      if (r.error) { setError(r.error); return }
      setUrl(r.url ?? null); setEditing(false); setDraft(''); router.refresh()
    })
  }

  if (editing) return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs">
      <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(draft); if (e.key === 'Escape') setEditing(false) }}
        placeholder="Paste the Slack thread link" aria-label="Slack thread link" title={SLACK_THREAD_HELP}
        className="w-64 text-xs border border-gray-200 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-purple-500" />
      <button type="button" onClick={() => save(draft)} disabled={pending || !draft.trim()} className="px-2 py-1 rounded-lg bg-gray-900 text-white font-medium disabled:opacity-40">{pending ? 'Saving…' : 'Save'}</button>
      <button type="button" onClick={() => { setEditing(false); setError(null) }} className="px-2 py-1 rounded-lg text-gray-600 hover:bg-gray-100">Cancel</button>
      <span className="basis-full text-[11px] text-gray-500">{SLACK_THREAD_HELP}</span>
      {error && <span role="alert" className="basis-full text-[11px] text-red-600">{error}</span>}
    </span>
  )
  if (url) return (
    <span className="flex items-center gap-1 text-xs" title="@mentions in these notes are posted in this Slack thread, and replies there are added here">
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#4A154B]/5 text-[#4A154B] font-medium hover:bg-[#4A154B]/10"><ExternalLink className="w-3 h-3" aria-hidden="true" />Slack thread</a>
      {canEdit && <button type="button" onClick={() => { setDraft(url); setEditing(true) }} className="px-1.5 py-1 rounded text-gray-500 hover:bg-gray-100">Change</button>}
      {canEdit && <button type="button" onClick={() => { if (window.confirm('Unlink the Slack thread? Mentions go back to direct messages.')) save('') }} disabled={pending} aria-label="Unlink Slack thread" className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50" style={{ minHeight: 0 }}><X className="w-3 h-3" aria-hidden="true" /></button>}
    </span>
  )
  if (!canEdit) return null
  return (
    <button type="button" onClick={() => setEditing(true)} title="Link the account's Slack thread: mentions are posted there and replies come back as notes"
      className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-lg border border-dashed border-gray-300 text-gray-600 hover:bg-gray-50"><Link2 className="w-3 h-3" aria-hidden="true" />Link Slack thread</button>
  )
}
