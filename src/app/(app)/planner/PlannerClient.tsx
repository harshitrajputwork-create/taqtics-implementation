'use client'

import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { actionErrorMessage } from '@/lib/action-error'

import { useState, useTransition, useMemo, useEffect } from 'react'
import Link from 'next/link'
import { ListPlus, Trash2, Check, ArrowUpDown, Flag, CalendarClock, X, SquarePen, ArrowUpRight, Save, Layers, Search } from 'lucide-react'
import { PlannerIcon, NotesIcon, TeamIcon } from '@/components/icons'
import { addPlannerTaskAction, updatePlannerTaskAction, togglePlannerTaskAction, deletePlannerTaskAction } from './actions'
import { toggleNoteDeadlineDoneAction } from '../clients/[id]/actions'
import { toggleTrialNoteDeadlineDoneAction } from '../trial/actions'
import { formatDate, daysSince } from '@/lib/utils'
import { resolveAccount, type ClientOption } from '@/lib/planner-utils'
import type { PlannerTask, TaskPriority } from '@/lib/types'

const PRIORITIES: TaskPriority[] = ['Urgent', 'High', 'Medium', 'Low']
const PRIORITY_RANK: Record<TaskPriority, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3 }
const PRIORITY_COLOR: Record<TaskPriority, string> = {
  Urgent: 'bg-red-100 text-red-700 border-red-200',
  High:   'bg-orange-100 text-orange-700 border-orange-200',
  Medium: 'bg-amber-100 text-amber-700 border-amber-200',
  Low:    'bg-gray-100 text-gray-600 border-gray-200',
}

interface NoteDeadline {
  id: string
  clientId: string | null
  trialAccountId: string | null
  clientName: string
  content: string
  deadline: string
  deadline_done: boolean
}

interface LatestUpdate {
  id: string
  clientId: string | null
  trialAccountId: string | null
  clientName: string
  content: string
  authorName: string
  createdAt: string
  isPersonal: boolean
}

interface Props {
  initialTasks: PlannerTask[]
  clients: ClientOption[]
  trials: ClientOption[]
  noteDeadlines: NoteDeadline[]
  latestUpdates: LatestUpdate[]
  teamSuggestions: string[]
  personSuggestions: string[]
  accountSuggestions: string[]
}

function entityLink(clientId: string | null, trialAccountId: string | null, noteId: string): string {
  if (clientId) return `/clients/${clientId}?tab=notes#note-${noteId}`
  if (trialAccountId) return `/trial/${trialAccountId}#note-${noteId}`
  return '#'
}

const inputCls = 'text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'

function relativeDay(dateStr: string): string {
  const d = daysSince(dateStr)
  if (d === null) return ''
  if (d <= 0) return 'Today'
  if (d === 1) return 'Yesterday'
  if (d < 30) return `${d}d ago`
  return formatDate(dateStr)
}

export default function PlannerClient({
  initialTasks, clients, trials, noteDeadlines: initialNoteDeadlines, latestUpdates, teamSuggestions, personSuggestions, accountSuggestions,
}: Props) {
  const [teamOnly, setTeamOnly] = useState(false)
  const [tasks, setTasks] = useState(initialTasks)
  const [noteDeadlines, setNoteDeadlines] = useState(initialNoteDeadlines)
  const [sortMode, setSortMode] = useState<'manual' | 'deadline' | 'priority'>('manual')
  const [showDone, setShowDone] = useState(false)
  const [taskQuery, setTaskQuery] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const [isPending, start] = useTransition()
  useEffect(() => { setTasks(initialTasks) }, [initialTasks])
  useEffect(() => { setNoteDeadlines(initialNoteDeadlines) }, [initialNoteDeadlines])

  // Quick-add form
  const [team, setTeam] = useState('')
  const [person, setPerson] = useState('')
  const [account, setAccount] = useState('')
  const [priority, setPriority] = useState<TaskPriority>('Medium')
  const [deadline, setDeadline] = useState('')
  const [task, setTask] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)

  const sorted = useMemo(() => {
    const list = [...tasks].filter((t) => (showDone || t.status !== 'done') && [t.task, t.team, t.person, t.account_name, clients.find(c => c.id === t.client_id)?.name, trials.find(c => c.id === t.trial_account_id)?.name].join(' ').toLowerCase().includes(taskQuery.trim().toLowerCase()))
    if (sortMode === 'deadline') {
      return list.sort((a, b) => {
        if (!a.deadline && !b.deadline) return 0
        if (!a.deadline) return 1
        if (!b.deadline) return -1
        return a.deadline.localeCompare(b.deadline)
      })
    }
    if (sortMode === 'priority') {
      return list.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority])
    }
    return list
  }, [tasks, sortMode, showDone, taskQuery, clients, trials])

  function addTask() {
    if (!task.trim() || isPending) return
    const { clientId, trialAccountId, accountName } = resolveAccount(account, clients, trials)
    setAddError(null)
    start(async () => {
      try {
        const result = await addPlannerTaskAction({ team, person, clientId, trialAccountId, accountName, task, priority, deadline: deadline || null })
        if (result?.error) { setAddError(result.error); return }
        if (result.task) setTasks(prev => [result.task!, ...prev.filter(t => t.id !== result.task!.id)])
        setTeam(''); setPerson(''); setAccount(''); setPriority('Medium'); setDeadline(''); setTask('')
      } catch (error) {
        setAddError(actionErrorMessage(error, 'Could not save the task. Try again.'))
      }
    })
  }

  function toggleDone(t: PlannerTask) {
    if (isPending) return
    const done = t.status !== 'done'
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: done ? 'done' : 'open' } : x)))
    setAddError(null)
    start(async () => {
      try { await togglePlannerTaskAction(t.id, done) }
      catch (error) { setTasks(prev => prev.map(x => x.id === t.id ? t : x)); setAddError(actionErrorMessage(error, 'Could not update the task.')) }
    })
  }

  function remove(id: string) {
    if (isPending) return
    setAddError(null)
    start(async () => {
      try { await deletePlannerTaskAction(id); setTasks(prev => prev.filter(t => t.id !== id)) }
      catch (error) { setAddError(actionErrorMessage(error, 'Could not delete the task.')) }
    })
  }

  function toggleNoteDone(n: NoteDeadline) {
    if (isPending) return
    setNoteDeadlines((prev) => prev.map((x) => (x.id === n.id ? { ...x, deadline_done: !x.deadline_done } : x)))
    setAddError(null)
    start(async () => {
      try {
        if (n.trialAccountId) await toggleTrialNoteDeadlineDoneAction(n.id, n.trialAccountId, !n.deadline_done)
        else if (n.clientId) await toggleNoteDeadlineDoneAction(n.id, n.clientId, !n.deadline_done)
      } catch (error) {
        setNoteDeadlines(prev => prev.map(x => x.id === n.id ? n : x))
        setAddError(actionErrorMessage(error, 'Could not update the deadline.'))
      }
    })
  }

  const openCount = tasks.filter((t) => t.status !== 'done').length

  return (
    <div data-tour="planner-main">
      <datalist id="planner-team-options">
        {teamSuggestions.map((t) => <option key={t} value={t} />)}
      </datalist>
      <datalist id="planner-person-options">
        {personSuggestions.map((p) => <option key={p} value={p} />)}
      </datalist>
      <datalist id="planner-account-options">
        {accountSuggestions.map((a) => <option key={a} value={a} />)}
      </datalist>

    <div className="flex flex-col 2xl:flex-row gap-6 items-start">
    <div className="flex-1 min-w-0 w-full space-y-6">
      {/* Quick add */}
      <fieldset disabled={isPending} className="bg-white border border-gray-200 rounded-xl p-4 min-w-0">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3 flex items-center gap-2"><ListPlus aria-hidden="true" className="w-4 h-4" />Add a task</p>
        <label className="tracker-field"><span>Task</span><input
          value={task}
          onChange={(e) => setTask(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') addTask() }}
          placeholder="What needs to happen?"
          className={`${inputCls} w-full`}
        /></label>
        <div className="tracker-task-fields grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3 mb-3">
          <label className="tracker-field"><span>Team</span><input value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Team" list="planner-team-options" className={inputCls} /></label>
          <label className="tracker-field"><span>Person</span><input value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Person" list="planner-person-options" className={inputCls} /></label>
          <label className="tracker-field"><span>Account</span><input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Account (any name)" list="planner-account-options" className={inputCls} /></label>
          <label className="tracker-field"><span>Priority</span><Select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className={inputCls}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </Select></label>
          <label className="tracker-field"><span>Due date</span><DateInput value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputCls} /></label>
          <button
            onClick={addTask}
            disabled={isPending || !task.trim()}
            className="flex items-center justify-center gap-1 bg-blue-600 text-white text-sm font-semibold rounded-lg px-3 py-1.5 hover:bg-blue-700 disabled:opacity-40 transition-colors"
          >
            <ListPlus aria-hidden="true" className="w-4 h-4" /> Add
          </button>
        </div>
        
        {addError && (
          <p role="alert" className="text-xs text-red-600 mt-2">{addError}</p>
        )}
      </fieldset>

      {/* Sort + filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-gray-400 flex items-center gap-1"><ArrowUpDown className="w-3 h-3" /> Sort:</span>
        <button
          onClick={() => setSortMode('deadline')}
          className={`flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full border transition-colors ${sortMode === 'deadline' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}
        >
          <CalendarClock className="w-3 h-3" /> Deadline
        </button>
        <button
          onClick={() => setSortMode('priority')}
          className={`flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full border transition-colors ${sortMode === 'priority' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}
        >
          <Flag className="w-3 h-3" /> Priority
        </button>
        {sortMode !== 'manual' && (
          <button onClick={() => setSortMode('manual')} className="text-xs text-gray-400 hover:text-gray-600">Reset</button>
        )}
        <label className="flex items-center gap-1.5 text-xs text-gray-400 ml-auto cursor-pointer">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} className="rounded border-gray-300" />
          Show done
        </label>
      </div>

      <label className="tracker-field"><span className="flex items-center gap-1.5"><Search aria-hidden="true" className="w-3.5 h-3.5" />Find a task</span><input value={taskQuery} onChange={e => setTaskQuery(e.target.value)} placeholder="Search tasks, teams, people or accounts" className="w-full px-3 py-2 border border-gray-200 bg-white rounded-lg text-sm" /></label>{/* Task list */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gray-100 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-800 flex items-center gap-2"><PlannerIcon aria-hidden="true" className="w-4 h-4 text-gray-400" />My tasks</h3>
          <span className="text-xs text-gray-400">{openCount} open</span>
        </div>
        {sorted.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-10">{taskQuery ? 'No tasks match this search.' : tasks.length ? 'No open tasks. Turn on Show done to view completed tasks.' : 'No tasks yet. Add a task above.'}</p>
        ) : (
          <div className="divide-y divide-gray-50">
            {sorted.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                clients={clients}
                trials={trials}
                editing={editingId === t.id}
                busy={isPending}
                onEdit={() => setEditingId(t.id)}
                onCancelEdit={() => setEditingId(null)}
                onSaved={(fields) => {
                  if (isPending) return
                  const previous = t
                  setTasks((prev) => prev.map((x) => (x.id === t.id
                    ? { ...x, ...fields, client_id: fields.clientId ?? null, trial_account_id: fields.trialAccountId ?? null, account_name: fields.accountName ?? null }
                    : x)))
                  setAddError(null)
                  start(async () => {
                    try {
                      const result = await updatePlannerTaskAction(t.id, fields)
                      if (result?.error) throw new Error(result.error)
                      setEditingId(null)
                    } catch (error) {
                      setTasks((prev) => prev.map((x) => (x.id === t.id ? previous : x)))
                      setAddError(actionErrorMessage(error, 'Could not save the task.'))
                    }
                  })
                }}
                onToggleDone={() => toggleDone(t)}
                onDelete={() => remove(t.id)}
              />
            ))}
          </div>
        )}
      </div>
    </div>

    {(latestUpdates.length > 0 || noteDeadlines.length > 0) && <div className="w-full 2xl:w-80 flex-shrink-0 space-y-6">
      {/* Where things stand — latest note per client, no deadline required */}
      {latestUpdates.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-gray-100 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-gray-800 flex items-center gap-1.5">
                <NotesIcon aria-hidden="true" className="w-4 h-4 text-gray-400" />
                Where things stand
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">The latest note from each account.</p>
            </div>
            <button
              onClick={() => setTeamOnly((v) => !v)}
              title={teamOnly ? 'Showing team notes only' : 'Showing your personal notes too'}
              className={`flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-full border flex-shrink-0 transition-colors ${
                teamOnly ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-gray-50 text-gray-500 border-gray-200 hover:border-gray-300'
              }`}
            >
              {teamOnly ? <TeamIcon aria-hidden="true" className="w-3.5 h-3.5" /> : <Layers aria-hidden="true" className="w-3.5 h-3.5" />}
              {teamOnly ? 'Team only' : 'Show all'}
            </button>
          </div>
          <div className="divide-y divide-gray-50">
            {latestUpdates.filter((u) => !teamOnly || !u.isPersonal).map((u) => (
              <div key={u.id} className="px-4 py-3">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <Link href={entityLink(u.clientId, u.trialAccountId, u.id)} className={`text-sm font-semibold hover:underline ${u.trialAccountId ? 'text-purple-700' : 'text-blue-600'}`}>
                    {u.clientName}
                  </Link>
                  {u.trialAccountId && <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-purple-50 text-purple-600 border border-purple-200">Trial</span>}
                  {u.isPersonal && <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">Personal</span>}
                  <span className="text-xs text-gray-400">{relativeDay(u.createdAt)} · {u.authorName}</span>
                </div>
                <p className="text-sm text-gray-600 leading-relaxed">{u.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* From client notes */}
      {noteDeadlines.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-gray-100">
            <h3 className="text-sm font-semibold text-gray-800 flex items-center gap-2"><CalendarClock aria-hidden="true" className="w-4 h-4 text-gray-400" />Deadlines from client notes</h3>
          </div>
          <div className="divide-y divide-gray-50">
            {noteDeadlines.map((n) => {
              const overdue = !n.deadline_done && n.deadline < new Date().toISOString().split('T')[0]
              return (
                <div key={n.id} className="flex items-start gap-3 px-4 py-3">
                  <button
                    onClick={() => toggleNoteDone(n)}
                    aria-label={`${n.deadline_done ? 'Mark deadline open' : 'Mark deadline done'}: ${n.content}`}
                    aria-pressed={n.deadline_done}
                    className={`w-4 h-4 mt-0.5 rounded border flex-shrink-0 flex items-center justify-center transition-colors ${n.deadline_done ? 'bg-green-500 border-green-500' : 'border-gray-300 hover:border-gray-400'}`}
                  >
                    {n.deadline_done && <Check className="w-3 h-3 text-white" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm ${n.deadline_done ? 'text-gray-400 line-through' : 'text-gray-700'}`}>{n.content}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <Link href={entityLink(n.clientId, n.trialAccountId, n.id)} className={`flex items-center gap-1 text-xs hover:underline ${n.trialAccountId ? 'text-purple-700' : 'text-blue-600'}`}>
                        {n.clientName} <ArrowUpRight aria-hidden="true" className="w-3 h-3" />
                      </Link>
                      <span className={`text-xs ${overdue ? 'text-red-500 font-medium' : 'text-gray-400'}`}>
                        {overdue ? 'Overdue' : 'Due'} {formatDate(n.deadline)}
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>}
    </div>
    </div>
  )
}

function TaskRow({
  task, clients, trials, editing, busy, onEdit, onCancelEdit, onSaved, onToggleDone, onDelete,
}: {
  task: PlannerTask
  clients: ClientOption[]
  trials: ClientOption[]
  editing: boolean
  busy: boolean
  onEdit: () => void
  onCancelEdit: () => void
  onSaved: (fields: { team?: string | null; person?: string | null; clientId?: string | null; trialAccountId?: string | null; accountName?: string | null; task?: string; priority?: TaskPriority; deadline?: string | null }) => void
  onToggleDone: () => void
  onDelete: () => void
}) {
  const clientName = clients.find((c) => c.id === task.client_id)?.name
  const trialName = trials.find((t) => t.id === task.trial_account_id)?.name

  const [team, setTeam] = useState(task.team ?? '')
  const [person, setPerson] = useState(task.person ?? '')
  const [account, setAccount] = useState(clientName ?? trialName ?? task.account_name ?? '')
  const [priority, setPriority] = useState<TaskPriority>(task.priority)
  const [deadline, setDeadline] = useState(task.deadline ?? '')
  const [text, setText] = useState(task.task)
  const [confirmDel, setConfirmDel] = useState(false)

  const isDone = task.status === 'done'
  const overdue = task.deadline && !isDone && task.deadline < new Date().toISOString().split('T')[0]

  if (editing) {
    return (
      <fieldset disabled={busy} className="px-4 py-3 bg-blue-50/50 min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-3">
          <label className="tracker-field"><span>Team</span><input value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Team" list="planner-team-options" className={inputCls} /></label>
          <label className="tracker-field"><span>Person</span><input value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Person" list="planner-person-options" className={inputCls} /></label>
          <label className="tracker-field"><span>Account</span><input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Account (any name)" list="planner-account-options" className={inputCls} /></label>
          <label className="tracker-field"><span>Priority</span><Select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className={inputCls}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </Select></label>
          <label className="tracker-field"><span>Due date</span><DateInput value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputCls} /></label>
        </div>
        <input value={text} onChange={(e) => setText(e.target.value)} className={`${inputCls} w-full mb-2`} />
        <div className="flex gap-2">
          <button
            onClick={() => {
              if (!text.trim()) return
              const { clientId, trialAccountId, accountName } = resolveAccount(account, clients, trials)
              onSaved({ team, person, clientId, trialAccountId, accountName, task: text, priority, deadline: deadline || null })
            }}
            className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-lg hover:bg-blue-700"
            disabled={!text.trim()}
          >
            <Save aria-hidden="true" className="w-3.5 h-3.5" /> Save
          </button>
          <button onClick={onCancelEdit} className="px-3 py-1.5 text-xs text-gray-500 hover:bg-gray-100 rounded-lg">Cancel</button>
        </div>
      </fieldset>
    )
  }

  return (
    <div className="flex items-start gap-3 px-4 py-3 group">
      <button
        onClick={onToggleDone}
        disabled={busy}
        aria-label={`${isDone ? 'Mark task open' : 'Mark task done'}: ${task.task}`}
        aria-pressed={isDone}
        className={`w-4 h-4 mt-0.5 rounded border flex-shrink-0 flex items-center justify-center transition-colors ${isDone ? 'bg-green-500 border-green-500' : 'border-gray-300 hover:border-gray-400'}`}
      >
        {isDone && <Check className="w-3 h-3 text-white" />}
      </button>

      <div className="flex-1 min-w-0">
        <p className={`text-sm ${isDone ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{task.task}</p>
        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${PRIORITY_COLOR[task.priority]}`}>{task.priority}</span>
          {task.team && <span className="text-xs text-gray-400">· {task.team}</span>}
          {task.person && <span className="text-xs text-gray-400">· {task.person}</span>}
          {clientName ? (
            <Link href={`/clients/${task.client_id}`} className="text-xs text-blue-600 hover:text-blue-700">· {clientName}</Link>
          ) : trialName ? (
            <Link href={`/trial/${task.trial_account_id}`} className="text-xs text-purple-700 hover:text-purple-800">· {trialName} (Trial)</Link>
          ) : task.account_name ? (
            <span className="text-xs text-gray-400">· {task.account_name}</span>
          ) : null}
          {task.deadline && (
            <span className={`text-xs ${overdue ? 'text-red-500 font-medium' : 'text-gray-400'}`}>
              · {overdue ? 'Overdue' : 'Due'} {formatDate(task.deadline)}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex-shrink-0">
        <button onClick={onEdit} disabled={busy} aria-label={`Edit task: ${task.task}`} className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-md">
          <SquarePen aria-hidden="true" className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => { if (!confirmDel) { setConfirmDel(true); return } onDelete() }}
          disabled={busy}
          aria-label={`${confirmDel ? 'Confirm delete task' : 'Delete task'}: ${task.task}`}
          className={`p-1 rounded-md ${confirmDel ? 'text-red-600 bg-red-50' : 'text-gray-400 hover:text-red-600 hover:bg-red-50'}`}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
        {confirmDel && (
          <button onClick={() => setConfirmDel(false)} aria-label="Cancel deleting task" className="p-1 text-gray-400 hover:bg-gray-100 rounded-md">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}


