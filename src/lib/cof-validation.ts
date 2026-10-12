import type { CofScope, CofPlanStep } from './cof-types'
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

export function validateScope(value: unknown): CofScope {
  const s = object(value, 'COF scope'), c = object(s.client, 'Client'), contacts = object(s.contacts, 'Contacts'), t = object(s.training, 'Training')
  if (s.version !== 1) throw new Error('This scope format is not supported. Upload the COF again.')
  const days = s.implementationDays
  if (days !== null && (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 366)) throw new Error('Implementation period must be between 1 and 366 days.')
  const modules = rows(s.modules, 'Products', 40).map(m => {
    if (!['yes', 'no', 'confirm'].includes(String(m.inScope))) throw new Error('Choose Yes, No or Confirm for every product.')
    const id = text(m.id, 'Product ID', 80), label = text(m.label, 'Product name', 120)
    if (!id || !label) throw new Error('Every product needs a name and ID.')
    return { id, label, inScope: m.inScope as 'yes' | 'no' | 'confirm', notes: text(m.notes, 'Product notes') }
  })
  const volumes = rows(s.volumes, 'Quantities', 40).map(v => ({ key: text(v.key, 'Quantity ID', 80), label: text(v.label, 'Quantity label', 120), quantity: text(v.quantity, 'Quantity', 100), notes: text(v.notes, 'Quantity notes') }))
  if (new Set(modules.map(m => m.id)).size !== modules.length || new Set(volumes.map(v => v.key)).size !== volumes.length) throw new Error('Scope contains duplicate rows. Upload the COF again.')
  return {
    version: 1, reference: text(s.reference, 'COF reference', 160), implementationDays: days as number | null,
    client: { name: text(c.name, 'Client name', 200), country: text(c.country, 'Country', 100), accountUrl: httpUrl(c.accountUrl, 'Account URL') || '', salesSpoc: text(c.salesSpoc, 'Sales SPOC', 120) },
    contacts: { clientSpoc: text(contacts.clientSpoc, 'Client SPOC'), projectManager: text(contacts.projectManager, 'Project manager') },
    modules, volumes,
    training: { audience: text(t.audience, 'Training audience'), batches: text(t.batches, 'Training batches', 100), languages: text(t.languages, 'Training languages', 200), notes: text(t.notes, 'Training notes') },
    ...(s.conditions === undefined ? {} : { conditions: validateCofConditions(s.conditions) }),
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
