import { differenceInCalendarDays, parseISO } from 'date-fns'
import type { TrialAccount, TrialSentiment, TrialStatus } from '@/lib/types'

/** Trial statuses in the order they are shown. A trial becomes Converted only through client creation. */
export const TRIAL_STATUSES: TrialStatus[] = ['Active', 'Completed', 'Stalled', 'Converted', 'Lost']

/** Statuses in which the trial period is over, so its day count stops at the end date. */
const ENDED: TrialStatus[] = ['Completed', 'Converted', 'Lost']

/**
 * Days the trial ran: from the start date to today while it runs, or to its end date once it is
 * Completed, Converted or Lost. Null without a start date, or for an ended trial without an end date.
 */
export function trialDays(trial: Pick<TrialAccount, 'status' | 'trial_start_date' | 'trial_end_date'>, today = new Date()): number | null {
  if (!trial.trial_start_date) return null
  const ended = ENDED.includes(trial.status)
  if (ended && !trial.trial_end_date) return null
  const end = ended ? parseISO(trial.trial_end_date as string) : today
  return Math.max(0, differenceInCalendarDays(end, parseISO(trial.trial_start_date)))
}

/** Planned length in days: start to target end date, or the usual week when either is missing. */
export function trialLength(trial: Pick<TrialAccount, 'trial_start_date' | 'trial_end_date'>): number {
  if (!trial.trial_start_date || !trial.trial_end_date) return 7
  return Math.max(1, differenceInCalendarDays(parseISO(trial.trial_end_date), parseISO(trial.trial_start_date)))
}

export interface TrialNextStep { text: string; action?: 'start' | 'complete' | 'convert' }

/** What to do next on a trial, shown at the top of its page. */
export function trialNextStep(trial: Pick<TrialAccount, 'status' | 'trial_start_date' | 'trial_end_date'>, today = new Date()): TrialNextStep {
  const days = trialDays(trial, today)
  switch (trial.status) {
    case 'Active':
      if (days === null) return { text: 'Set the trial start date when the client begins.', action: 'start' }
      if (days > trialLength(trial)) return { text: 'The trial period is over. Mark it Completed with a sales remark, or convert it.', action: 'complete' }
      return { text: 'Show the use case and log each call in Notes.' }
    case 'Completed': return { text: 'The client is deciding. Follow up, then convert it or mark it Lost.', action: 'convert' }
    case 'Stalled': return { text: 'No progress. Add a note with a due date for the next follow-up.' }
    case 'Converted': return { text: 'Converted to an implementation client.' }
    case 'Lost': return { text: 'The client did not go ahead.' }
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

/** An Active trial whose Day 1 is set, so the client is using it now. */
export function isRunning(trial: Pick<TrialAccount, 'status' | 'trial_start_date'>): boolean {
  return trial.status === 'Active' && !!trial.trial_start_date
}
