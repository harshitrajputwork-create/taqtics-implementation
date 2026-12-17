'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ExternalLink, FileText, Flag, SquarePen } from 'lucide-react'
import AccountFlag from '@/components/AccountFlag'
import FirstLoginGuideButton from '@/components/FirstLoginGuideButton'
import { setAccountFlagAction } from '@/app/(app)/flag-actions'
import { TICKET_SIZE_COLOR, TRIAL_TICKET_BANDS } from '@/lib/ticket-size'
import { ENDED, STAGE_COLOR, STAGE_LABEL, endedSummary, formatUsd, trialDays, trialDaysLeft, trialLength, trialSetupGaps, trialStage } from '@/lib/trials'
import { formatDate, subdomainOf } from '@/lib/utils'
import MilestoneBoxes, { MilestoneHeadings } from '../MilestoneBoxes'
import TrialDetailsForm from './TrialDetailsForm'
import ComposeEmail from '@/components/email/ComposeEmail'
import type { ConfigOption, Profile, TrialAccount } from '@/lib/types'

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-3 border-gray-100 border-b sm:border-b-0 sm:border-r last:border-r-0 min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-1">{label}</p>
      <div className="text-sm text-gray-900">{children}</div>
    </div>
  )
}

/** The trial's name, status and figures at a glance, its edit form, and the blocker banner. */
export default function TrialHeader({ trial, formIds, configOptions, members, isAdmin, isVisitor, currentUserId, editing, onEditingChange }: {
  trial: TrialAccount
  /** Use cases with a Form ID, for the "still to set up" line. */
  formIds: number
  configOptions: ConfigOption[]
  members: Profile[]
  isAdmin: boolean
  isVisitor: boolean
  currentUserId: string
  editing: boolean
  onEditingChange: (editing: boolean) => void
}) {
  const router = useRouter()
  const [resolving, startResolve] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const stage = trialStage(trial)
  const gaps = trialSetupGaps(trial, formIds)
  const days = trialDays(trial)
  const length = trialLength(trial)
  const left = trialDaysLeft(trial)
  const running = ['running', 'ending_soon', 'overdue'].includes(stage)
  const fleet = trial.stores_in_trial != null && trial.total_stores ? Math.round(trial.stores_in_trial / trial.total_stores * 100) : null
  const flaggedBy = trial.flagger?.full_name || trial.flagger?.email

  function resolve() {
    setError(null)
    startResolve(async () => {
      const result = await setAccountFlagAction('trial', trial.id, false, null)
      if (result.error) setError(result.error)
      else router.refresh()
    })
  }

  return (
    <div className="xl:col-span-2 bg-white border border-gray-200 rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-start gap-3 px-5 py-4">
        <AccountFlag kind="trial" id={trial.id} name={trial.name} state={trial} canEdit={!isVisitor} size="md" />
        <div className="min-w-0 mr-auto">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-semibold text-gray-900">{trial.name}</h1>
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${STAGE_COLOR[stage]}`}>{STAGE_LABEL[stage]}</span>
          </div>
          <p className="text-xs text-gray-500 mt-0.5">{[trial.industry, trial.country, `Added ${formatDate(trial.created_at)}`].filter(Boolean).join(' · ')}</p>
          {gaps.length > 0 && (
            <p className="text-xs text-amber-800 mt-1"><span className="font-semibold">Pending:</span> {gaps.map((g, i) => <span key={g.key} title={g.hint}>{i > 0 && ' · '}{g.label}</span>)}</p>
          )}
          {trial.modules && trial.modules.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap mt-2">
              {trial.modules.map(m => <span key={m} className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">{m}</span>)}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {trial.trial_url && (
            <a href={trial.trial_url} target="_blank" rel="noopener noreferrer" title={trial.trial_url} className="flex items-center gap-1 text-xs text-purple-600 hover:text-purple-700 font-medium border border-purple-200 bg-purple-50 hover:bg-purple-100 px-2.5 py-1.5 rounded-lg">
              {subdomainOf(trial.trial_url) ?? 'Open trial'} <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          )}
          <FirstLoginGuideButton accountUrl={trial.trial_url} className="px-3 py-1.5 text-xs" />
          <Link href={`/trial/${trial.id}/summary`} title="Branded summary for the closure call, as a PDF" className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50">
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />Trial summary
          </Link>
          {!isVisitor && <ComposeEmail kind="trial" accountId={trial.id} />}
          {!isVisitor && (
            <button type="button" onClick={() => onEditingChange(!editing)} aria-expanded={editing} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border ${editing ? 'border-purple-300 bg-purple-50 text-purple-700' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
              <SquarePen className="w-3.5 h-3.5" aria-hidden="true" />Edit details
            </button>
          )}
        </div>
      </div>

      {editing && <TrialDetailsForm trial={trial} configOptions={configOptions} members={members} isAdmin={isAdmin} currentUserId={currentUserId} onDone={() => onEditingChange(false)} />}

      {/* The ticket band and milestone boxes take the width they need; the rest share what is left. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-[minmax(0,1fr)_auto_repeat(4,minmax(0,1fr))_auto_repeat(2,minmax(0,1fr))] border-t border-gray-100">
        <Stat label="Stores · trial / total">
          {trial.stores_in_trial != null || trial.total_stores != null
            ? <><span className="font-semibold">{trial.stores_in_trial ?? '—'}</span><span className="text-gray-500"> / {trial.total_stores ?? '—'}</span>{fleet !== null && <span className="block text-[11px] text-gray-500">{fleet}% of fleet</span>}</>
            : <span className="text-gray-400">Not set</span>}
        </Stat>
        <Stat label="Ticket · MRR">
          {trial.company_size ? <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${TICKET_SIZE_COLOR[trial.company_size] ?? 'bg-gray-100 text-gray-600'}`}>{trial.company_size}</span> : <span className="text-gray-400">Not set</span>}
          <span className="block text-[11px] text-gray-500 mt-1 whitespace-nowrap">{formatUsd(trial.mrr_usd) ?? (trial.company_size ? TRIAL_TICKET_BANDS[trial.company_size] : '')}</span>
        </Stat>
        <Stat label="Trial period">{length} days</Stat>
        <Stat label="Start">{trial.trial_start_date ? formatDate(trial.trial_start_date) : <span className="text-gray-400">Not set</span>}</Stat>
        <Stat label="Progress">
          {running && days !== null ? (
            <span className="flex items-center gap-2">
              <span className="h-1.5 w-12 rounded-full bg-gray-100 overflow-hidden shrink-0"><span className={`block h-full rounded-full ${stage === 'overdue' ? 'bg-red-600' : stage === 'ending_soon' ? 'bg-amber-500' : 'bg-purple-500'}`} style={{ width: `${Math.min(100, Math.max(6, Math.round(days / length * 100)))}%` }} /></span>
              <span className="text-xs text-gray-600 whitespace-nowrap">Day {days}/{length}</span>
            </span>
          ) : <span className="text-xs text-gray-500">{STAGE_LABEL[stage]}{trial.trial_end_date && !running ? ` · ${formatDate(trial.trial_end_date)}` : ''}</span>}
        </Stat>
        <Stat label="Days left">
          {running && left !== null ? (left < 0 ? <span className="font-semibold text-red-600">{-left} days over</span> : <span className={`font-semibold ${stage === 'ending_soon' ? 'text-amber-700' : ''}`}>{left} {left === 1 ? 'day' : 'days'}</span>) : ENDED.includes(trial.status) ? <span>{endedSummary(trial).text}</span> : <span className="text-gray-400">—</span>}
        </Stat>
        <Stat label="Milestones">
          <MilestoneHeadings />
          <MilestoneBoxes trialId={trial.id} trialName={trial.name} milestones={trial.milestones} canEdit={!isVisitor} />
        </Stat>
        <Stat label="Sales">{trial.sales_spoc ?? <span className="text-gray-400">Not set</span>}</Stat>
        <Stat label="Implementation">{trial.owner?.full_name ?? trial.owner?.email ?? <span className="text-gray-400">Unassigned</span>}</Stat>
      </div>

      {trial.flagged && (
        <div className="flex flex-wrap items-start gap-3 border-t border-red-100 bg-red-50 px-5 py-3">
          <Flag className="w-4 h-4 text-red-600 mt-0.5 shrink-0" fill="currentColor" aria-hidden="true" />
          <div className="min-w-0 mr-auto">
            <p className="text-sm text-red-800"><span className="font-semibold">Blocked:</span> {trial.flag_note || 'No comment.'}</p>
            {(flaggedBy || trial.flagged_at) && <p className="text-[11px] text-red-700/80 mt-0.5">Raised{flaggedBy ? ` by ${flaggedBy}` : ''}{trial.flagged_at ? ` · ${formatDate(trial.flagged_at)}` : ''}</p>}
            {error && <p role="alert" className="text-xs text-red-700 mt-1">{error}</p>}
          </div>
          {!isVisitor && <button type="button" onClick={resolve} disabled={resolving} className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50">{resolving ? 'Resolving…' : 'Resolve'}</button>}
        </div>
      )}
    </div>
  )
}
