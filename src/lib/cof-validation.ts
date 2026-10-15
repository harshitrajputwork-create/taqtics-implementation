import type { CofScope, CofPlanStep, ScopeGroup } from './cof-types'
import { httpUrl, normalizedDayRange } from './validation'
import { validateCofConditions } from './cof-conditions'

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} is invalid.`)
  return value as Record<string, unknown>
}
function text(value: unknown, label: string, max = 2000): string {
  if (typeof value !== 'string' || value.length > max) throw new Error(`${label} must be text of ${max} characters or fewer.`)
  return value.trim()
}
function rows(value: unknown, label: string, max: number): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > max) throw new Error(`${label} is invalid.`)
  return value.map(v => object(v, label))
}

const GROUPS: ScopeGroup[] = ['general', 'modules', 'product_addons', 'platform_addons']

export function validateScope(value: unknown): CofScope {
  const s = object(value, 'COF scope'), c = object(s.client, 'Client'), contacts = object(s.contacts, 'Contacts')
  if (s.version !== 2) throw new Error('This scope format is not supported. Upload the COF again.')
  const days = s.implementationDays
  if (days !== null && (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 366)) throw new Error('Onboarding period must be between 1 and 366 days.')
  const items = rows(s.items, 'Scope rows', 60).map(row => {
    const id = text(row.id, 'Scope row ID', 60), label = text(row.label, 'Scope row name', 160)
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || !label) throw new Error('Every scope row needs a name.')
    if (!GROUPS.includes(row.group as ScopeGroup)) throw new Error(`${label}: choose a valid scope group.`)
    if (typeof row.included !== 'boolean') throw new Error(`${label}: choose In scope or Not in scope.`)
    return { id, group: row.group as ScopeGroup, label, included: row.included, quantity: text(row.quantity, `${label} quantity`, 100) }
  })
  if (!items.length) throw new Error('The scope needs at least one row.')
  if (new Set(items.map(item => item.id)).size !== items.length) throw new Error('Scope contains duplicate rows. Upload the COF again.')
  return {
    version: 2, reference: text(s.reference, 'COF reference', 160), implementationDays: days as number | null,
    client: { name: text(c.name, 'Client name', 200), country: text(c.country, 'Country', 100), accountUrl: httpUrl(c.accountUrl, 'Account URL') || '', salesSpoc: text(c.salesSpoc, 'Sales SPOC', 120) },
    contacts: { clientSpoc: text(contacts.clientSpoc, 'Client SPOC'), projectManager: text(contacts.projectManager, 'Project manager') },
    items,
    conditions: validateCofConditions(s.conditions),
  }
}

export function validateScopePlan(value: unknown): CofPlanStep[] {
  const plan = rows(value, 'Implementation plan', 100)
  if (!plan.length) throw new Error('The implementation plan needs at least one task.')
  return plan.map((s, i) => {
    const name = text(s.step_name, `Task ${i + 1} name`, 200)
    if (!name) throw new Error(`Task ${i + 1} needs a name.`)
    if (!Array.isArray(s.scope_item_ids) || s.scope_item_ids.length > 40) throw new Error('Task scope references are invalid.')
    return { step_name: name, description: text(s.description, 'Task description', 5000), ideated_day_range: normalizedDayRange(s.ideated_day_range), step_order: i + 1, scope_item_ids: s.scope_item_ids.map(id => text(id, 'Scope reference', 100)) }
  })
}
