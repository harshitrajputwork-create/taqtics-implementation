'use client'

import DateInput from '@/components/ui/DateInput'
import { useClientMutation } from './useClientMutation'
import { useState } from 'react'
import { LockKeyhole, CalendarClock, Trash2, FilePlus2, X, Loader2 } from 'lucide-react'
import { NotesIcon, TeamIcon, CompleteIcon } from '@/components/icons'
import MentionTextarea from '@/components/MentionTextarea'
import { addClientNoteAction, deleteClientNoteAction, toggleNoteDeadlineDoneAction } from './actions'
import { formatDate } from '@/lib/utils'
import type { ClientNoteEntry, Profile } from '@/lib/types'

type Mode = 'team' | 'personal'

function highlightMentions(text: string) {
  const parts = text.split(/(@[A-Za-z][\w' -]*)/g)
  return parts.map((part, i) =>
    part.startsWith('@')
      ? <span key={i} className="text-blue-600 font-medium">{part}</span>
      : <span key={i}>{part}</span>,
  )
}

function NoteRow({ note, clientId, currentUserId }: { note: ClientNoteEntry; clientId: string; currentUserId: string | null }) {
  const { isPending, error, start } = useClientMutation()
  const [confirmDel, setConfirmDel] = useState(false)
  const isOwn = note.author_id === currentUserId
  const overdue = note.deadline && !note.deadline_done && new Date(note.deadline + 'T00:00:00') < new Date(new Date().toDateString())

  function remove() {
    if (!confirmDel) { setConfirmDel(true); return }
    start(async () => { await deleteClientNoteAction(note.id, clientId) })
  }

  function toggleDone() {
    start(async () => { await toggleNoteDeadlineDoneAction(note.id, clientId, !note.deadline_done) })
  }

  return (
    <div id={`note-${note.id}`} className="px-4 py-3 group">
      {error && <p role="alert" className="text-xs text-red-600 mb-2">{error}</p>}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-gray-700">{note.author_name ?? 'Someone'}</span>
          <span className="text-[10px] text-gray-400">{formatDate(note.created_at)}</span>
        </div>
        {isOwn && (
          <button
            onClick={remove}
            disabled={isPending}
            title={confirmDel ? 'Click again to confirm' : 'Delete'}
            aria-label={confirmDel ? 'Confirm delete note' : 'Delete note'}
            className={`p-1 rounded-md transition-all ${confirmDel ? 'opacity-100 text-red-600 bg-red-50' : 'text-gray-300 hover:text-red-600 hover:bg-red-50'}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <p className="text-sm text-gray-700 mt-1 whitespace-pre-wrap leading-relaxed">{highlightMentions(note.content)}</p>
      {note.deadline && (
        <button
          onClick={isOwn ? toggleDone : undefined}
          aria-pressed={note.deadline_done}
          disabled={!isOwn || isPending}
          className={`flex items-center gap-1 mt-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border transition-colors ${
            note.deadline_done
              ? 'bg-green-50 text-green-700 border-green-200'
              : overdue
              ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-amber-50 text-amber-700 border-amber-200'
          } ${isOwn ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
        >
          {note.deadline_done ? <CompleteIcon className="w-3 h-3" /> : <CalendarClock className="w-3 h-3" />}
          {note.deadline_done ? 'Done' : overdue ? 'Overdue' : 'Due'} {formatDate(note.deadline)}
        </button>
      )}
    </div>
  )
}

interface Props {
  clientId: string
  currentUserId: string | null
  teamEntries: ClientNoteEntry[]
  personalEntries: ClientNoteEntry[]
  legacyTeamNote: string
  legacyPersonalNote: string
  members: Profile[]
  canEdit: boolean
  canWritePersonal: boolean
}

export default function ClientNotes({
  clientId, currentUserId, teamEntries, personalEntries, legacyTeamNote, legacyPersonalNote, members, canEdit, canWritePersonal,
}: Props) {
  const [mode, setMode] = useState<Mode>('team')
  type Draft = { content: string; mentionedIds: string[]; showDeadline: boolean; deadline: string }
  const emptyDraft: Draft = { content: '', mentionedIds: [], showDeadline: false, deadline: '' }
  const [drafts, setDrafts] = useState<Record<Mode, Draft>>({ team: { ...emptyDraft }, personal: { ...emptyDraft } })
  const { content, mentionedIds, showDeadline, deadline } = drafts[mode]
  const updateDraft = (patch: Partial<Draft>) => setDrafts((current) => ({ ...current, [mode]: { ...current[mode], ...patch } }))
  const setContent = (content: string) => updateDraft({ content })
  const setMentionedIds = (mentionedIds: string[]) => updateDraft({ mentionedIds })
  const setShowDeadline = (showDeadline: boolean) => updateDraft({ showDeadline })
  const setDeadline = (deadline: string) => updateDraft({ deadline })
  const { isPending, error, setError, start } = useClientMutation()

  const entries = mode === 'team' ? teamEntries : personalEntries
  const legacy = mode === 'team' ? legacyTeamNote : legacyPersonalNote
  const canPost = canEdit || (mode === 'personal' && canWritePersonal)

  function post() {
    if (!content.trim() || (showDeadline && !deadline) || isPending) return
    start(async () => {
      await addClientNoteAction(clientId, content, mode === 'personal', showDeadline ? deadline || null : null, mentionedIds)
      setContent('')
      setMentionedIds([])
      setShowDeadline(false)
      setDeadline('')
    })
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      {/* Header with toggle */}
      <div className="flex flex-wrap gap-3 items-center justify-between px-4 py-3 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-gray-800 flex items-center gap-2"><NotesIcon className="w-4 h-4 text-gray-500" />Notes</h3>
        <div className="flex items-center gap-0.5 bg-gray-100 rounded-lg p-0.5">
          <button
            aria-pressed={mode === 'team'}
            disabled={isPending}
            onClick={() => { setMode('team'); setError(null) }}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${mode === 'team' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            <TeamIcon className="w-3 h-3" /> Team
          </button>
          <button
            aria-pressed={mode === 'personal'}
            disabled={isPending}
            onClick={() => { setMode('personal'); setError(null) }}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${mode === 'personal' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            <LockKeyhole className="w-3 h-3" /> Personal
          </button>
        </div>
      </div>

      {mode === 'personal' && (
        <div className="flex items-center gap-1.5 mx-3 mt-3 px-2 py-1.5 bg-amber-50 border border-amber-100 rounded-lg">
          <LockKeyhole className="w-3 h-3 text-amber-500 flex-shrink-0" />
          <p className="text-xs text-amber-700">Personal notes are visible only to you.</p>
        </div>
      )}

      {/* Legacy single-note continuity */}
      {legacy && (
        <div className="mx-3 mt-3 px-3 py-2 bg-gray-50 border border-gray-100 rounded-lg">
          <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-0.5">Earlier note</p>
          <p className="text-xs text-gray-500 whitespace-pre-wrap">{legacy}</p>
        </div>
      )}

      {error && <p role="alert" className="text-xs text-red-600 px-4 py-3">{error}</p>}

      {/* Entries list */}
      <div className="divide-y divide-gray-50 max-h-80 overflow-y-auto">
        {entries.length === 0 && (
          <p className="text-xs text-gray-400 text-center py-5">No notes logged yet.</p>
        )}
        {entries.map((n) => (
          <NoteRow key={n.id} note={n} clientId={clientId} currentUserId={currentUserId} />
        ))}
      </div>

      {/* Composer */}
      {canPost && (
        <fieldset disabled={isPending} className="p-3 border-t border-gray-100 space-y-2 min-w-0">
          <label className="block text-xs font-medium text-gray-600">{mode === 'team' ? 'Team note' : 'Personal note'}
          <MentionTextarea
            value={content}
            onChange={setContent}
            members={members}
            mentionedIds={mentionedIds}
            onMentionedIdsChange={setMentionedIds}
            placeholder={mode === 'team' ? 'Log a note… type @ to tag someone' : 'Log a private note…'}
            rows={2}
            className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none placeholder-gray-400 bg-white"
          />

          </label>
          {showDeadline ? (
            <div className="flex items-center gap-2">
              <DateInput
                aria-label="Note deadline"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="text-xs border border-gray-200 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <button aria-label="Remove deadline" onClick={() => { setShowDeadline(false); setDeadline('') }} className="text-gray-300 hover:text-gray-500">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowDeadline(true)}
              className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600"
            >
              <CalendarClock className="w-3.5 h-3.5" /> Add deadline / reminder
            </button>
          )}

          <div className="flex justify-end">
            <button
              onClick={post}
              disabled={isPending || !content.trim() || (showDeadline && !deadline)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-900 text-white text-xs font-semibold rounded-lg hover:bg-gray-800 disabled:opacity-40 transition-colors"
            >
              {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FilePlus2 className="w-3.5 h-3.5" />}
              {isPending ? 'Posting…' : 'Post note'}
            </button>
          </div>
        </fieldset>
      )}
    </div>
  )
}
