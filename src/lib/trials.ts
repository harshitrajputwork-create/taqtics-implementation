import { differenceInCalendarDays, parseISO } from 'date-fns'
import type { TrialAccount, TrialStatus } from '@/lib/types'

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
