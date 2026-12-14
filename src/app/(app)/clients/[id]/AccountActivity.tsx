'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { istDateTime, istMonth } from '@/lib/ist'
import { CalendarClock, Flag, Lock, Send, Trash2 } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import MentionTextarea from '@/components/MentionTextarea'
import RichText from '@/components/RichText'
import { AttachScreenshotButton, NoteScreenshots, PendingScreenshots, useNoteScreenshots } from '@/components/notes/NoteScreenshots'
import SlackThreadLink from '@/components/notes/SlackThreadLink'
import HubspotLogs from '@/components/HubspotLogs'
import SentEmails, { type SentEmailRow } from '@/components/email/SentEmails'
import { hubspotNoteLabel } from '@/lib/hubspot-format'
import { CompleteIcon } from '@/components/icons'
import { setAccountFlagAction } from '@/app/(app)/flag-actions'
import { NOTE_KINDS, NOTE_TEAMS } from '@/lib/trials'
import { formatShort } from '@/lib/implementations'
import { actionErrorMessage } from '@/lib/action-error'
import { formatDate, todayIso } from '@/lib/utils'
import { addClientNoteAction, deleteClientNoteAction, toggleNoteDeadlineDoneAction } from './actions'
import type { ClientDateChange, ClientNoteEntry, Profile } from '@/lib/types'

type Tab = 'all' | 'sales' | 'impl' | 'inputs' | 'deviations' | 'changes' | 'private' | 'emails' | 'hubspot'
type Team = 'sales' | 'impl'
type Kind = 'note' | 'meeting' | 'call' | 'email'
const KIND_LABEL: Record<string, string> = { note: 'Note', meeting: 'Meeting', call: 'Call', email: 'Email' }
const FIELD_LABEL: Record<string, string> = { go_live: 'Go-live date', start: 'Actual start', tentative_start: 'Tentative start', onboarding_period: 'Onboarding period' }
const field = 'text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'

function NoteCard({ note, currentUserId, flagged, canResolve, busy, hubspotLinked, onDelete, onToggle, onResolve }: {
  note: ClientNoteEntry; currentUserId: string | null; flagged: boolean; canResolve: boolean; busy: boolean; hubspotLinked: boolean
  onDelete: () => void; onToggle: (done: boolean) => void; onResolve: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  const own = note.author_id === currentUserId
  const openBlocker = note.is_blocker && !note.blocker_resolved_at && flagged
  const overdue = note.deadline && !note.deadline_done && note.deadline < todayIso()
  return (
    <div id={`note-${note.id}`} className={`group rounded-lg border px-3 py-2 ${openBlocker ? 'border-red-200 bg-red-50/60' : 'border-gray-100 bg-white'}`}>
      <div className="flex items-center gap-1.5 flex-wrap text-xs">
        <span className="font-semibold text-gray-900">{note.is_blocker ? 'Blocker' : KIND_LABEL[note.note_kind ?? 'note'] ?? 'Note'}</span>
        <span className="text-gray-500">by {note.author_name ?? 'Someone'}{note.note_team ? ` · ${note.note_team === 'sales' ? 'Sales' : 'IMPL'}` : note.is_personal ? ' · Private' : ''}</span>
        {note.slack_message && <a href={note.slack_url ?? undefined} target="_blank" rel="noreferrer" title="Replied in the Slack thread" style={{ minHeight: 0 }} className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#4A154B]/10 text-[#4A154B]">Slack</a>}
        {note.spoke_with && <span className="text-gray-500">with {note.spoke_with}</span>}
        {note.is_blocker && !openBlocker && <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 text-[10px]">Resolved</span>}
        {note.deadline && (
          <button type="button" disabled={!own || busy} onClick={() => own && onToggle(!note.deadline_done)} aria-pressed={note.deadline_done}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${note.deadline_done ? 'bg-green-50 text-green-700' : overdue ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
            {note.deadline_done ? <CompleteIcon className="w-3 h-3" aria-hidden="true" /> : <CalendarClock className="w-3 h-3" aria-hidden="true" />}{note.deadline_done ? 'Followed up' : 'Follow up'} {formatShort(note.deadline)}
          </button>
        )}
        <span className="ml-auto flex items-center gap-1 text-[11px] text-gray-400" suppressHydrationWarning>
          {hubspotLinked && !note.is_personal && <span suppressHydrationWarning>{hubspotNoteLabel(note)}</span>}
          {istDateTime(note.created_at)}
          {openBlocker && canResolve && <button type="button" onClick={onResolve} disabled={busy} className="ml-1 px-2 py-0.5 text-[11px] font-medium text-red-700 border border-red-200 rounded hover:bg-red-50">Resolve blocker</button>}
          {own && <button type="button" onClick={() => { if (!confirm) { setConfirm(true); return } onDelete() }} onBlur={() => setConfirm(false)} aria-label={confirm ? 'Confirm delete note' : 'Delete note'} title={confirm ? 'Click again to confirm' : 'Delete'} className={`p-0.5 rounded sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 ${confirm ? 'sm:opacity-100 text-red-600' : 'text-gray-300 hover:text-red-600'}`}><Trash2 className="w-3.5 h-3.5" /></button>}
        </span>
      </div>
      {note.content && <RichText text={note.content} className={`text-sm mt-0.5 leading-relaxed ${openBlocker ? 'text-red-800' : 'text-gray-700'}`} />}
      <NoteScreenshots noteId={note.id} paths={note.image_paths} />
    </div>
  )
}

/** Notes, client inputs, deviations, changes and private notes for one account, in tabs. */
export default function AccountActivity({ clientId, clientName, slackThreadUrl, showHubspot, hubspotLinked, emails, notes: initial, dateChanges, members, currentUserId, canEdit, canWrite, flagged, inputs, inputsCount, deviations, deviationsCount, activity }: {
  clientId: string
  clientName: string
  /** The account's Slack thread link, if one is linked. */
  slackThreadUrl?: string | null
  showHubspot: boolean
  hubspotLinked: boolean
  /** Sent emails; left out for visitors, who get no Emails tab. */
  emails?: SentEmailRow[]
  notes: ClientNoteEntry[]
  dateChanges: ClientDateChange[]
  members: Profile[]
  currentUserId: string | null
  canEdit: boolean
  canWrite: boolean
  flagged: boolean
  inputs?: React.ReactNode
  inputsCount?: string
  deviations: React.ReactNode
  deviationsCount: number
  activity: React.ReactNode
}) {
  const router = useRouter()
  const [notes, setNotes] = useState(initial)
  useEffect(() => { setNotes(initial) }, [initial])
  const [tab, setTab] = useState<Tab>('all')
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [mentionedIds, setMentionedIds] = useState<string[]>([])
  const [team, setTeam] = useState<Team>('impl')
  const [kind, setKind] = useState<Kind>('note')
  const [spokeWith, setSpokeWith] = useState('')
  const [followUp, setFollowUp] = useState('')
  const [blocker, setBlocker] = useState(false)
  const shots = useNoteScreenshots('client', clientId)
  const [hubspotCount, setHubspotCount] = useState<number | null>(null)

  const team_ = notes.filter(n => !n.is_personal)
  const mine = notes.filter(n => n.is_personal && n.author_id === currentUserId)
  const pinned = flagged ? team_.find(n => n.is_blocker && !n.blocker_resolved_at) : undefined
  const tabs: { key: Tab; label: string; count: string | number }[] = [
    { key: 'all', label: 'All activity', count: team_.length },
    { key: 'sales', label: 'Sales notes', count: team_.filter(n => n.note_team === 'sales').length },
    { key: 'impl', label: 'IMPL notes', count: team_.filter(n => n.note_team === 'impl').length },
    { key: 'inputs', label: 'Client inputs', count: inputsCount ?? '—' },
    { key: 'deviations', label: 'Deviations', count: deviationsCount },
    { key: 'changes', label: 'Change log', count: dateChanges.length },
    { key: 'private', label: 'Private notes', count: mine.length },
    ...(emails ? [{ key: 'emails' as const, label: 'Emails', count: emails.length }] : []),
    ...(showHubspot ? [{ key: 'hubspot' as const, label: 'HubSpot logs', count: hubspotCount ?? '—' }] : []),
  ]
  const shown = tab === 'private' ? mine : tab === 'sales' || tab === 'impl' ? team_.filter(n => n.note_team === tab) : team_
  const byMonth = useMemo(() => {
    const groups = new Map<string, ClientNoteEntry[]>()
    for (const n of shown.filter(n => n.id !== pinned?.id)) { const key = istMonth(n.created_at); groups.set(key, [...(groups.get(key) ?? []), n]) }
    return [...groups.entries()]
  }, [shown, pinned])

  const canPost = !pending && !shots.uploading && (!!content.trim() || (shots.paths.length > 0 && !blocker))
  function post() {
    if (!canPost) return
    const personal = tab === 'private'
    setError(null)
    start(async () => {
      try {
        await addClientNoteAction(clientId, content, personal, followUp || null, mentionedIds, personal ? { kind } : { team: tab === 'sales' || tab === 'impl' ? tab : team, kind, spokeWith, blocker, images: shots.paths })
        setContent(''); setMentionedIds([]); setSpokeWith(''); setFollowUp(''); setBlocker(false); shots.clear()
        router.refresh()
        // The copy to HubSpot finishes after this response; look again so the label catches up.
        if (hubspotLinked && !personal) setTimeout(() => router.refresh(), 6000)
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not post the note.')) }
    })
  }
  function remove(id: string) {
    start(async () => {
      try { const r = await deleteClientNoteAction(id, clientId); setNotes(prev => prev.filter(n => n.id !== id)); if (r?.hubspotWarning) setError(r.hubspotWarning) }
      catch (reason) { setError(actionErrorMessage(reason, 'Could not delete the note.')) }
    })
  }
  function toggle(id: string, done: boolean) {
    const previous = notes
    setNotes(prev => prev.map(n => n.id === id ? { ...n, deadline_done: done } : n))
    start(async () => {
      try { await toggleNoteDeadlineDoneAction(id, clientId, done) }
      catch (reason) { setNotes(previous); setError(actionErrorMessage(reason, 'Could not update the follow-up.')) }
    })
  }
  function resolve() {
    start(async () => { const r = await setAccountFlagAction('client', clientId, false, null); if (r.error) setError(r.error); else router.refresh() })
  }
  const isNotes = tab === 'all' || tab === 'sales' || tab === 'impl' || tab === 'private'

  return (
    <div id="notes" className="bg-white border border-gray-200 rounded-xl overflow-hidden scroll-mt-24" data-tour="client-notes">
      <div className="flex flex-wrap gap-x-1 border-b border-gray-100 px-2" role="tablist" aria-label="Account activity">
        {tabs.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-1 px-2.5 py-2 text-xs border-b-2 -mb-px ${tab === t.key ? 'border-blue-600 text-gray-900 font-semibold' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
            {t.key === 'private' && <Lock className="w-3 h-3" aria-hidden="true" />}{t.label} <span className="text-gray-400">{t.count}</span>
          </button>
        ))}
        {showHubspot && <span className="ml-auto self-center py-1"><SlackThreadLink kind="client" accountId={clientId} url={slackThreadUrl} canEdit={canWrite} /></span>}
      </div>

      {isNotes && canWrite && (
        <fieldset disabled={pending} className="px-3 py-2.5 border-b border-gray-100 space-y-2 min-w-0" {...shots.boxHandlers}>
          <MentionTextarea value={content} onChange={setContent} members={tab === 'private' ? [] : members} mentionedIds={mentionedIds} onMentionedIdsChange={setMentionedIds} rows={2}
            placeholder={tab === 'private' ? 'A private note only you can see…' : 'Log a note, call, meeting or email… type @ to tag someone'}
            className={`w-full text-sm border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 resize-y placeholder-gray-400 bg-white ${blocker ? 'border-red-300 focus:ring-red-400' : 'border-gray-200 focus:ring-blue-500'}`} />
          <PendingScreenshots shots={shots.shots} onRemove={shots.remove} />
          {shots.error && <p role="alert" className="text-xs text-red-600">{shots.error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {tab === 'all' && <Select aria-label="Whose note" value={team} onChange={e => setTeam(e.target.value as Team)} className={field}>{NOTE_TEAMS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</Select>}
            <Select aria-label="Note type" value={kind} onChange={e => setKind(e.target.value as Kind)} className={field}>{NOTE_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</Select>
            {tab !== 'private' && <input aria-label="Client contact" value={spokeWith} onChange={e => setSpokeWith(e.target.value)} placeholder="Client contact" className={`${field} w-36`} />}
            <label className="flex items-center gap-1.5 text-xs text-gray-500">Follow up<DateInput aria-label="Follow-up date" value={followUp} min={todayIso()} onChange={e => setFollowUp(e.target.value)} className={field} /></label>
            <AttachScreenshotButton onFiles={shots.add} />
            <span className="ml-auto flex items-center gap-2">
              {tab !== 'private' && <button type="button" aria-pressed={blocker} onClick={() => setBlocker(!blocker)} title="Post as a blocker: it raises the red flag on the account" className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border ${blocker ? 'bg-red-600 border-red-600 text-white' : 'border-red-200 text-red-700 hover:bg-red-50'}`}><Flag className="w-3.5 h-3.5" aria-hidden="true" />Blocker</button>}
              <button type="button" onClick={post} disabled={!canPost} title={shots.uploading ? 'Waiting for the screenshots to upload' : undefined} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-white text-xs font-semibold rounded-lg disabled:opacity-40 ${blocker ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'}`}><Send className="w-3.5 h-3.5" aria-hidden="true" />{pending ? 'Posting…' : shots.uploading ? 'Uploading…' : blocker ? 'Post as blocker' : 'Post'}</button>
            </span>
          </div>
        </fieldset>
      )}
      {error && <p role="alert" className="text-xs text-red-600 px-4 pt-2">{error}</p>}

      <div className="px-3 py-2 max-h-[34rem] overflow-y-auto space-y-2">
        {isNotes && (
          <>
            {pinned && tab !== 'private' && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-red-600 mb-1 flex items-center gap-1"><Flag className="w-3 h-3" aria-hidden="true" />Pinned blocker</p>
                <NoteCard note={pinned} currentUserId={currentUserId} flagged={flagged} canResolve={canWrite} busy={pending} hubspotLinked={hubspotLinked} onDelete={() => remove(pinned.id)} onToggle={d => toggle(pinned.id, d)} onResolve={resolve} />
              </div>
            )}
            {byMonth.length === 0 && !pinned && <p className="text-xs text-gray-400 text-center py-5">Nothing logged yet.</p>}
            {byMonth.map(([month, items]) => (
              <section key={month} className="space-y-1.5">
                <p className="text-xs font-semibold text-gray-700 pt-1">{format(parseISO(`${month}-01`), 'MMMM yyyy')}</p>
                {items.map(n => <NoteCard key={n.id} note={n} currentUserId={currentUserId} flagged={flagged} canResolve={canWrite} busy={pending} hubspotLinked={hubspotLinked} onDelete={() => remove(n.id)} onToggle={d => toggle(n.id, d)} onResolve={resolve} />)}
              </section>
            ))}
          </>
        )}
        {tab === 'emails' && emails && <SentEmails emails={emails} />}
        {tab === 'hubspot' && showHubspot && <HubspotLogs kind="client" accountId={clientId} accountName={clientName} accent="blue" hubspotLinked={hubspotLinked} onCount={setHubspotCount} />}
        {tab === 'inputs' && (inputs ?? <p className="text-xs text-gray-400 text-center py-5">No client inputs yet.</p>)}
        {tab === 'deviations' && deviations}
        {tab === 'changes' && (
          <div className="space-y-3">
            {dateChanges.length > 0 && (
              <ul className="space-y-1.5">
                {dateChanges.map(c => (
                  <li key={c.id} className="rounded-lg border border-gray-100 px-3 py-2 text-xs">
                    <p><span className="font-semibold text-gray-900">{FIELD_LABEL[c.field]}</span> <span className="text-gray-600">{c.field === 'onboarding_period' ? `${c.old_value ?? '—'} → ${c.new_value ?? '—'} days` : `${c.old_value ? formatShort(c.old_value) : '—'} → ${c.new_value ? formatShort(c.new_value) : '—'}`}</span></p>
                    <p className="text-gray-700">{c.reason}</p>
                    <p className="text-[11px] text-gray-400">{c.changed_by_name ?? 'Someone'} · {formatDate(c.changed_at)}</p>
                  </li>
                ))}
              </ul>
            )}
            {activity}
          </div>
        )}
      </div>
    </div>
  )
}
