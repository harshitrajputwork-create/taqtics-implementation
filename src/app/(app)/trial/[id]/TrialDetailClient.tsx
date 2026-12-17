'use client'

import { ENDED, STAGE_LABEL, TRIAL_STATUSES, TRIAL_SENTIMENTS, sentimentOf, trialDays, trialLength, trialNextStep, trialStage, trialEndsOn, quietDays } from '@/lib/trials'
import DateInput from '@/components/ui/DateInput'
import { actionErrorMessage } from '@/lib/action-error'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  CalendarClock, Trash2, ArrowRight, Save, Download, Plus, KeyRound, CirclePause, CircleX, Trophy, ThumbsDown, Columns3, CircleDot, BadgeCheck, MessageSquareText,
} from 'lucide-react'
import { TrialIcon, CompleteIcon, ImplementationIcon } from '@/components/icons'
import RichText from '@/components/RichText'
import { RichTextarea } from '@/components/FormatToolbar'
import { updateTrialAccountAction } from '../actions'
import { formatDate, downloadCsv, defaultDemoPassword, todayIso } from '@/lib/utils'
import type { TrialAccount, TrialStatus, TrialSentiment, ClientNoteEntry, ConfigOption, Profile, DemoCredential, TrialUseCase, TrialContact } from '@/lib/types'
import TrialHeader from './TrialHeader'
import TrialMilestonesCard from './TrialMilestonesCard'
import TrialUseCases from './TrialUseCases'
import TrialSubmissions, { type LiveSubmissions } from './TrialSubmissions'
import TrialNotes from './TrialNotes'
import type { SentEmailRow } from '@/components/email/SentEmails'
import ClientSpocs from '../../clients/[id]/ClientSpocs'

const STATUSES = TRIAL_STATUSES
const STATUS_ICON = { Active: TrialIcon, Completed: BadgeCheck, Stalled: CirclePause, Converted: CompleteIcon, Lost: CircleX, 'Closed - Won': Trophy, 'Closed - Lost': ThumbsDown }
const STATUS_COLOR: Record<TrialStatus, string> = {
  Active:    'bg-purple-100 text-purple-700 border-purple-200',
  Completed: 'bg-blue-100 text-blue-700 border-blue-200',
  Stalled:   'bg-amber-100 text-amber-700 border-amber-200',
  Converted: 'bg-green-100 text-green-700 border-green-200',
  Lost:      'bg-gray-100 text-gray-500 border-gray-200',
  'Closed - Won':  'bg-green-100 text-green-800 border-green-200',
  'Closed - Lost': 'bg-red-50 text-red-700 border-red-200',
}

const inputCls = 'text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 bg-white'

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
  trial, credentials: initialCredentials, notes, useCases, contacts, emails, currentUserId, configOptions, members, isAdmin, isVisitor, live,
}: {
  live?: LiveSubmissions
  trial: TrialAccount
  useCases: TrialUseCase[]
  contacts: TrialContact[]
  emails: SentEmailRow[] | undefined
  credentials: DemoCredential[] | null
  notes: ClientNoteEntry[]
  currentUserId: string
  configOptions: ConfigOption[]
  members: Profile[]
  isAdmin: boolean
  isVisitor: boolean
}) {
  const router = useRouter()
  const [isPending, start] = useTransition()
  const [saveError, setSaveError] = useState<string | null>(null)
  const [errorSection, setErrorSection] = useState<'account' | 'status' | 'useCase' | 'notes'>('account')
  const [editing, setEditing] = useState(false)

  // Marking a trial Completed asks for the date it ended and the sales team's remark.
  const [completing, setCompleting] = useState(false)
  const [completedOn, setCompletedOn] = useState(trial.trial_end_date ?? todayIso())
  const [editingRemark, setEditingRemark] = useState(false)
  const [remark, setRemark] = useState(trial.sales_remark ?? '')
  const [sentiment, setSentiment] = useState<TrialSentiment | null>(trial.client_sentiment ?? null)
  // Marking a trial Lost asks why, so the reason shows on the list.
  const [losing, setLosing] = useState<'Lost' | 'Closed - Lost' | null>(null)
  const [editingLost, setEditingLost] = useState(false)
  const [lostReason, setLostReason] = useState(trial.lost_reason ?? '')



  const credentialsVisible = !isVisitor && initialCredentials !== null
  const [credentials, setCredentials] = useState<DemoCredential[]>(initialCredentials ?? [])
  const [columns, setColumns] = useState<string[]>((trial.demo_credential_columns ?? []).filter((column) => typeof column === 'string'))
  const [savingCredentials, setSavingCredentials] = useState(false)
  const [credentialsError, setCredentialsError] = useState<string | null>(null)
  const [addingColumn, setAddingColumn] = useState(false)
  const [newColumnName, setNewColumnName] = useState('')

  const moduleOptions = configOptions.filter((o) => o.config_key === 'module').map((o) => o.label)
  const days = trialDays(trial)
  const plannedDays = trialLength(trial)
  const nextStep = trialNextStep(trial)
  const trialEnded = ENDED.includes(trial.status)
  const pastPlan = trial.status === 'Active' && days !== null && days > plannedDays
  const suggestedPassword = defaultDemoPassword(trial.trial_url)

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
    if (isPending || !losing || !lostReason.trim()) return
    setErrorSection('status')
    setSaveError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, { status: losing, lostReason })
        if (result.error) throw new Error(result.error)
        setLosing(null)
        router.refresh()
      } catch (error) { setSaveError(actionErrorMessage(error, `Could not mark the trial ${losing}.`)) }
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
    if (status === 'Completed') { setSentiment(trial.client_sentiment ?? null); setLosing(null); setCompleting(true); return }
    if (status === 'Lost' || status === 'Closed - Lost') { setLostReason(trial.lost_reason ?? ''); setCompleting(false); setLosing(status); return }
    setErrorSection('status')
    setSaveError(null)
    start(async () => {
      try { const result = await updateTrialAccountAction(trial.id, { status }); if (result.error) throw new Error(result.error); router.refresh() }
      catch (error) { setSaveError(actionErrorMessage(error, 'Could not update the status.')) }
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

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[400px_minmax(0,1fr)] gap-6 items-start">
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
              <span>{formatDate(trial.trial_end_date ?? trialEndsOn(trial))}</span>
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

      <TrialHeader trial={trial} formIds={useCases.filter(u => u.form_id?.trim() && u.status !== 'dropped').length} configOptions={configOptions} members={members} isAdmin={isAdmin} isVisitor={isVisitor} currentUserId={currentUserId} editing={editing} onEditingChange={setEditing} />

      <div className="xl:col-span-2 min-w-0">
        <TrialNotes trialId={trial.id} trialName={trial.name} slackThreadUrl={trial.slack_thread_url} showHubspot={!isVisitor} hubspotLinked={!isVisitor && !!trial.hubspot_deal_id} emails={emails} notes={notes} members={members} currentUserId={currentUserId} canEdit={!isVisitor} flagged={!!trial.flagged} milestones={trial.milestones} />
      </div>

      {/* Left column: milestones, outcome, user IDs */}
      <div className="space-y-6">
      <TrialMilestonesCard trialId={trial.id} trialName={trial.name} milestones={trial.milestones} canEdit={!isVisitor} />

      {/* Outcome + convert */}
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <p className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><CircleDot aria-hidden="true" className="w-4 h-4 text-gray-400" />Outcome</p>
        </div>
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
              <StatusOptionIcon aria-hidden="true" className="w-3.5 h-3.5" />{s === 'Active' ? `Auto: ${STAGE_LABEL[trialStage({ ...trial, status: 'Active' })]}` : s}
            </button>
          )})}
        </div>
        {completing && !isVisitor && (
          <div id="complete-trial" className="mb-4 rounded-lg border border-blue-200 bg-blue-50/50 p-4 space-y-3">
            <p className="text-sm font-medium text-gray-900">Mark the trial completed</p>
            <p className="text-xs text-gray-500">The trial period is over and the client is deciding. The day count stops on this date. This also ticks End, so deactivate the trial IDs first.</p>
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
            <p className="text-sm font-medium text-gray-900">Mark the trial {losing}</p>
            <p className="text-xs text-gray-500">{losing === 'Lost' ? 'The trial fell through before it finished.' : 'The trial finished, but the client did not buy.'}</p>
            <div><span className="text-xs text-gray-500 block mb-1">Lost remark</span><RichTextarea value={lostReason} onChange={setLostReason} maxLength={2000} rows={3} autoFocus aria-label="Lost remark" placeholder="Why the client did not go ahead, e.g. chose a competitor on price" className={`${inputCls} w-full resize-none`} /></div>
            <div className="flex gap-2">
              <button type="button" onClick={markLost} disabled={isPending || !lostReason.trim()} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-900 text-white text-xs font-semibold rounded-lg hover:bg-gray-800 disabled:opacity-50"><CircleX aria-hidden="true" className="w-3.5 h-3.5" />{isPending ? 'Saving…' : `Mark ${losing}`}</button>
              <button type="button" onClick={() => setLosing(null)} className="px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
            </div>
          </div>
        )}
        {!losing && (trial.status === 'Lost' || trial.status === 'Closed - Lost') && (trial.lost_reason || !isVisitor) && (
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
            <KeyRound className="w-3.5 h-3.5" /> Trial access: user IDs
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
      <ClientSpocs kind="trial" spocs={contacts} clientId={trial.id} canEdit={!isVisitor} />
      </div>

      {/* Right column — working content */}
      <div className="space-y-6">
      {live && <TrialSubmissions trialId={trial.id} live={live} canEdit={!isVisitor} quiet={quietDays(trial, live.stats?.last_at)} />}
      <TrialUseCases trialId={trial.id} requirement={trial.use_case_notes} useCases={useCases} modules={moduleOptions} canEdit={!isVisitor} />
      </div>
    </div>
  )
}
