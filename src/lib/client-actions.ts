import type { PlanStep } from './types'
import { getImplementationEnd, type ClientDependency, type DeliveryRecord, type GoLiveReport } from './cof-workflow'
import { dayRange } from './validation'
import { formatDate } from './utils'

export interface ClientAction {
  key: string
  label: string
  detail: string
  /** Anchor on the client page where the action is done. */
  href: string
  urgent: boolean
}

export interface ClientProgress {
  stages: { label: string; done: boolean }[]
  /** Day of the onboarding period, once the fee is recorded. */
  day: number | null
  totalDays: number | null
  endsOn: string | null
}

const CLOSING = ['go-live-report', 'handover']

/**
 * The open actions on a client, most pressing first, and its onboarding stage.
 * Shared by the page's "Next step" banner and its "To do" list so they agree.
 */
export function clientActions({ steps, kickoff, isHandedOver, signed, today }: {
  steps: PlanStep[]
  kickoff: string | null
  isHandedOver: boolean
  /** Present for clients created from a signed COF. */
  signed?: { days: number | null; delivery: DeliveryRecord | null; dependencies: ClientDependency[]; report: GoLiveReport | null; fileStored: boolean }
  today: string
}): { actions: ClientAction[]; progress: ClientProgress | null } {
  const actions: ClientAction[] = []
  const work = [...steps].sort((a, b) => a.step_order - b.step_order).filter(step => !step.scope_item_ids?.some(ref => CLOSING.includes(ref)))
  const open = work.filter(step => step.status !== 'done')
  const feeOn = signed ? signed.delivery?.fee_received_on ?? null : kickoff
  const end = signed ? getImplementationEnd(feeOn, signed.days) : null
  const day = feeOn ? Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${feeOn}T00:00:00Z`)) / 86_400_000) + 1 : null

  if (isHandedOver) return { actions, progress: signed ? progressOf(true, true, true, true, day, signed.days, end, true) : null }

  if (signed && !feeOn) actions.push({ key: 'fee', label: 'Record the fee receipt', detail: 'Day 1 is the receipt date. Tasks stay locked until it is recorded.', href: '#fee-receipt', urgent: true })

  const reportDue = !!signed && !!feeOn && !signed.report && (open.length === 0 || (!!end && today >= end))
  if (reportDue) actions.push({ key: 'report', label: 'Save the Go-Live Report', detail: open.length ? `The onboarding period ended on ${formatDate(end)}. Record what was configured and what is outstanding.` : 'Every task is done. Record what was configured.', href: '#go-live-report', urgent: true })
  if (signed?.report) actions.push({ key: 'handover', label: 'Hand over to the account manager', detail: 'The Go-Live Report is saved. Choose the KAM to close onboarding.', href: '#journey', urgent: false })

  if (feeOn && !signed?.report) {
    const overdue = open.filter(step => { const range = dayRange(step.ideated_day_range); return !!range && day !== null && day > range.endDay })
    if (overdue.length) actions.push({ key: 'overdue', label: `${overdue.length} ${overdue.length === 1 ? 'task is' : 'tasks are'} overdue`, detail: `Starting with “${overdue[0].step_name}” (due by Day ${dayRange(overdue[0].ideated_day_range)!.endDay}).`, href: '#plan', urgent: true })
    const next = open.find(step => !overdue.includes(step))
    const days = next && dayRange(next.ideated_day_range)
    if (next) actions.push({ key: 'next', label: next.step_name, detail: `Next task${days ? ` · ${days.startDay === days.endDay ? `Day ${days.startDay}` : `Days ${days.startDay}–${days.endDay}`}` : ''}${next.status === 'in_progress' ? ' · in progress' : ''}`, href: '#plan', urgent: false })
  }

  if (signed && feeOn && !signed.report) {
    const missing = signed.dependencies.filter(input => !input.received_on)
    if (missing.length) actions.push({ key: 'inputs', label: `${missing.length} client ${missing.length === 1 ? 'input' : 'inputs'} outstanding`, detail: missing.map(input => input.label).slice(0, 3).join(', ') + (missing.length > 3 ? '…' : ''), href: '#client-inputs', urgent: !!end && today > end })
  }

  // Filing the document is housekeeping, so it comes last.
  if (signed && !signed.fileStored) actions.push({ key: 'file', label: 'Attach the signed COF', detail: 'The signed file is not stored with this client yet.', href: '#cof-scope', urgent: false })

  // Urgent first; otherwise keep the order above.
  actions.sort((a, b) => Number(b.urgent) - Number(a.urgent))
  return { actions, progress: signed ? progressOf(true, !!feeOn, !!feeOn && open.length === 0, !!signed.report, day, signed.days, end) : null }
}

function progressOf(cof: boolean, fee: boolean, configured: boolean, report: boolean, day: number | null, totalDays: number | null, endsOn: string | null, handedOver = false): ClientProgress {
  return {
    stages: [
      { label: 'Signed COF', done: cof },
      { label: 'Fee received', done: fee },
      { label: 'Configuration', done: configured || report },
      { label: 'Go-Live Report', done: report },
      { label: 'Handover', done: handedOver },
    ],
    day, totalDays, endsOn,
  }
}
