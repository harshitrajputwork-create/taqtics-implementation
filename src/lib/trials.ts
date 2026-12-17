import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { TrialAccount, TrialMilestone, TrialMilestoneKey, TrialSentiment, TrialStatus } from '@/lib/types'

/** Trial statuses as stored. Active is shown as Planning or Running (see trialStage). */
export const TRIAL_STATUSES: TrialStatus[] = ['Active', 'Completed', 'Stalled', 'Converted', 'Lost', 'Closed - Won', 'Closed - Lost']

/** Statuses in which the trial period is over, so its day count stops at the end date. */
export const ENDED: TrialStatus[] = ['Completed', 'Converted', 'Lost', 'Closed - Won', 'Closed - Lost']

/** Trials usually run 5 days; the period is set per trial. */
export const DEFAULT_TRIAL_DAYS = 5
export const TRIAL_PERIOD_OPTIONS = [3, 5, 7, 10, 14, 15, 21, 30, 45, 60, 90]

/** A running trial is "ending soon" once this many days or fewer are left. */
export const ENDING_SOON_DAYS = 2

type Dates = Pick<TrialAccount, 'status' | 'trial_start_date' | 'trial_end_date'> & { trial_period_days?: number | null }

const iso = (date: Date) => format(date, 'yyyy-MM-dd')

/** Planned length in days. */
export function trialLength(trial: { trial_period_days?: number | null }): number {
  return trial.trial_period_days && trial.trial_period_days > 0 ? trial.trial_period_days : DEFAULT_TRIAL_DAYS
}

/** The planned last day: start date plus the trial period. */
export function trialEndsOn(trial: Dates): string | null {
  return trial.trial_start_date ? iso(addDays(parseISO(trial.trial_start_date), trialLength(trial))) : null
}

/** True once Day 1 has come: the start date is today or earlier. */
export function hasStarted(trial: Pick<TrialAccount, 'trial_start_date'>, today = new Date()): boolean {
  return !!trial.trial_start_date && trial.trial_start_date <= iso(today)
}

/**
 * Days the trial ran: from the start date to today while it runs, or to its end date once it is
 * over (see ENDED). Null before it starts, or for an ended trial without an end date.
 */
export function trialDays(trial: Dates, today = new Date()): number | null {
  if (!trial.trial_start_date) return null
  const ended = ENDED.includes(trial.status)
  if (ended && !trial.trial_end_date) return null
  if (!ended && !hasStarted(trial, today)) return null
  const end = ended ? parseISO(trial.trial_end_date as string) : today
  return Math.max(0, differenceInCalendarDays(end, parseISO(trial.trial_start_date)))
}

/** Days left until the planned end of a started trial; negative once it is over time. */
export function trialDaysLeft(trial: Dates, today = new Date()): number | null {
  const endsOn = trialEndsOn(trial)
  if (!endsOn || !hasStarted(trial, today)) return null
  return differenceInCalendarDays(parseISO(endsOn), today)
}

/** How a finished trial ended against its plan, for the Days left column. */
export function endedSummary(trial: Dates): { text: string; detail?: string } {
  if (!trial.trial_end_date) return { text: 'No end date' }
  const ended = `Ended ${format(parseISO(trial.trial_end_date), 'd MMM')}`
  const planned = trialEndsOn(trial)
  if (!planned) return { text: ended }
  const over = differenceInCalendarDays(parseISO(trial.trial_end_date), parseISO(planned))
  return { text: over ? `${Math.abs(over)} ${Math.abs(over) === 1 ? 'day' : 'days'} ${over > 0 ? 'over' : 'early'}` : 'On time', detail: ended }
}

/**
 * Where a trial stands. Active trials are worked out from their dates:
 * Not scheduled (no start date) and Planned (starts later) are Planning;
 * Running, Ending soon (2 days or fewer left) and Overdue are Running.
 */
export type TrialStage = 'not_scheduled' | 'planned' | 'running' | 'ending_soon' | 'overdue' | 'completed' | 'stalled' | 'converted' | 'lost' | 'closed_won' | 'closed_lost'

export function trialStage(trial: Dates, today = new Date()): TrialStage {
  switch (trial.status) {
    case 'Completed': return 'completed'
    case 'Stalled': return 'stalled'
    case 'Converted': return 'converted'
    case 'Lost': return 'lost'
    case 'Closed - Won': return 'closed_won'
    case 'Closed - Lost': return 'closed_lost'
  }
  if (!trial.trial_start_date) return 'not_scheduled'
  if (!hasStarted(trial, today)) return 'planned'
  const left = trialDaysLeft(trial, today) ?? 0
  if (left < 0) return 'overdue'
  if (left <= ENDING_SOON_DAYS) return 'ending_soon'
  return 'running'
}

export const STAGE_LABEL: Record<TrialStage, string> = {
  not_scheduled: 'Not scheduled', planned: 'Planned', running: 'Running', ending_soon: 'Ending soon', overdue: 'Overdue',
  completed: 'Completed', stalled: 'Stalled', converted: 'Converted', lost: 'Lost',
  closed_won: 'Closed - Won', closed_lost: 'Closed - Lost',
}

export const STAGE_COLOR: Record<TrialStage, string> = {
  not_scheduled: 'bg-gray-100 text-gray-600 border-gray-200',
  planned: 'bg-sky-50 text-sky-700 border-sky-200',
  running: 'bg-purple-100 text-purple-700 border-purple-200',
  ending_soon: 'bg-amber-50 text-amber-800 border-amber-200',
  overdue: 'bg-red-50 text-red-700 border-red-200',
  completed: 'bg-blue-100 text-blue-700 border-blue-200',
  stalled: 'bg-amber-100 text-amber-700 border-amber-200',
  converted: 'bg-green-100 text-green-700 border-green-200',
  lost: 'bg-gray-100 text-gray-500 border-gray-200',
  closed_won: 'bg-green-100 text-green-800 border-green-200',
  closed_lost: 'bg-red-50 text-red-700 border-red-200',
}

/** Planning: not started yet. Running: Day 1 has come and it is not over. */
export function isPlanning(trial: Dates, today = new Date()): boolean {
  const stage = trialStage(trial, today)
  return stage === 'not_scheduled' || stage === 'planned'
}
export function isRunning(trial: Dates, today = new Date()): boolean {
  const stage = trialStage(trial, today)
  return stage === 'running' || stage === 'ending_soon' || stage === 'overdue'
}

/** The milestone boxes. They are ticked in any order; a box left empty was not done. */
export const TRIAL_MILESTONES: { key: TrialMilestoneKey; short: string; label: string; hint: string }[] = [
  { key: 'configured', short: 'Conf', label: 'Trial configured', hint: 'Account and use cases set up' },
  { key: 'trained', short: 'Train', label: 'User training done', hint: 'Training call held with their users' },
  { key: 'used', short: 'Use', label: 'In use', hint: 'Their team is using it' },
  { key: 'catch_up', short: 'Catch-up', label: 'Catch-up meeting held', hint: 'Quick call to hear challenges or changes' },
  { key: 'closure_call', short: 'Cl.Call', label: 'Closure call done', hint: 'Wrap-up call or email held with the prospect' },
  { key: 'ended', short: 'End', label: 'Trial ended and IDs deactivated', hint: 'Trial is over and its user IDs are switched off' },
]

export function milestoneMap(milestones: TrialMilestone[] | null | undefined): Partial<Record<TrialMilestoneKey, TrialMilestone>> {
  return Object.fromEntries((milestones ?? []).map(m => [m.milestone, m]))
}

/** Running trials past Day 2 whose Usage box is still empty. */
export function noUsageYet(trial: TrialAccount, today = new Date()): boolean {
  return isRunning(trial, today) && (trialDays(trial, today) ?? 0) >= 2 && !milestoneMap(trial.milestones).used
}

/** A running trial with no client submission for more than this many days is Quiet. */
export const QUIET_SUBMISSION_DAYS = 4

/**
 * Days since a running trial last had a client submission (or since it started, if it never had one),
 * when that is more than QUIET_SUBMISSION_DAYS; otherwise null. Submissions by @taqtics.co don't count.
 * `today` decides Running (pass India's date on the server), `now` measures the gap.
 */
export function quietDays(trial: Dates, lastSubmissionAt: string | null | undefined, now = new Date(), today = now): number | null {
  if (!isRunning(trial, today)) return null
  const since = lastSubmissionAt ?? (trial.trial_start_date ? `${trial.trial_start_date}T00:00:00+05:30` : null)
  if (!since) return null
  const gap = now.getTime() - Date.parse(since)
  return gap > QUIET_SUBMISSION_DAYS * 864e5 ? Math.floor(gap / 864e5) : null
}

/** Running trials ending within 2 days, or over time, without the closure call. */
export function closureDue(trial: TrialAccount, today = new Date()): boolean {
  const stage = trialStage(trial, today)
  return (stage === 'ending_soon' || stage === 'overdue') && !milestoneMap(trial.milestones).closure_call
}

/** Finished trials leave the list once nothing has changed on them for more than this many days (Settings shows them again). */
export const QUIET_DAYS = 10
export const QUIET_STATUSES: TrialStatus[] = ['Completed', 'Lost', 'Closed - Lost', 'Stalled']

/** The newest of several timestamps or dates, as given; null when none is set. */
export function newestTime(values: (string | null | undefined)[]): string | null {
  let best: string | null = null
  let bestMs = -Infinity
  for (const v of values) {
    const ms = v ? Date.parse(v) : NaN
    if (!isNaN(ms) && ms > bestMs) { best = v as string; bestMs = ms }
  }
  return best
}

/** Completed, Lost, Closed - Lost or Stalled with no change for more than QUIET_DAYS days. */
export function isQuietFinished(trial: Pick<TrialAccount, 'status'>, lastChange: string | null | undefined, now = new Date()): boolean {
  if (!QUIET_STATUSES.includes(trial.status) || !lastChange) return false
  const ms = Date.parse(lastChange)
  return !isNaN(ms) && now.getTime() - ms > QUIET_DAYS * 86_400_000
}

/** Most urgent first: flagged, over time, ending soon, running, deciding, won but not converted, planned, then the rest. */
export function attentionRank(trial: TrialAccount, today = new Date()): number {
  const order: Record<TrialStage, number> = { overdue: 1, ending_soon: 2, running: 3, completed: 4, closed_won: 5, planned: 6, not_scheduled: 7, stalled: 8, converted: 9, lost: 10, closed_lost: 11 }
  return (trial.flagged ? 0 : 20) + order[trialStage(trial, today)]
}

/** Ticket size from the expected monthly value: under 300, 300–750, 750–1,500, over 1,500 USD. */
export function ticketForMrr(mrr: number | null | undefined): string | null {
  if (mrr === null || mrr === undefined || !Number.isFinite(mrr) || mrr <= 0) return null
  if (mrr < 300) return 'Small'
  if (mrr < 750) return 'Medium'
  if (mrr <= 1500) return 'Large'
  return 'Enterprise'
}

export function formatUsd(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : `USD ${Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 })}/mo`
}

export interface TrialNextStep { text: string; action?: 'start' | 'complete' | 'convert' }

/** What to do next on a trial, shown at the top of its page. */
export function trialNextStep(trial: TrialAccount, today = new Date()): TrialNextStep {
  const stage = trialStage(trial, today)
  const done = milestoneMap(trial.milestones)
  switch (stage) {
    case 'not_scheduled': return { text: 'Set the start date when the client begins.', action: 'start' }
    case 'planned': return { text: done.configured ? 'Configured. The trial starts on its start date.' : 'Configure the account and use cases before the start date.' }
    case 'running':
      if (!done.configured) return { text: 'Tick Configured once the account and use cases are set up.' }
      if (!done.trained) return { text: 'Hold the training call with their users.' }
      if (!done.used) return { text: 'Check that their team is using it, and log each call in Notes.' }
      if (!done.catch_up) return { text: 'Hold a quick catch-up meeting: ask about challenges or changes they want.' }
      return { text: 'Show the use cases and log each call in Notes.' }
    case 'ending_soon': return { text: done.closure_call ? 'Ending soon. Mark it Completed when it ends.' : 'Ending soon. Hold the closure call.', action: done.closure_call ? 'complete' : undefined }
    case 'overdue': return { text: 'The trial period is over. Mark it Completed with a sales remark, or convert it.', action: 'complete' }
    case 'completed': return { text: 'The client is deciding. Follow up, then mark it Closed - Won or Closed - Lost.', action: 'convert' }
    case 'stalled': return { text: 'No progress. Add a note with a follow-up date.' }
    case 'converted': return { text: 'Converted to an implementation client.' }
    case 'lost': return { text: 'The client did not go ahead.' }
    case 'closed_won': return { text: 'The client is buying. Convert it to an implementation.', action: 'convert' }
    case 'closed_lost': return { text: 'The trial finished, but the client did not buy.' }
  }
}

/** How the client felt about a completed trial, so sales know who to follow up with first. */
export const TRIAL_SENTIMENTS: { value: TrialSentiment; face: string; label: string }[] = [
  { value: 'happy', face: '😊', label: 'Happy' },
  { value: 'neutral', face: '😐', label: 'Neutral' },
  { value: 'unhappy', face: '🙁', label: 'Unhappy' },
]

export function sentimentOf(value: string | null | undefined) {
  return TRIAL_SENTIMENTS.find(item => item.value === value) ?? null
}

export const USE_CASE_STATUSES: { value: string; label: string }[] = [
  { value: 'to_build', label: 'To build' },
  { value: 'configured', label: 'Configured' },
  { value: 'shared', label: 'Shared' },
  { value: 'in_use', label: 'In use' },
  { value: 'dropped', label: 'Dropped' },
]

export const NOTE_TEAMS = [{ value: 'impl', label: 'IMPL note' }, { value: 'sales', label: 'Sales note' }] as const
export const NOTE_KINDS = [{ value: 'note', label: 'Note' }, { value: 'meeting', label: 'Meeting' }, { value: 'call', label: 'Call' }, { value: 'email', label: 'Email' }] as const

/** Setup a trial still needs so its submissions are counted and posted. */
export type SetupGap = { key: 'url' | 'form_ids' | 'thread'; label: string; hint: string }

/**
 * What is still missing on an Active trial (planning or running): its Taqtics account URL, at least
 * one use case with a Form ID, and a linked Slack thread. Empty once it's all there, or when the trial has ended.
 */
export function trialSetupGaps(trial: Pick<TrialAccount, 'status' | 'trial_url' | 'slack_thread_url'>, formIds: number): SetupGap[] {
  if (trial.status !== 'Active') return []
  const gaps: SetupGap[] = []
  let host = ''
  try { host = trial.trial_url ? new URL(trial.trial_url).hostname.toLowerCase() : '' } catch { /* not a URL */ }
  if (!/^[a-z0-9-]{1,63}\.taqtics\.co$/.test(host)) gaps.push({ key: 'url', label: 'Taqtics URL', hint: "Add the trial's Taqtics account URL (Edit details), or its submissions can't be counted." })
  if (!formIds) gaps.push({ key: 'form_ids', label: 'Form IDs', hint: 'Add the checklists as use cases with their Form IDs: click Add use case and paste the rows copied from Taqtics.' })
  if (!trial.slack_thread_url) gaps.push({ key: 'thread', label: 'Slack thread', hint: 'Link the Slack thread (above the notes) so mentions and submissions are posted there.' })
  return gaps
}
