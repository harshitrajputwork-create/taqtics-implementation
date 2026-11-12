'use client'

import Select from '@/components/ui/Select'
import CountryMultiSelect from '@/components/ui/CountryMultiSelect'
import { INDUSTRIES } from '@/lib/industries'
import { TRIAL_STATUSES, TRIAL_SENTIMENTS, sentimentOf, trialDays, trialLength, trialNextStep } from '@/lib/trials'
import DateInput from '@/components/ui/DateInput'
import { actionErrorMessage } from '@/lib/action-error'

import { useState, useTransition, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  ExternalLink, CalendarClock, Trash2, Send, ArrowRight, SquarePen, Save, X, Download, Plus, KeyRound, CirclePause, CircleX, Columns3, CircleDot, BadgeCheck, MessageSquareText, UserRound,
} from 'lucide-react'
import { TrialIcon, CompleteIcon, NotesIcon, UseCasesIcon, ImplementationIcon } from '@/components/icons'
import MentionTextarea from '@/components/MentionTextarea'
import RichText from '@/components/RichText'
import { RichTextarea } from '@/components/FormatToolbar'
import AccountFlag, { FlagComment } from '@/components/AccountFlag'
import { updateTrialAccountAction, addTrialNoteAction, deleteTrialNoteAction, toggleTrialNoteDeadlineDoneAction, deleteTrialAccountAction } from '../actions'
import { formatDate, subdomainOf, downloadCsv, defaultDemoPassword, todayIso } from '@/lib/utils'
import FirstLoginGuideButton from '@/components/FirstLoginGuideButton'
import { TICKET_SIZES, TICKET_SIZE_COLOR, TRIAL_TICKET_BANDS } from '@/lib/ticket-size'
import type { TrialAccount, TrialStatus, TrialSentiment, ClientNoteEntry, ConfigOption, Profile, DemoCredential } from '@/lib/types'

const STATUSES = TRIAL_STATUSES
const STATUS_ICON = { Active: TrialIcon, Completed: BadgeCheck, Stalled: CirclePause, Converted: CompleteIcon, Lost: CircleX }
const STATUS_COLOR: Record<TrialStatus, string> = {
  Active:    'bg-purple-100 text-purple-700 border-purple-200',
  Completed: 'bg-blue-100 text-blue-700 border-blue-200',
  Stalled:   'bg-amber-100 text-amber-700 border-amber-200',
  Converted: 'bg-green-100 text-green-700 border-green-200',
  Lost:      'bg-gray-100 text-gray-500 border-gray-200',
}

const inputCls = 'text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 bg-white'

function NoteRow({ note, currentUserId, onDelete, onToggleDeadline }: {
  note: ClientNoteEntry
  currentUserId: string
  onDelete: () => void
  onToggleDeadline: (done: boolean) => void
}) {
  const [confirmDel, setConfirmDel] = useState(false)
  const isOwn = note.author_id === currentUserId
  const overdue = note.deadline && !note.deadline_done && note.deadline < new Date().toISOString().split('T')[0]

  return (
    <div id={`note-${note.id}`} className="px-4 py-3 group">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-gray-700">{note.author_name ?? 'Someone'}</span>
          <span className="text-[10px] text-gray-400">{formatDate(note.created_at)}</span>
        </div>
        {isOwn && (
          <button
            onClick={() => { if (!confirmDel) { setConfirmDel(true); return } onDelete() }}
            aria-label={confirmDel ? 'Confirm delete note' : 'Delete note'}
            title={confirmDel ? 'Click again to confirm' : 'Delete'}
            className={`opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 p-1 rounded-md transition-all ${confirmDel ? 'sm:opacity-100 text-red-600 bg-red-50' : 'text-gray-300 hover:text-red-600 hover:bg-red-50'}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <RichText text={note.content} className="text-sm text-gray-700 mt-1 leading-relaxed" mentionClassName="text-purple-700" />
      {note.spoke_with && (
        <p className="text-[11px] text-gray-400 mt-1">Spoke with: <span className="text-gray-600 font-medium">{note.spoke_with}</span></p>
      )}
      {note.deadline && (
        <button
          onClick={() => isOwn && onToggleDeadline(!note.deadline_done)}
          disabled={!isOwn}
          aria-label={`${note.deadline_done ? 'Mark not done' : 'Mark done'}: due ${formatDate(note.deadline)}`}
          aria-pressed={note.deadline_done}
          className={`flex items-center gap-1 mt-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border transition-colors ${
            note.deadline_done ? 'bg-green-50 text-green-700 border-green-200'
              : overdue ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-amber-50 text-amber-700 border-amber-200'
          } ${isOwn ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
        >
          {note.deadline_done ? <CompleteIcon aria-hidden="true" className="w-3 h-3" /> : <CalendarClock aria-hidden="true" className="w-3 h-3" />}
          {note.deadline_done ? 'Done' : overdue ? 'Overdue' : 'Due'} {formatDate(note.deadline)}
        </button>
      )}
    </div>
  )
}

/** Happy / neutral / unhappy faces for how the client felt about a completed trial. */
function SentimentPicker({ value, onChange, labelledBy, disabled }: { value: TrialSentiment | null; onChange: (value: TrialSentiment) => void; labelledBy: string; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="flex flex-wrap gap-2">
      {TRIAL_SENTIMENTS.map((item) => {
        const active = value === item.value
        const tone = item.value === 'happy' ? 'border-green-300 bg-green-50 text-green-800' : item.value === 'neutral' ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-red-300 bg-red-50 text-red-800'
        return (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(item.value)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${active ? tone : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'}`}
          >
            <span className="text-lg leading-none" aria-hidden="true">{item.face}</span>{item.label}
          </button>
        )
      })}
    </div>
  )
}

export default function TrialDetailClient({
  trial, credentials: initialCredentials, notes: initialNotes, currentUserId, configOptions, members, isAdmin, isVisitor,
}: {
  trial: TrialAccount
  credentials: DemoCredential[] | null
  notes: ClientNoteEntry[]
  currentUserId: string
  configOptions: ConfigOption[]
  members: Profile[]
  isAdmin: boolean
  isVisitor: boolean
}) {
  const router = useRouter()
  const [notes, setNotes] = useState(initialNotes)
  useEffect(() => { setNotes(initialNotes) }, [initialNotes])
  const [isPending, start] = useTransition()
  const [saveError, setSaveError] = useState<string | null>(null)
  const [errorSection, setErrorSection] = useState<'account' | 'status' | 'useCase' | 'notes'>('account')
  const [editing, setEditing] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deletePending, startDelete] = useTransition()

  const [name, setName] = useState(trial.name)
  const [trialUrl, setTrialUrl] = useState(trial.trial_url ?? '')
  const [salesSpoc, setSalesSpoc] = useState(trial.sales_spoc ?? '')
  const [country, setCountry] = useState(trial.country ?? '')
  const [companySize, setCompanySize] = useState(trial.company_size ?? '')
  const [industry, setIndustry] = useState(trial.industry ?? '')
  // Marking a trial Completed asks for the date it ended and the sales team's remark.
  const [completing, setCompleting] = useState(false)
  const [completedOn, setCompletedOn] = useState(trial.trial_end_date ?? todayIso())
  const [editingRemark, setEditingRemark] = useState(false)
  const [remark, setRemark] = useState(trial.sales_remark ?? '')
  const [sentiment, setSentiment] = useState<TrialSentiment | null>(trial.client_sentiment ?? null)
  // Marking a trial Lost asks why, so the reason shows on the list.
  const [losing, setLosing] = useState(false)
  const [editingLost, setEditingLost] = useState(false)
  const [lostReason, setLostReason] = useState(trial.lost_reason ?? '')
  // The free trial manager is the trial's owner; only they or an admin can hand it to someone else.
  const [ownerId, setOwnerId] = useState(trial.owner_id ?? '')
  const canReassign = isAdmin || !trial.owner_id || trial.owner_id === currentUserId
  const [modules, setModules] = useState<string[]>(trial.modules ?? [])
  const [startDate, setStartDate] = useState(trial.trial_start_date ?? '')
  const [endDate, setEndDate] = useState(trial.trial_end_date ?? '')

  const [useCaseNotes, setUseCaseNotes] = useState(trial.use_case_notes ?? '')
  const [savingUseCase, setSavingUseCase] = useState(false)

  const [content, setContent] = useState('')
  const [mentionedIds, setMentionedIds] = useState<string[]>([])
  const [showDeadline, setShowDeadline] = useState(false)
  const [deadline, setDeadline] = useState('')
  const [spokeWith, setSpokeWith] = useState('')

  const credentialsVisible = !isVisitor && initialCredentials !== null
  const [credentials, setCredentials] = useState<DemoCredential[]>(initialCredentials ?? [])
  const [columns, setColumns] = useState<string[]>((trial.demo_credential_columns ?? []).filter((column) => typeof column === 'string'))
  const [savingCredentials, setSavingCredentials] = useState(false)
  const [credentialsError, setCredentialsError] = useState<string | null>(null)
  const [addingColumn, setAddingColumn] = useState(false)
  const [newColumnName, setNewColumnName] = useState('')

  const spocOptions    = configOptions.filter((o) => o.config_key === 'sales_spoc')
    const moduleOptions  = configOptions.filter((o) => o.config_key === 'module')
  const moduleLabels = [...new Set([...moduleOptions.map((option) => option.label), ...modules])]
  const days = trialDays(trial)
  const plannedDays = trialLength(trial)
  const nextStep = trialNextStep(trial)
  const trialEnded = ['Completed', 'Converted', 'Lost'].includes(trial.status)
  const pastPlan = trial.status === 'Active' && days !== null && days > plannedDays
  const suggestedPassword = defaultDemoPassword(trial.trial_url)
  const StatusIcon = STATUS_ICON[trial.status]

  function toggleModule(label: string) {
    setModules((prev) => (prev.includes(label) ? prev.filter((m) => m !== label) : [...prev, label]))
  }

  function saveMeta() {
    if (isPending || !name.trim()) return
    setErrorSection('account')
    setSaveError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, {
          name, trialUrl, salesSpoc, country, companySize, industry, modules,
          trialStartDate: startDate || null, trialEndDate: endDate || null,
          ...(ownerId !== (trial.owner_id ?? '') ? { ownerId: ownerId || null } : {}),
        })
        if (result.error) throw new Error(result.error)
        setEditing(false)
        router.refresh()
      } catch (error) { setSaveError(actionErrorMessage(error, 'Could not save the account.')) }
    })
  }

  function saveUseCaseNotes() {
    if (savingUseCase || isVisitor) return
    setSavingUseCase(true)
    setErrorSection('useCase')
    setSaveError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, { useCaseNotes })
        if (result.error) throw new Error(result.error)
        router.refresh()
      } catch (error) { setSaveError(actionErrorMessage(error, 'Could not save the use case notes.')) }
      finally { setSavingUseCase(false) }
    })
  }

  function completeTrial() {
    if (isPending || !completedOn) return
    setErrorSection('status')
    setSaveError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, { status: 'Completed', trialEndDate: completedOn, salesRemark: remark, clientSentiment: sentiment })
        if (result.error) throw new Error(result.error)
        setCompleting(false)
        router.refresh()
      } catch (error) { setSaveError(actionErrorMessage(error, 'Could not mark the trial completed.')) }
    })
  }

  function markLost() {
    if (isPending || !lostReason.trim()) return
    setErrorSection('status')
    setSaveError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, { status: 'Lost', lostReason })
        if (result.error) throw new Error(result.error)
        setLosing(false)
        router.refresh()
      } catch (error) { setSaveError(actionErrorMessage(error, 'Could not mark the trial lost.')) }
    })
  }

  function saveLostReason() {
    if (isPending) return
    setErrorSection('status')
    setSaveError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, { lostReason })
        if (result.error) throw new Error(result.error)
        setEditingLost(false)
        router.refresh()
      } catch (error) { setSaveError(actionErrorMessage(error, 'Could not save the lost remark.')) }
    })
  }

  function saveSentiment(next: TrialSentiment) {
    if (isPending) return
    const previous = sentiment
    setSentiment(next)
    setErrorSection('status')
    setSaveError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, { clientSentiment: next })
        if (result.error) throw new Error(result.error)
        router.refresh()
      } catch (error) { setSentiment(previous); setSaveError(actionErrorMessage(error, 'Could not save how the client felt.')) }
    })
  }

  function saveRemark() {
    if (isPending) return
    setErrorSection('status')
    setSaveError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, { salesRemark: remark })
        if (result.error) throw new Error(result.error)
        setEditingRemark(false)
        router.refresh()
      } catch (error) { setSaveError(actionErrorMessage(error, 'Could not save the remark.')) }
    })
  }

  function changeStatus(status: TrialStatus) {
    if (status === 'Completed') { setSentiment(trial.client_sentiment ?? null); setLosing(false); setCompleting(true); return }
    if (status === 'Lost') { setLostReason(trial.lost_reason ?? ''); setCompleting(false); setLosing(true); return }
    setErrorSection('status')
    setSaveError(null)
    start(async () => {
      try { const result = await updateTrialAccountAction(trial.id, { status }); if (result.error) throw new Error(result.error); router.refresh() }
      catch (error) { setSaveError(actionErrorMessage(error, 'Could not update the status.')) }
    })
  }

  function handleDelete() {
    if (confirmText !== trial.name) return
    setDeleteError(null)
    startDelete(async () => {
      try { const result = await deleteTrialAccountAction(trial.id); if (result?.error) setDeleteError(result.error) }
      catch (error) { setDeleteError(actionErrorMessage(error, 'Could not delete the trial account.')) }
    })
  }

  function postNote() {
    if (!content.trim() || isPending) return
    setErrorSection('notes')
    setSaveError(null)
    start(async () => {
      try {
        await addTrialNoteAction(trial.id, content, showDeadline ? deadline || null : null, mentionedIds, spokeWith || null)
        setContent(''); setMentionedIds([]); setShowDeadline(false); setDeadline(''); setSpokeWith('')
        router.refresh()
      } catch (error) { setSaveError(actionErrorMessage(error, 'Could not post the note.')) }
    })
  }

  function addCredentialRow() {
    setCredentials((prev) => [...prev, { id: '', password: suggestedPassword, extra: {} }])
  }

  function fillEmptyPasswords() {
    if (!suggestedPassword) return
    const next = credentials.map((c) => (c.password.trim() ? c : { ...c, password: suggestedPassword }))
    setCredentials(next)
    saveCredentials(next)
  }

  function updateCredentialField(index: number, field: 'id' | 'password', value: string) {
    setCredentials((prev) => prev.map((c, i) => (i === index ? { ...c, [field]: value } : c)))
  }

  function updateCredentialExtra(index: number, column: string, value: string) {
    setCredentials((prev) => prev.map((c, i) => (i === index ? { ...c, extra: { ...c.extra, [column]: value } } : c)))
  }

  function removeCredentialRow(index: number) {
    const next = credentials.filter((_, i) => i !== index)
    setCredentials(next)
    saveCredentials(next)
  }

  // Pasting several IDs at once (e.g. "employee1@x.com\nmanager1@x.com\nhq1@x.com")
  // fans them out into one row each, instead of overwriting a single field.
  function handleIdPaste(e: React.ClipboardEvent<HTMLInputElement>, index: number) {
    const text = e.clipboardData.getData('text')
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    if (lines.length <= 1) return
    e.preventDefault()
    const next = [...credentials]
    next[index] = { ...next[index], id: lines[0], password: next[index].password || suggestedPassword }
    const newRows: DemoCredential[] = lines.slice(1).map((line) => ({ id: line, password: suggestedPassword, extra: {} }))
    next.splice(index + 1, 0, ...newRows)
    setCredentials(next)
    saveCredentials(next)
  }

  function saveCredentials(next: DemoCredential[] = credentials, cols: string[] = columns) {
    if (isVisitor) return
    setSavingCredentials(true)
    setCredentialsError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, {
          demoCredentials: next.filter((c) => c.id.trim() || c.password.trim()),
          demoCredentialColumns: cols,
        })
        if (result?.error) throw new Error(result.error)
        router.refresh()
      } catch (error) { setCredentialsError(actionErrorMessage(error, 'Could not save the demo logins.')) }
      finally { setSavingCredentials(false) }
    })
  }

  function addColumn() {
    const name = newColumnName.trim()
    setAddingColumn(false)
    setNewColumnName('')
    if (!name || columns.includes(name)) return
    const next = [...columns, name]
    setColumns(next)
    saveCredentials(credentials, next)
  }

  function removeColumn(name: string) {
    const nextCols = columns.filter((c) => c !== name)
    const nextCreds = credentials.map((c) => {
      if (!c.extra || !(name in c.extra)) return c
      const extra = { ...c.extra }
      delete extra[name]
      return { ...c, extra }
    })
    setColumns(nextCols)
    setCredentials(nextCreds)
    saveCredentials(nextCreds, nextCols)
  }

  function exportCredentialsCsv() {
    downloadCsv(
      `${trial.name.replace(/[^a-z0-9]+/gi, '-')}-demo-logins.csv`,
      ['ID', 'Temporary password', ...columns],
      credentials.filter((c) => c.id.trim()).map((c) => [c.id, c.password, ...columns.map((col) => c.extra?.[col] ?? '')]),
    )
  }

  function deleteNote(id: string) {
    if (isPending) return
    setErrorSection('notes')
    setSaveError(null)
    start(async () => {
      try { await deleteTrialNoteAction(id, trial.id); setNotes(prev => prev.filter(n => n.id !== id)) }
      catch (error) { setSaveError(actionErrorMessage(error, 'Could not delete the note.')) }
    })
  }

  function toggleDeadline(id: string, done: boolean) {
    if (isPending) return
    setErrorSection('notes')
    const previous = notes
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, deadline_done: done } : n)))
    setSaveError(null)
    start(async () => {
      try { await toggleTrialNoteDeadlineDoneAction(id, trial.id, done) }
      catch (error) { setNotes(previous); setSaveError(actionErrorMessage(error, 'Could not update the due date.')) }
    })
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[340px_minmax(0,1fr)] gap-6 items-start">
      {/* Next step and trial progress */}
      <div className="xl:col-span-2 bg-white border border-gray-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center gap-4">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5"><ArrowRight aria-hidden="true" className="w-3.5 h-3.5" />Next step</p>
          <p className={`mt-1 text-sm font-medium ${pastPlan ? 'text-amber-800' : 'text-gray-900'}`}>{nextStep.text}</p>
        </div>
        {trial.trial_start_date && days !== null && (
          <div className="md:w-72 flex-shrink-0">
            <div className="flex items-center justify-between gap-2 text-xs text-gray-500">
              <span>{formatDate(trial.trial_start_date)}</span>
              <span className={pastPlan ? 'font-semibold text-amber-700' : 'font-medium text-gray-700'}>{trialEnded ? `${days}-day trial` : `Day ${days} of ${plannedDays}`}</span>
              <span>{trial.trial_end_date ? formatDate(trial.trial_end_date) : `${plannedDays} days`}</span>
            </div>
            <div role="progressbar" aria-label="Trial progress" aria-valuemin={0} aria-valuemax={plannedDays} aria-valuenow={Math.min(days, plannedDays)} className="mt-1.5 h-1.5 rounded-full bg-gray-100 overflow-hidden">
              <div className={`h-full rounded-full ${pastPlan ? 'bg-amber-500' : trialEnded ? 'bg-gray-400' : 'bg-purple-500'}`} style={{ width: `${Math.min(100, Math.round((days / plannedDays) * 100))}%` }} />
            </div>
          </div>
        )}
        {!isVisitor && nextStep.action === 'start' && (
          <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 px-3 py-2 bg-purple-600 text-white text-sm font-semibold rounded-lg hover:bg-purple-700 w-fit flex-shrink-0"><CalendarClock aria-hidden="true" className="w-4 h-4" />Set start date</button>
        )}
        {!isVisitor && nextStep.action === 'complete' && !completing && (
          <button type="button" onClick={() => { changeStatus('Completed'); requestAnimationFrame(() => document.getElementById('complete-trial')?.scrollIntoView({ block: 'center', behavior: 'smooth' })) }} className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 w-fit flex-shrink-0"><BadgeCheck aria-hidden="true" className="w-4 h-4" />Mark completed</button>
        )}
        {!isVisitor && nextStep.action === 'convert' && (
          <Link href={`/clients/new?fromTrial=${trial.id}`} className="inline-flex items-center gap-1.5 px-3 py-2 bg-gray-900 text-white text-sm font-semibold rounded-lg hover:bg-gray-800 w-fit flex-shrink-0"><ImplementationIcon aria-hidden="true" className="w-4 h-4" />Convert to implementation</Link>
        )}
      </div>

      {/* Left column — identity + status */}
      <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        {saveError && errorSection === 'account' && <p role="alert" className="text-sm text-red-600 mb-3">{saveError}</p>}
        {editing ? (
          <div className="space-y-3">
            <input value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} w-full text-lg font-semibold`} />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-400 block mb-1">Trial URL</label>
                <input value={trialUrl} onChange={(e) => setTrialUrl(e.target.value)} placeholder="https://account.taqtics.co/" className={`${inputCls} w-full`} />
              </div>
              <div>
                <label htmlFor="trial-sales-spoc" className="text-xs text-gray-400 block mb-1">Sales SPOC</label>
                <Select id="trial-sales-spoc" value={salesSpoc} onChange={(e) => setSalesSpoc(e.target.value)} className={`${inputCls} w-full`}>
                  <option value="">Select Sales SPOC</option>
                  {salesSpoc && !spocOptions.some((option) => option.label === salesSpoc) && <option value={salesSpoc}>{salesSpoc}</option>}
                  {spocOptions.map((o) => <option key={o.id} value={o.label}>{o.label}</option>)}
                </Select>
              </div>
              <div>
                <label htmlFor="trial-manager" className="text-xs text-gray-400 block mb-1">Free trial manager</label>
                <Select id="trial-manager" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} disabled={!canReassign} title={canReassign ? undefined : 'Only the current manager or an admin can hand this trial over.'} className={`${inputCls} w-full`}>
                  <option value="">Unassigned</option>
                  {ownerId && !members.some((m) => m.id === ownerId) && <option value={ownerId}>{trial.owner?.full_name ?? trial.owner?.email ?? 'Current manager'}</option>}
                  {members.map((m) => <option key={m.id} value={m.id}>{m.full_name ?? m.email}</option>)}
                </Select>
              </div>
              <div>
                <span id="trial-countries" className="text-xs text-gray-400 block mb-1">Countries</span>
                <CountryMultiSelect value={country} onChange={setCountry} aria-labelledby="trial-countries" className={`${inputCls} w-full`} />
              </div>
              <div>
                <label htmlFor="trial-sector" className="text-xs text-gray-400 block mb-1">Sector</label>
                <Select id="trial-sector" value={industry} onChange={(e) => setIndustry(e.target.value)} className={`${inputCls} w-full`}>
                  <option value="">Select sector</option>
                  {industry && !INDUSTRIES.includes(industry) && <option value={industry}>{industry}</option>}
                  {INDUSTRIES.map((i) => <option key={i} value={i}>{i}</option>)}
                </Select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Trial start</label>
                <DateInput value={startDate} onChange={(e) => setStartDate(e.target.value)} className={`${inputCls} w-full`} />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">{trial.status === 'Completed' ? 'Completed on' : 'Target end date'}</label>
                <DateInput value={endDate} onChange={(e) => setEndDate(e.target.value)} className={`${inputCls} w-full`} />
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-400 block mb-1.5">Ticket size (monthly value)</label>
              <div className="flex gap-2 flex-wrap">
                {TICKET_SIZES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setCompanySize(companySize === s ? '' : s)}
                    className={`text-xs font-semibold px-3 py-1.5 rounded-full border transition-all ${
                      companySize === s ? TICKET_SIZE_COLOR[s] : 'bg-gray-50 text-gray-500 border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    {s} <span className="font-normal opacity-80">{TRIAL_TICKET_BANDS[s]}</span>
                  </button>
                ))}
              </div>
            </div>
            {moduleLabels.length > 0 && (
              <div>
                <label className="text-xs text-gray-400 block mb-1.5">Modules being shown</label>
                <div className="flex flex-wrap gap-1.5">
                  {moduleLabels.map((module) => {
                    const active = modules.includes(module)
                    return (
                      <button
                        key={module}
                        type="button"
                        onClick={() => toggleModule(module)}
                        aria-pressed={active}
                        className={`text-xs font-medium px-2.5 py-1 rounded-full border transition-colors ${
                          active ? 'bg-purple-100 text-purple-700 border-purple-300' : 'bg-gray-50 text-gray-500 border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        {module}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={saveMeta} disabled={isPending || !name.trim()} className="flex items-center gap-1 px-3 py-1.5 bg-purple-600 text-white text-xs font-semibold rounded-lg hover:bg-purple-700 disabled:opacity-40">
                <Save aria-hidden="true" className="w-3.5 h-3.5" /> {isPending ? 'Saving…' : 'Save'}
              </button>
              <button disabled={isPending} onClick={() => {
                setName(trial.name); setTrialUrl(trial.trial_url ?? ''); setSalesSpoc(trial.sales_spoc ?? ''); setCountry(trial.country ?? ''); setCompanySize(trial.company_size ?? ''); setIndustry(trial.industry ?? ''); setModules(trial.modules ?? []); setStartDate(trial.trial_start_date ?? ''); setEndDate(trial.trial_end_date ?? ''); setOwnerId(trial.owner_id ?? ''); setSaveError(null); setEditing(false)
              }} className="px-3 py-1.5 text-xs text-gray-500 hover:bg-gray-100 rounded-lg">Cancel</button>
            </div>

            {isAdmin && (
              <div className="border border-red-200 rounded-xl p-4 bg-red-50/50">
                <p className="text-xs font-semibold text-red-700 mb-2">Danger zone</p>
                {!showDelete ? (
                  <button
                    type="button"
                    onClick={() => setShowDelete(true)}
                    className="flex items-center gap-1.5 text-xs text-red-600 hover:text-red-700 font-medium"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete this trial account
                  </button>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs text-red-700">
                      Deletes <strong>{trial.name}</strong> and its notes. This can't be undone.
                    </p>
                    <p className="text-xs text-gray-500">
                      Type <strong>{trial.name}</strong> to confirm.
                    </p>
                    <input
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                      placeholder={trial.name}
                      className={`${inputCls} w-full border-red-200 focus:ring-red-400`}
                    />
                    {deleteError && <p className="text-xs text-red-600">{deleteError}</p>}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleDelete}
                        disabled={confirmText !== trial.name || deletePending}
                        className="px-3 py-1.5 bg-red-600 text-white text-xs font-semibold rounded-lg hover:bg-red-700 disabled:opacity-40 transition-colors"
                      >
                        {deletePending ? 'Deleting…' : 'Permanently delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => { setShowDelete(false); setConfirmText(''); setDeleteError(null) }}
                        className="text-xs text-gray-400 hover:text-gray-600 px-2"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2.5 mb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <TrialIcon aria-hidden="true" className="w-5 h-5 text-purple-600" /><h1 className="text-xl font-semibold text-gray-900">{trial.name}</h1>
                {!isVisitor && (
                  <button onClick={() => setEditing(true)} aria-label="Edit trial account" className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-md">
                    <SquarePen aria-hidden="true" className="w-3.5 h-3.5" />
                  </button>
                )}
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full border ${STATUS_COLOR[trial.status]}`}><StatusIcon aria-hidden="true" className="w-3.5 h-3.5" />{trial.status}</span>
                <AccountFlag kind="trial" id={trial.id} name={trial.name} state={trial} canEdit={!isVisitor} size="md" />
              </div>
              {trial.flagged && trial.flag_note && <p className="text-sm font-medium text-red-600 whitespace-pre-wrap break-words">{trial.flag_note}</p>}
              <div className="flex items-center gap-2 flex-wrap">
                {trial.trial_url && (
                  <a href={trial.trial_url} target="_blank" rel="noopener noreferrer" title={trial.trial_url} className="flex items-center gap-1 text-xs text-purple-600 hover:text-purple-700 font-medium border border-purple-200 bg-purple-50 hover:bg-purple-100 px-2.5 py-1 rounded-full transition-colors flex-shrink-0">
                    <ExternalLink className="w-3 h-3" /> {subdomainOf(trial.trial_url) ?? 'Open trial'}
                  </a>
                )}
                <FirstLoginGuideButton accountUrl={trial.trial_url} className="px-3 py-1.5 text-xs" />
              </div>
            </div>
            <div className="flex items-center gap-2 text-sm text-gray-500 flex-wrap">
              {[trial.industry, trial.country].filter(Boolean).map((part, i) => <span key={part}>{i > 0 && <span className="text-gray-300 mr-2">·</span>}{part}</span>)}
              {trial.sales_spoc && <><span className="text-gray-300">·</span><span>Sales: {trial.sales_spoc}</span></>}
              <span className="text-gray-300">·</span><span className="inline-flex items-center gap-1"><UserRound aria-hidden="true" className="w-3.5 h-3.5" />Manager: {trial.owner?.full_name ?? trial.owner?.email ?? 'Unassigned'}</span>
              {trial.company_size && (
                <>
                  <span className="text-gray-300">·</span>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${TICKET_SIZE_COLOR[trial.company_size] ?? ''}`}>
                    {trial.company_size}{TRIAL_TICKET_BANDS[trial.company_size] && <span className="font-normal"> · {TRIAL_TICKET_BANDS[trial.company_size]}</span>}
                  </span>
                </>
              )}
            </div>
            {trial.modules && trial.modules.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap mt-2.5">
                {trial.modules.map((m) => (
                  <span key={m} className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                    {m}
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Status + convert */}
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3 flex items-center gap-1.5"><CircleDot aria-hidden="true" className="w-4 h-4" />Status</p>
        {saveError && errorSection === 'status' && <p role="alert" className="text-sm text-red-600 mb-3">{saveError}</p>}
        <div className="flex items-center gap-2 flex-wrap mb-4">
          {STATUSES.filter(s => s !== 'Converted' || !!trial.converted_client_id).map((s) => { const StatusOptionIcon = STATUS_ICON[s]; return (
            <button
              key={s}
              onClick={() => changeStatus(s)}
              disabled={isPending || isVisitor || s === 'Converted'}
              aria-pressed={trial.status === s}
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border transition-all ${
                trial.status === s ? STATUS_COLOR[s] + ' ring-1 ring-offset-1 ring-purple-400' : 'bg-gray-50 text-gray-500 border-gray-200 hover:border-gray-300'
              } ${isVisitor ? 'cursor-default' : ''}`}
            >
              <StatusOptionIcon aria-hidden="true" className="w-3.5 h-3.5" />{s}
            </button>
          )})}
        </div>
        {completing && !isVisitor && (
          <div id="complete-trial" className="mb-4 rounded-lg border border-blue-200 bg-blue-50/50 p-4 space-y-3">
            <p className="text-sm font-medium text-gray-900">Mark the trial completed</p>
            <p className="text-xs text-gray-500">The trial period is over and the client is deciding. The day count stops on this date.</p>
            <div className="grid grid-cols-1 gap-3">
              <label className="block"><span className="text-xs text-gray-500 block mb-1">Completed on</span><DateInput value={completedOn} onChange={(e) => setCompletedOn(e.target.value)} className={`${inputCls} w-full`} /></label>
              <div><span id="complete-sentiment" className="text-xs text-gray-500 block mb-1">How did the client feel about the trial?</span><SentimentPicker value={sentiment} onChange={setSentiment} labelledBy="complete-sentiment" /></div>
              <div><span className="text-xs text-gray-500 block mb-1">Sales remark</span><RichTextarea value={remark} onChange={setRemark} maxLength={2000} rows={3} aria-label="Sales remark" placeholder="Where the client stands, e.g. reviewing pricing with their CFO" className={`${inputCls} w-full resize-none`} /></div>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={completeTrial} disabled={isPending || !completedOn || !sentiment} title={sentiment ? undefined : 'Choose how the client felt first'} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-50"><BadgeCheck aria-hidden="true" className="w-3.5 h-3.5" />{isPending ? 'Saving…' : 'Mark completed'}</button>
              <button type="button" onClick={() => setCompleting(false)} className="px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
            </div>
          </div>
        )}
        {losing && !isVisitor && (
          <div id="lose-trial" className="mb-4 rounded-lg border border-gray-300 bg-gray-50 p-4 space-y-3">
            <p className="text-sm font-medium text-gray-900">Mark the trial lost</p>
            <div><span className="text-xs text-gray-500 block mb-1">Lost remark</span><RichTextarea value={lostReason} onChange={setLostReason} maxLength={2000} rows={3} autoFocus aria-label="Lost remark" placeholder="Why the client did not go ahead, e.g. chose a competitor on price" className={`${inputCls} w-full resize-none`} /></div>
            <div className="flex gap-2">
              <button type="button" onClick={markLost} disabled={isPending || !lostReason.trim()} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-900 text-white text-xs font-semibold rounded-lg hover:bg-gray-800 disabled:opacity-50"><CircleX aria-hidden="true" className="w-3.5 h-3.5" />{isPending ? 'Saving…' : 'Mark lost'}</button>
              <button type="button" onClick={() => setLosing(false)} className="px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
            </div>
          </div>
        )}
        {!losing && trial.status === 'Lost' && (trial.lost_reason || !isVisitor) && (
          <div className="mb-4 rounded-lg bg-gray-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-gray-500 flex items-center gap-1.5"><CircleX aria-hidden="true" className="w-3.5 h-3.5" />Lost remark</p>
              {!isVisitor && !editingLost && <button type="button" onClick={() => { setLostReason(trial.lost_reason ?? ''); setEditingLost(true) }} className="text-xs text-purple-600 hover:text-purple-700 font-medium">{trial.lost_reason ? 'Edit' : 'Add'}</button>}
            </div>
            {editingLost ? (
              <div className="mt-2 space-y-2">
                <RichTextarea value={lostReason} onChange={setLostReason} maxLength={2000} rows={3} aria-label="Lost remark" className={`${inputCls} w-full resize-none`} />
                <div className="flex gap-2">
                  <button type="button" onClick={saveLostReason} disabled={isPending} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 text-white text-xs font-semibold rounded-lg hover:bg-purple-700 disabled:opacity-50"><Save aria-hidden="true" className="w-3.5 h-3.5" />Save</button>
                  <button type="button" onClick={() => setEditingLost(false)} className="px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
                </div>
              </div>
            ) : trial.lost_reason ? <RichText text={trial.lost_reason} mentionClassName="text-purple-700" className="mt-1 text-sm text-gray-700" /> : <p className="mt-1 text-sm text-gray-400">No remark yet.</p>}
          </div>
        )}
        {!completing && (trial.status === 'Completed' || trial.client_sentiment) && (trial.client_sentiment || !isVisitor) && (
          <div className="mb-4 rounded-lg bg-gray-50 p-3">
            <p id="trial-sentiment" className="text-xs font-medium text-gray-500 mb-1.5">How the client felt</p>
            {isVisitor
              ? <p className="text-sm text-gray-700">{sentimentOf(trial.client_sentiment)?.face} {sentimentOf(trial.client_sentiment)?.label}</p>
              : <SentimentPicker value={sentiment} onChange={saveSentiment} labelledBy="trial-sentiment" disabled={isPending} />}
          </div>
        )}
        {!completing && (trial.sales_remark || !isVisitor) && (
          <div className="mb-4 rounded-lg bg-gray-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-gray-500 flex items-center gap-1.5"><MessageSquareText aria-hidden="true" className="w-3.5 h-3.5" />Sales remark</p>
              {!isVisitor && !editingRemark && <button type="button" onClick={() => { setRemark(trial.sales_remark ?? ''); setEditingRemark(true) }} className="text-xs text-purple-600 hover:text-purple-700 font-medium">{trial.sales_remark ? 'Edit' : 'Add'}</button>}
            </div>
            {editingRemark ? (
              <div className="mt-2 space-y-2">
                <RichTextarea value={remark} onChange={setRemark} maxLength={2000} rows={3} aria-label="Sales remark" className={`${inputCls} w-full resize-none`} />
                <div className="flex gap-2">
                  <button type="button" onClick={saveRemark} disabled={isPending} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 text-white text-xs font-semibold rounded-lg hover:bg-purple-700 disabled:opacity-50"><Save aria-hidden="true" className="w-3.5 h-3.5" />Save</button>
                  <button type="button" onClick={() => setEditingRemark(false)} className="px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
                </div>
              </div>
            ) : trial.sales_remark ? <RichText text={trial.sales_remark} mentionClassName="text-purple-700" className="mt-1 text-sm text-gray-700" /> : <p className="mt-1 text-sm text-gray-400">No remark yet.</p>}
          </div>
        )}
        {trial.status === 'Converted' && trial.converted_client_id ? (
          <Link href={`/clients/${trial.converted_client_id}`} className="flex items-center gap-1.5 text-sm text-green-700 font-medium hover:underline w-fit">
            <ImplementationIcon aria-hidden="true" className="w-4 h-4" />View implementation client <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" />
          </Link>
        ) : !isVisitor ? (
          <Link
            href={`/clients/new?fromTrial=${trial.id}`}
            className="flex items-center gap-1.5 px-4 py-2 bg-gray-900 text-white text-sm font-semibold rounded-xl hover:bg-gray-800 transition-colors w-fit"
          >
            <ImplementationIcon aria-hidden="true" className="w-4 h-4" />Convert to implementation <ArrowRight aria-hidden="true" className="w-4 h-4" />
          </Link>
        ) : null}
      </div>

      {/* Demo credentials: members and admins only */}
      {credentialsVisible && <div className="bg-white border border-gray-200 rounded-xl p-5">
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" /> Demo logins for client
          </p>
          {credentials.length > 0 && (
            <button
              onClick={exportCredentialsCsv}
              className="flex items-center gap-1 text-xs text-purple-600 hover:text-purple-700 font-medium"
            >
              <Download className="w-3.5 h-3.5" /> Download CSV
            </button>
          )}
        </div>
        <p className="text-xs text-gray-400 mb-3">
          Paste several IDs (one per line) to add a row for each.
          {suggestedPassword && <> New rows default to <span className="font-mono text-gray-600">{suggestedPassword}</span>.</>}
        </p>

        {credentials.length > 0 && (
          <div className="space-y-1.5 mb-3 overflow-x-auto">
            <div
              className="grid gap-2 items-center text-[10px] font-semibold text-gray-400 uppercase tracking-wide min-w-max"
              style={{ gridTemplateColumns: `1.4fr 1.2fr ${columns.map(() => '1fr').join(' ')} auto` }}
            >
              <span>ID</span>
              <span>Temporary password</span>
              {columns.map((col) => (
                <span key={col} className="flex items-center gap-1 normal-case">
                  {col}
                  {!isVisitor && (
                    <button onClick={() => removeColumn(col)} aria-label={`Remove column: ${col}`} title={`Remove column "${col}"`} className="text-gray-300 hover:text-red-500">
                      <Trash2 aria-hidden="true" className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
              <span />
            </div>
            {credentials.map((c, i) => (
              <div
                key={i}
                className="grid gap-2 items-center min-w-max"
                style={{ gridTemplateColumns: `1.4fr 1.2fr ${columns.map(() => '1fr').join(' ')} auto` }}
              >
                <input
                  value={c.id}
                  onChange={(e) => updateCredentialField(i, 'id', e.target.value)}
                  onPaste={(e) => handleIdPaste(e, i)}
                  onBlur={() => saveCredentials()}
                  placeholder="employee1@angadi.com"
                  readOnly={isVisitor}
                  className={inputCls}
                />
                <input
                  value={c.password}
                  onChange={(e) => updateCredentialField(i, 'password', e.target.value)}
                  onBlur={() => saveCredentials()}
                  placeholder="Temporary password"
                  readOnly={isVisitor}
                  className={inputCls}
                />
                {columns.map((col) => (
                  <input
                    key={col}
                    value={c.extra?.[col] ?? ''}
                    onChange={(e) => updateCredentialExtra(i, col, e.target.value)}
                    onBlur={() => saveCredentials()}
                    readOnly={isVisitor}
                    className={inputCls}
                  />
                ))}
                {!isVisitor && (
                  <button onClick={() => removeCredentialRow(i)} aria-label={`Remove demo login ${i + 1}`} title="Remove" className="text-gray-300 hover:text-red-500 p-1">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {!isVisitor && (
          <div className="flex items-center gap-3 flex-wrap">
            <button
              onClick={addCredentialRow}
              className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> Add login
            </button>
            {suggestedPassword && credentials.some((c) => !c.password.trim()) && (
              <button
                onClick={fillEmptyPasswords}
                className="flex items-center gap-1 text-xs text-purple-600 hover:text-purple-700 font-medium"
              >
                <KeyRound className="w-3.5 h-3.5" /> Fill empty passwords
              </button>
            )}
            {addingColumn ? (
              <div className="flex items-center gap-1.5">
                <input
                  autoFocus
                  value={newColumnName}
                  onChange={(e) => setNewColumnName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addColumn()
                    if (e.key === 'Escape') { setAddingColumn(false); setNewColumnName('') }
                  }}
                  placeholder="Column name (e.g. Store)"
                  className="text-xs border border-gray-200 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-purple-500 w-36"
                />
                <button onClick={addColumn} className="text-xs text-purple-600 hover:text-purple-700 font-medium">Add</button>
                <button onClick={() => { setAddingColumn(false); setNewColumnName('') }} className="text-xs text-gray-400 hover:text-gray-600">Cancel</button>
              </div>
            ) : (
              <button
                onClick={() => setAddingColumn(true)}
                className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 font-medium"
              >
                <Columns3 aria-hidden="true" className="w-3.5 h-3.5" /> Add column
              </button>
            )}
          </div>
        )}
        {savingCredentials && <p className="text-[11px] text-gray-400 mt-1">Saving…</p>}
        {credentialsError && <div role="alert" className="text-xs text-red-600 mt-2"><p>{credentialsError}</p><button onClick={() => saveCredentials()} disabled={savingCredentials} className="mt-1 underline font-medium">Retry saving demo logins</button></div>}
      </div>}
      </div>

      {/* Right column — working content */}
      <div className="space-y-6">
      {/* Use case for client */}
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1.5"><UseCasesIcon aria-hidden="true" className="w-4 h-4" />Use case for client</p>
        <textarea
          value={useCaseNotes}
          onChange={(e) => setUseCaseNotes(e.target.value)}
          onBlur={() => { if (useCaseNotes !== (trial.use_case_notes ?? '')) saveUseCaseNotes() }}
          aria-label="Use case notes"
          placeholder="What use case are you demoing to this client during the trial?"
          rows={16}
          readOnly={isVisitor}
          className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-purple-500 resize-y placeholder-gray-400 bg-white font-mono min-h-[22rem]"
        />
        {!isVisitor && savingUseCase && <p className="text-[11px] text-gray-400 mt-1">Saving…</p>}
        {saveError && errorSection === 'useCase' && <p role="alert" className="text-sm text-red-600 mt-2">{saveError}</p>}
      </div>

      {/* Notes */}
      <div id="notes" className="bg-white border border-gray-200 rounded-xl overflow-hidden scroll-mt-24">
        <div className="px-4 py-3 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-800 flex items-center gap-2"><NotesIcon aria-hidden="true" className="w-4 h-4 text-gray-400" />Notes</h3>
          {saveError && errorSection === 'notes' && <p role="alert" className="text-sm text-red-600 mt-2">{saveError}</p>}
        </div>
        <div className="divide-y divide-gray-50 max-h-96 overflow-y-auto">
          {notes.length === 0 && <p className="text-xs text-gray-400 text-center py-5">No notes logged yet.</p>}
          {notes.map((n) => (
            <NoteRow
              key={n.id}
              note={n}
              currentUserId={currentUserId}
              onDelete={() => deleteNote(n.id)}
              onToggleDeadline={(done) => toggleDeadline(n.id, done)}
            />
          ))}
        </div>
        {!isVisitor && (
        <div className="p-3 border-t border-gray-100 space-y-2">
          <MentionTextarea
            value={content}
            onChange={setContent}
            members={members}
            mentionedIds={mentionedIds}
            onMentionedIdsChange={setMentionedIds}
            placeholder="Log a note… type @ to tag someone"
            rows={2}
            className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-purple-500 resize-none placeholder-gray-400 bg-white"
          />
          <input
            value={spokeWith}
            onChange={(e) => setSpokeWith(e.target.value)}
            placeholder="Contact name (optional)"
            className="w-full text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 placeholder-gray-400 bg-white"
          />
          {showDeadline ? (
            <div className="flex items-center gap-2">
              <DateInput value={deadline} onChange={(e) => setDeadline(e.target.value)} className="text-xs border border-gray-200 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500" />
              <button onClick={() => { setShowDeadline(false); setDeadline('') }} aria-label="Remove due date" className="text-gray-300 hover:text-gray-500"><X aria-hidden="true" className="w-3.5 h-3.5" /></button>
            </div>
          ) : (
            <button onClick={() => setShowDeadline(true)} className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600">
              <CalendarClock className="w-3.5 h-3.5" /> Add due date
            </button>
          )}
          <div className="flex items-center justify-between gap-2">
            {!content.trim() && spokeWith.trim() && (
              <p className="text-[11px] text-amber-600">Add a note to post.</p>
            )}
            <button
              onClick={postNote}
              disabled={isPending || !content.trim()}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-900 text-white text-xs font-semibold rounded-lg hover:bg-gray-800 disabled:opacity-40 transition-colors ml-auto"
            >
              <Send className="w-3.5 h-3.5" /> {isPending ? 'Posting…' : 'Post note'}
            </button>
          </div>
        </div>
        )}
      </div>
      </div>
    </div>
  )
}
