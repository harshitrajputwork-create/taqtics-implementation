import type { CofConditions, CofScope, CofSource } from './cof-types'
import type { PlanStep } from './types'
import { isSpecified, isTrainingExcluded } from './cof-plan'
import { dateOnly } from './validation'

export interface DeliveryRecord {
  client_id: string
  conditions: CofConditions
  fee_received_on: string | null
  fee_reference: string | null
  fee_recorded_by: string | null
  fee_recorded_at: string | null
}

export interface ClientDependency {
  id: string
  client_id: string
  dependency_key: string
  label: string
  requested_on: string | null
  due_on: string | null
  received_on: string | null
  reference: string | null
  notes: string | null
}

export interface ScopeDelivery {
  key: string
  label: string
  agreed: string
  delivered: string
  notes: string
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
    dependencies: ClientDependency[]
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

export function dependencyState(dependency: ClientDependency, cutoff: string | null, today = new Date().toISOString().slice(0, 10)) {
  if (dependency.received_on) return cutoff && dependency.received_on > cutoff ? 'late' : 'received'
  if (cutoff && today > cutoff) return 'support'
  if (dependency.due_on && today > dependency.due_on) return 'overdue'
  return dependency.requested_on ? 'waiting' : 'not_requested'
}

export function getScopeDeliverables(scope: CofScope): Pick<ScopeDelivery, 'key' | 'label' | 'agreed'>[] {
  return [
    ...scope.modules.filter(m => m.inScope === 'yes').map(m => ({ key: `module:${m.id}`, label: m.label, agreed: m.notes || 'Included' })),
    ...scope.volumes.filter(v => isSpecified(v.quantity)).map(v => ({ key: `volume:${v.key}`, label: v.label, agreed: v.quantity })),
    ...(!isTrainingExcluded(scope.training.batches) && isSpecified(scope.training.batches)
      ? [{ key: 'training', label: 'Training batches', agreed: scope.training.batches }] : []),
  ]
}

export function validateReportDeliveries(value: unknown, scope: CofScope): ScopeDelivery[] {
  const expected = getScopeDeliverables(scope)
  if (!Array.isArray(value) || value.length !== expected.length) throw new Error('Record delivery for every item in the signed scope.')
  const keys = value.map(row => row?.key)
  if (new Set(keys).size !== expected.length) throw new Error('Each agreed item needs one delivery entry.')
  return expected.map(item => {
    const row = value.find(row => row?.key === item.key)
    if (!row || typeof row.delivered !== 'string' || !row.delivered.trim() || row.delivered.length > 1000 || typeof row.notes !== 'string' || row.notes.length > 2000) throw new Error(`Record what was delivered for ${item.label}.`)
    const delivered = row.delivered.trim(), notes = row.notes.trim()
    const limit = item.key.startsWith('module:') ? null : item.agreed.match(/^(?:up to\s+)?(\d+(?:\.\d+)?)$/i)
    if (limit) {
      if (!/^\d+(?:\.\d+)?$/.test(delivered) || Number(delivered) > Number(limit[1])) throw new Error(`${item.label}: enter a delivered quantity from 0 to ${limit[1]}. Extra scope belongs in a separate request.`)
      if (Number(delivered) < Number(limit[1]) && !notes) throw new Error(`Explain the remaining ${item.label.toLowerCase()} in the delivery notes.`)
    } else if (item.key.startsWith('module:')) {
      if (!['configured', 'not configured'].includes(delivered.toLowerCase())) throw new Error(`Mark ${item.label} as Configured or Not configured.`)
      if (delivered.toLowerCase() === 'not configured' && !notes) throw new Error(`Explain why ${item.label} is not configured.`)
    } else if (!notes) throw new Error(`Explain the delivered result against the agreed terms for ${item.label}.`)
    return { ...item, delivered, notes }
  })
}

export function stepBlockedReason(step: PlanStep, delivery: DeliveryRecord | null, dependencies: ClientDependency[], report: GoLiveReport | null, scope: CofScope): string | null {
  if (!delivery) return 'Review the signed COF conditions to activate this workflow.'
  if (!delivery.fee_received_on) return 'Record fee receipt before starting implementation.'
  const ids = step.scope_item_ids || []
  const closing = ids.includes('go-live-report') || ids.includes('handover')
  if (report && !closing) return 'This implementation is recorded in the saved Go-Live Report.'
  if (closing && !report) return 'Save the Go-Live Report before completing this step.'
  const cutoff = getImplementationEnd(delivery.fee_received_on, scope.implementationDays)
  if (ids.some(id => id.startsWith('dependency:') && !dependencies.some(dependency => id === `dependency:${dependency.dependency_key}`))) return 'A required client dependency could not be loaded. Refresh before starting this task.'
  for (const dependency of dependencies.filter(d => ids.includes(`dependency:${d.dependency_key}`))) {
    const state = dependencyState(dependency, cutoff)
    if (state === 'late' || state === 'support') return `${dependency.label}: remaining work belongs in Professional Support. The signed period is unchanged.`
    if (!dependency.received_on) return `Waiting for ${dependency.label.toLowerCase()}. Record receipt in Client dependencies.`
  }
  return null
}
