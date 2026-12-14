'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { istDay, istTime, istToday } from '@/lib/ist'
import { CalendarClock, Flag, Send, Trash2 } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import MentionTextarea from '@/components/MentionTextarea'
import RichText from '@/components/RichText'
import { AttachScreenshotButton, NoteScreenshots, PendingScreenshots, useNoteScreenshots } from '@/components/notes/NoteScreenshots'
import SlackThreadLink from '@/components/notes/SlackThreadLink'
import HubspotLogs from '@/components/HubspotLogs'
import SentEmails, { type SentEmailRow } from '@/components/email/SentEmails'
import { CompleteIcon, NotesIcon } from '@/components/icons'
import { setAccountFlagAction } from '@/app/(app)/flag-actions'
import { NOTE_KINDS, NOTE_TEAMS, TRIAL_MILESTONES } from '@/lib/trials'
import { actionErrorMessage } from '@/lib/action-error'
import { formatDate, todayIso } from '@/lib/utils'
import { addTrialNoteAction, deleteTrialNoteAction, toggleTrialNoteDeadlineDoneAction } from '../actions'
import type { ClientNoteEntry, Profile, TrialMilestone } from '@/lib/types'
import { hubspotNoteLabel } from '@/lib/hubspot-format'

type Team = 'sales' | 'impl'
type Kind = 'note' | 'meeting' | 'call' | 'email'
type Entry = { type: 'note'; at: string; note: ClientNoteEntry } | { type: 'activity'; at: string; text: string; by: string | null }

const KIND_LABEL: Record<string, string> = { meeting: 'Meeting', call: 'Call', email: 'Email' }
const field = 'text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 bg-white'

function NoteRow({ note, currentUserId, flagged, canEdit, hubspotLinked, onDelete, onToggleDeadline, onResolve, busy }: {
  note: ClientNoteEntry; currentUserId: string; flagged: boolean; canEdit: boolean; busy: boolean; hubspotLinked: boolean
  onDelete: () => void; onToggleDeadline: (done: boolean) => void; onResolve: () => void
}) {
  const [confirmDel, setConfirmDel] = useState(false)
  const isOwn = note.author_id === currentUserId
  const overdue = note.deadline && !note.deadline_done && note.deadline < todayIso()
  const openBlocker = note.is_blocker && !note.blocker_resolved_at && flagged
  return (
    <div id={`note-${note.id}`} className="group flex gap-3 py-2.5">
      <span suppressHydrationWarning className="w-11 shrink-0 text-xs text-gray-400 pt-0.5">{istTime(note.created_at)}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-sm font-semibold text-gray-900">{note.author_name ?? 'Someone'}</span>
          {note.note_team && <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">{note.note_team === 'sales' ? 'Sales' : 'IMPL'}</span>}
          {note.note_kind && KIND_LABEL[note.note_kind] && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">{KIND_LABEL[note.note_kind]}</span>}
          {note.slack_message && <a href={note.slack_url ?? undefined} target="_blank" rel="noreferrer" title="Replied in the Slack thread" style={{ minHeight: 0 }} className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#4A154B]/10 text-[#4A154B]">Slack</a>}
          {note.spoke_with && <span className="text-xs text-gray-500">with {note.spoke_with}</span>}
          {note.is_blocker && <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded ${openBlocker ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-500'}`}><Flag className="w-3 h-3" aria-hidden="true" />{openBlocker ? 'Blocker' : 'Blocker resolved'}</span>}
          {note.deadline && (
            <button type="button" onClick={() => isOwn && onToggleDeadline(!note.deadline_done)} disabled={!isOwn || busy} aria-pressed={note.deadline_done}
              aria-label={`${note.deadline_done ? 'Mark not done' : 'Mark done'}: follow up ${formatDate(note.deadline)}`}
              className={`inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded ${note.deadline_done ? 'bg-green-50 text-green-700' : overdue ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'} ${isOwn ? 'hover:opacity-80' : 'cursor-default'}`}>
              {note.deadline_done ? <CompleteIcon className="w-3 h-3" aria-hidden="true" /> : <CalendarClock className="w-3 h-3" aria-hidden="true" />}
              {note.deadline_done ? 'Followed up' : 'Follow up'} {format(parseISO(note.deadline), 'd MMM')}
            </button>
          )}
          <span className="ml-auto flex items-center gap-1">
            {hubspotLinked && !note.is_personal && <span className="text-[11px] text-gray-400" suppressHydrationWarning>{hubspotNoteLabel(note)}</span>}
            {openBlocker && canEdit && <button type="button" onClick={onResolve} disabled={busy} className="text-[11px] font-medium text-red-700 border border-red-200 rounded px-2 py-0.5 hover:bg-red-50">Resolve blocker</button>}
            {isOwn && (
              <button type="button" onClick={() => { if (!confirmDel) { setConfirmDel(true); return } onDelete() }} onBlur={() => setConfirmDel(false)}
                aria-label={confirmDel ? 'Confirm delete note' : 'Delete note'} title={confirmDel ? 'Click again to confirm' : 'Delete'}
                className={`p-1 rounded-md transition-all sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 ${confirmDel ? 'sm:opacity-100 text-red-600 bg-red-50' : 'text-gray-300 hover:text-red-600 hover:bg-red-50'}`}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </span>
        </div>
        {note.content && <RichText text={note.content} mentionClassName="text-purple-700" className={`text-sm mt-0.5 leading-relaxed ${openBlocker ? 'text-red-800' : 'text-gray-700'}`} />}
        <NoteScreenshots noteId={note.id} paths={note.image_paths} />
      </div>
    </div>
  )
}

/** Sales and implementation notes on the trial, newest first, grouped by day. */
export default function TrialNotes({ trialId, trialName, slackThreadUrl, showHubspot, hubspotLinked, emails, notes: initial, members, currentUserId, canEdit, flagged, milestones }: {
  trialId: string
  trialName: string
  /** The trial's Slack thread link, if one is linked. */
  slackThreadUrl?: string | null
  showHubspot: boolean
  hubspotLinked: boolean
  /** Sent emails; left out for visitors, who get no Emails tab. */
  emails?: SentEmailRow[]
  notes: ClientNoteEntry[]
  members: Profile[]
  currentUserId: string
  canEdit: boolean
  flagged: boolean
  milestones: TrialMilestone[] | undefined
}) {
  const router = useRouter()
  const [notes, setNotes] = useState(initial)
  useEffect(() => { setNotes(initial) }, [initial])
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'all' | Team | 'emails' | 'hubspot'>('all')
  const [hubspotCount, setHubspotCount] = useState<number | null>(null)
  const [showActivity, setShowActivity] = useState(false)
  const [content, setContent] = useState('')
  const [mentionedIds, setMentionedIds] = useState<string[]>([])
  const [team, setTeam] = useState<Team>('impl')
  const [kind, setKind] = useState<Kind>('note')
  const [spokeWith, setSpokeWith] = useState('')
  const [followUp, setFollowUp] = useState('')
  const [blocker, setBlocker] = useState(false)
  const shots = useNoteScreenshots('trial', trialId)

  const counts = { all: notes.length, sales: notes.filter(n => n.note_team === 'sales').length, impl: notes.filter(n => n.note_team === 'impl').length }
  const groups = useMemo(() => {
    const entries: Entry[] = notes.filter(n => tab === 'all' || n.note_team === tab).map(note => ({ type: 'note' as const, at: note.created_at, note }))
    if (showActivity) for (const m of milestones ?? []) {
      const label = TRIAL_MILESTONES.find(x => x.key === m.milestone)?.label ?? m.milestone
      entries.push({ type: 'activity', at: `${m.done_on}T00:00:00`, text: `Ticked: ${label}`, by: m.done_by_name })
    }
    entries.sort((a, b) => b.at.localeCompare(a.at))
    const byDay = new Map<string, Entry[]>()
    for (const e of entries) { const day = e.type === 'note' ? istDay(e.at) : e.at.slice(0, 10); byDay.set(day, [...(byDay.get(day) ?? []), e]) }
    return [...byDay.entries()]
  }, [notes, tab, showActivity, milestones])

  const canPost = !pending && !shots.uploading && (!!content.trim() || (shots.paths.length > 0 && !blocker))
  function post() {
    if (!canPost) return
    setError(null)
    start(async () => {
      try {
        await addTrialNoteAction(trialId, content, followUp || null, mentionedIds, spokeWith || null, { team, kind, blocker, images: shots.paths })
        setContent(''); setMentionedIds([]); setSpokeWith(''); setFollowUp(''); setBlocker(false); shots.clear()
        router.refresh()
        // The copy to HubSpot finishes after this response; look again so the label catches up.
        if (hubspotLinked) setTimeout(() => router.refresh(), 6000)
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not post the note.')) }
    })
  }
  function remove(id: string) {
    start(async () => {
      try { const r = await deleteTrialNoteAction(id, trialId); setNotes(prev => prev.filter(n => n.id !== id)); if (r?.hubspotWarning) setError(r.hubspotWarning) }
      catch (reason) { setError(actionErrorMessage(reason, 'Could not delete the note.')) }
    })
  }
  function toggleDeadline(id: string, done: boolean) {
    const previous = notes
    setNotes(prev => prev.map(n => n.id === id ? { ...n, deadline_done: done } : n))
    start(async () => {
      try { await toggleTrialNoteDeadlineDoneAction(id, trialId, done) }
      catch (reason) { setNotes(previous); setError(actionErrorMessage(reason, 'Could not update the follow-up.')) }
    })
  }
  function resolve() {
    start(async () => {
      const result = await setAccountFlagAction('trial', trialId, false, null)
      if (result.error) setError(result.error)
      else router.refresh()
    })
  }

  return (
    <div id="notes" className="bg-white border border-gray-200 rounded-xl overflow-hidden scroll-mt-24">
      <div className="flex items-center gap-3 flex-wrap px-4 py-3 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2"><NotesIcon aria-hidden="true" className="w-4 h-4 text-gray-400" />Notes</h3>
        <div className="flex rounded-lg bg-gray-100 p-0.5" role="tablist" aria-label="Which notes">
          {(([['all', 'All notes'], ['sales', 'Sales notes'], ['impl', 'IMPL notes']] as const) as readonly (readonly ['all' | Team | 'emails' | 'hubspot', string])[]).concat(emails ? [['emails', 'Emails']] : [], showHubspot ? [['hubspot', 'HubSpot logs']] : []).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className={`px-2.5 py-1 text-xs rounded-md ${tab === key ? 'bg-white text-gray-900 font-semibold shadow-sm' : 'text-gray-600'}`}>{label} <span className="text-gray-400">{key === 'hubspot' ? hubspotCount ?? '—' : key === 'emails' ? emails?.length : counts[key as 'all' | Team]}</span></button>
          ))}
        </div>
        <span className="text-[11px] text-gray-400">latest first</span>
        {showHubspot && <SlackThreadLink kind="trial" accountId={trialId} url={slackThreadUrl} canEdit={canEdit} />}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-gray-600"><input type="checkbox" checked={showActivity} onChange={e => setShowActivity(e.target.checked)} className="accent-purple-600" />Milestone activity</label>
      </div>

      {canEdit && tab !== 'hubspot' && tab !== 'emails' && (
        <fieldset disabled={pending} className="px-4 py-3 border-b border-gray-100 space-y-2 min-w-0" {...shots.boxHandlers}>
          <MentionTextarea value={content} onChange={setContent} members={members} mentionedIds={mentionedIds} onMentionedIdsChange={setMentionedIds}
            placeholder="Log a note, call, meeting or email… type @ to tag someone" rows={3}
            className={`w-full text-sm border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 resize-y placeholder-gray-400 bg-white ${blocker ? 'border-red-300 focus:ring-red-400' : 'border-gray-200 focus:ring-purple-500'}`} />
          <PendingScreenshots shots={shots.shots} onRemove={shots.remove} />
          {shots.error && <p role="alert" className="text-xs text-red-600">{shots.error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Whose note" value={team} onChange={e => setTeam(e.target.value as Team)} className={field}>{NOTE_TEAMS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</Select>
            <Select aria-label="Note type" value={kind} onChange={e => setKind(e.target.value as Kind)} className={field}>{NOTE_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</Select>
            <input aria-label="Client contact" value={spokeWith} onChange={e => setSpokeWith(e.target.value)} placeholder="Client contact" className={`${field} w-40`} />
            <label className="flex items-center gap-1.5 text-xs text-gray-500">Follow up<DateInput aria-label="Follow-up date" value={followUp} min={todayIso()} onChange={e => setFollowUp(e.target.value)} className={field} /></label>
            <AttachScreenshotButton onFiles={shots.add} />
            <span className="ml-auto flex items-center gap-2">
              <button type="button" aria-pressed={blocker} onClick={() => setBlocker(!blocker)} title="Post this as a blocker: it raises the red flag on the trial"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border ${blocker ? 'bg-red-600 border-red-600 text-white' : 'border-red-200 text-red-700 hover:bg-red-50'}`}><Flag className="w-3.5 h-3.5" aria-hidden="true" />Blocker</button>
              <button type="button" onClick={post} disabled={!canPost} title={shots.uploading ? 'Waiting for the screenshots to upload' : undefined}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-white text-xs font-semibold rounded-lg disabled:opacity-40 ${blocker ? 'bg-red-600 hover:bg-red-700' : 'bg-purple-600 hover:bg-purple-700'}`}><Send className="w-3.5 h-3.5" aria-hidden="true" />{pending ? 'Posting…' : shots.uploading ? 'Uploading…' : blocker ? 'Post as blocker' : 'Post note'}</button>
            </span>
          </div>
        </fieldset>
      )}
      {error && <p role="alert" className="text-xs text-red-600 px-4 pt-2">{error}</p>}

      <div className="px-4 py-2 max-h-[36rem] overflow-y-auto">
        {tab === 'hubspot' && showHubspot && <HubspotLogs kind="trial" accountId={trialId} accountName={trialName} accent="purple" hubspotLinked={hubspotLinked} onCount={setHubspotCount} />}
        {tab === 'emails' && emails && <SentEmails emails={emails} />}
        {tab !== 'hubspot' && tab !== 'emails' && groups.length === 0 && <p className="text-xs text-gray-400 text-center py-5">{tab === 'all' ? 'No notes logged yet.' : `No ${tab === 'sales' ? 'sales' : 'IMPL'} notes yet.`}</p>}
        {tab !== 'hubspot' && tab !== 'emails' && groups.map(([day, entries]) => (
          <section key={day} className="pt-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-100 pb-1">{day === istToday() ? 'Today · ' : ''}{format(parseISO(day), 'EEE, d MMM yyyy')}</p>
            {entries.map(e => e.type === 'note'
              ? <NoteRow key={e.note.id} note={e.note} currentUserId={currentUserId} flagged={flagged} canEdit={canEdit} busy={pending} hubspotLinked={hubspotLinked} onDelete={() => remove(e.note.id)} onToggleDeadline={done => toggleDeadline(e.note.id, done)} onResolve={resolve} />
              : <p key={`${e.text}-${e.at}`} className="flex gap-3 py-1.5 text-xs text-gray-500"><span className="w-11 shrink-0" />{e.text}{e.by ? ` · ${e.by}` : ''}</p>)}
          </section>
        ))}
      </div>
    </div>
  )
}
