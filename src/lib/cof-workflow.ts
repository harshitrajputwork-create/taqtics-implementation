import type { CofConditions, CofScope, CofSource } from './cof-types'
import type { PlanStep } from './types'
import { itemAgreed } from './cof-plan'
import { dateOnly } from './validation'

export interface DeliveryRecord {
  client_id: string
  conditions: CofConditions
  fee_received_on: string | null
  fee_reference: string | null
  fee_recorded_by: string | null
  fee_recorded_at: string | null
}

/** A client input named in the COF (SPOC, source material, user details, …). */
export interface ClientDependency {
  id: string
  client_id: string
  dependency_key: string
  label: string
  received_on: string | null
  notes: string | null
}

export const DELIVERY_STATUSES = [
  { value: 'configured', label: 'Configured' },
  { value: 'partial', label: 'Partly configured' },
  { value: 'not_configured', label: 'Not configured' },
] as const
export type DeliveryStatus = typeof DELIVERY_STATUSES[number]['value']

export interface ScopeDelivery {
  key: string
  label: string
  agreed: string
  status: DeliveryStatus
  delivered: string
  notes: string
}

export interface ReportShare {
  client_id: string
  sent_on: string
  sent_to: string
  acknowledged_on: string | null
}

export interface GoLiveReport {
  id: string
  client_id: string
  created_by: string
  created_at: string
  report: {
    scope: CofScope
    source: CofSource
    conditions: CofConditions
    fee_received_on: string
    fee_reference: string
    period_end: string
    summary: string
    deliveries: ScopeDelivery[]
    outstanding: string
    dependencies: (ClientDependency & { route?: 'onboarding' | 'professional_support' })[]
    steps: PlanStep[]
  }
}

/** Day 1 is included. UTC date arithmetic avoids DST shifting the signed cutoff. */
export function getImplementationEnd(receipt: string | null, days: number | null): string | null {
  if (!receipt || !days || !Number.isInteger(days) || days < 1) return null
  dateOnly(receipt, 'Fee receipt date', false)
  const end = new Date(`${receipt}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + days - 1)
  return end.toISOString().slice(0, 10)
}

export type InputState = 'received' | 'late' | 'missing' | 'support'

/** Inputs received or still missing after the period ends move to Professional Support, when the COF has that rule. */
export function dependencyState(dependency: Pick<ClientDependency, 'received_on'>, cutoff: string | null, today = new Date().toISOString().slice(0, 10), professionalSupport = true): InputState {
  if (!professionalSupport) return dependency.received_on ? 'received' : 'missing'
  if (dependency.received_on) return cutoff && dependency.received_on > cutoff ? 'late' : 'received'
  return cutoff && today > cutoff ? 'support' : 'missing'
}

export function getScopeDeliverables(scope: CofScope): Pick<ScopeDelivery, 'key' | 'label' | 'agreed'>[] {
  return scope.items.filter(item => item.included).map(item => ({ key: `item:${item.id}`, label: item.label, agreed: itemAgreed(item) }))
}

/** Whether every plan task for each scope row is done, keyed like deliverables ("item:<id>"). Rows without a task are absent. */
export function scopeTaskDone(steps: Pick<PlanStep, 'status' | 'scope_item_ids'>[]): Record<string, boolean> {
  const done: Record<string, boolean> = {}
  for (const step of steps) for (const ref of step.scope_item_ids ?? []) if (ref.startsWith('item:')) done[ref] = (done[ref] ?? true) && step.status === 'done'
  return done
}

export function validateReportDeliveries(value: unknown, scope: CofScope): ScopeDelivery[] {
  const expected = getScopeDeliverables(scope)
  if (!Array.isArray(value) || value.length !== expected.length) throw new Error('Record a result for every in-scope row.')
  if (new Set(value.map(row => row?.key)).size !== expected.length) throw new Error('Each in-scope row needs one result.')
  return expected.map(item => {
    const row = value.find(row => row?.key === item.key)
    if (!row || !DELIVERY_STATUSES.some(status => status.value === row.status)) throw new Error(`Choose a result for ${item.label}.`)
    if (typeof row.delivered !== 'string' || row.delivered.length > 200 || typeof row.notes !== 'string' || row.notes.length > 2000) throw new Error(`${item.label}: the delivered amount or note is too long.`)
    const notes = row.notes.trim()
    if (row.status !== 'configured' && !notes) throw new Error(`${item.label}: add a note on what is outstanding.`)
    return { ...item, status: row.status as DeliveryStatus, delivered: row.delivered.trim(), notes }
  })
}

export function stepBlockedReason(step: PlanStep, delivery: DeliveryRecord | null, report: GoLiveReport | null): string | null {
  if (!delivery) return 'This client\'s COF terms are missing.'
  if (!delivery.fee_received_on) return 'Record the fee receipt to start work.'
  const ids = step.scope_item_ids || []
  const closing = ids.includes('go-live-report') || ids.includes('handover')
  if (report && !closing) return 'Locked: the Go-Live Report is saved.'
  if (closing && !report) return 'Save the Go-Live Report before completing this task.'
  return null
}
