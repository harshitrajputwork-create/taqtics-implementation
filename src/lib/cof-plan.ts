import type { CofScope, CofPlanStep } from './cof-types'
import { cofConditionWarnings } from './cof-conditions'

export const SCOPE_MODULES = [
  { id: 'tasks', label: 'Tasks & Checklists' },
  { id: 'audits', label: 'Operational Audit' },
  { id: 'issues', label: 'Issue Tracking' },
  { id: 'asset', label: 'Asset Management' },
  { id: 'kc', label: 'Knowledge Centre' },
  { id: 'vm', label: 'Visual Merchandising' },
  { id: 'attendance', label: 'Attendance Tracking' },
  { id: 'other', label: 'Other Module / Product' },
] as const

export const SCOPE_VOLUMES = [
  { key: 'locations', label: 'Locations' },
  { key: 'checklistTemplates', label: 'Checklist Templates' },
  { key: 'auditTemplates', label: 'Audit Templates' },
  { key: 'issueCategories', label: 'Issue Categories' },
  { key: 'workflows', label: 'Workflows' },
  { key: 'corporateUsers', label: 'Corporate User IDs' },
  { key: 'locationUsers', label: 'Location User IDs' },
  { key: 'biDashboards', label: 'BI Dashboards' },
  { key: 'aiReviewParameters', label: 'AI Review Parameters' },
  { key: 'languages', label: 'Languages' },
  { key: 'other', label: 'Other Item' },
] as const

export function isSpecified(value: string): boolean {
  return !!value.trim() && !/^(?:[—–\-�●\s]+|n\/?a|not applicable|not included|no|none|0(?:\.0+)?|client to complete|to be (?:completed|confirmed).*|confirm|\[.*\]|\{.*\})$/i.test(value.trim()) && !/^(?:tbd|tbc|unknown|to confirm|pending|not specified|not stated)(?:\b.*)?$/i.test(value.trim())
}

export function isTrainingExcluded(batches: string): boolean {
  return /^(?:0(?:\.0+)?|none|no|not included|not applicable|n\/?a)$/i.test(batches.trim())
}

export function scopeWarnings(scope: CofScope): string[] {
  const warnings: string[] = []
  if (!scope.client.name.trim()) warnings.push('Client name is missing. Enter it before creating the client.')
  if (!scope.reference.trim()) warnings.push('The COF reference is missing. Confirm it against the document.')
  if (!scope.implementationDays) warnings.push('Implementation period is missing. The proposed plan uses 30 days; confirm the duration.')
  const pending = scope.modules.filter(m => m.inScope === 'confirm' && (m.id !== 'other' || m.label !== 'Other Module / Product' || isSpecified(m.notes)))
  if (pending.length) warnings.push(`Confirm whether these products are in scope: ${pending.map(m => m.label).join(', ')}.`)
  if (!scope.modules.some(m => m.inScope === 'yes')) warnings.push('Select at least one product that is in scope.')
  const quantityFor: Record<string, string> = { tasks: 'checklistTemplates', audits: 'auditTemplates', issues: 'issueCategories' }
  for (const module of scope.modules.filter(m => m.inScope === 'yes')) {
    const volume = scope.volumes.find(v => v.key === quantityFor[module.id])
    if (volume && !isSpecified(volume.quantity)) warnings.push(`${volume.label}: quantity is not specified. Confirm the limit before configuration.`)
  }
  for (const module of scope.modules.filter(m => m.inScope !== 'yes')) {
    const volume = scope.volumes.find(v => v.key === quantityFor[module.id])
    if (volume && isSpecified(volume.quantity)) warnings.push(`${volume.label} has a quantity, but ${module.label} is not marked Yes. Confirm the agreed scope.`)
  }
  if (!isTrainingExcluded(scope.training.batches) && (!isSpecified(scope.training.audience) || !isSpecified(scope.training.languages) || !isSpecified(scope.training.batches))) warnings.push('Training details are incomplete. Confirm the audience, batches and languages.')
  warnings.push(...cofConditionWarnings(scope.conditions))
  return warnings
}

/** Proposes calendar-day ranges; quantities remain contractual limits, never estimates of effort. */
export function buildScopePlan(scope: CofScope): CofPlanStep[] {
  const total = scope.implementationDays || 30
  const steps: CofPlanStep[] = []
  const day = (fraction: number) => Math.max(1, Math.min(total, Math.round(total * fraction)))
  const add = (name: string, description: string, start: number, end: number, ids: string[] = []) => {
    steps.push({ step_name: name, description, ideated_day_range: start === end ? `D${start}` : `D${start}–D${end}`, step_order: steps.length + 1, scope_item_ids: ids })
  }
  const quantities = (keys: string[]) => scope.volumes.filter(v => keys.includes(v.key)).map(v => `${v.label}: ${isSpecified(v.quantity) ? v.quantity : 'to confirm'}${isSpecified(v.notes) ? `. ${v.notes}` : ''}`).join('\n')
  const conditions = scope.conditions
  const dependencyIds = (...ids: string[]) => ids.filter(id => conditions?.dependencies.some(item => item.id === id)).map(id => `dependency:${id}`)
  const cutoff = conditions?.lateSubmissionPolicy === 'professional_support_no_extension' ? `The signed period ends on Day ${total}. Materials received after this cutoff use monthly Professional Support hours; the period does not extend.` : ''
  const startRule = conditions?.feeBeforeKickoff && conditions.startOnFeeReceipt ? 'Record receipt of the implementation fee before starting work. Day 1 is the fee receipt date.' : ''
  add('Implementation kickoff', [`Review COF ${scope.reference || 'reference to confirm'}, responsibilities and the ${total}-day draft schedule.`, startRule, cutoff, scope.contacts.projectManager ? `Project manager in COF: ${scope.contacts.projectManager}.` : 'Assign the internal project team.'].filter(Boolean).join('\n'), 1, 1, ['contacts', ...dependencyIds('client-spoc')])
  const issues = scopeWarnings(scope)
  if (issues.length) add('Confirm pending scope details', issues.join('\n'), 1, day(.13), ['scope-review'])
  const hasQuantity = (key: string) => scope.volumes.some(volume => volume.key === key && isSpecified(volume.quantity))
  const setupKeys = ['locations', 'corporateUsers', 'locationUsers'].filter(hasQuantity)
  if (setupKeys.length) add('Set up locations and users', [quantities(setupKeys), conditions?.dependencies.length ? 'Use the client user details and device access recorded in Dependencies.' : '', cutoff].filter(Boolean).join('\n'), day(.07), day(.2), [...setupKeys, ...dependencyIds('user-details', 'device-access')])
  const volumesFor: Record<string, string[]> = { tasks: ['checklistTemplates'], audits: ['auditTemplates'], issues: ['issueCategories'], other: ['other'] }
  for (const module of scope.modules.filter(m => m.inScope === 'yes')) {
    const keys = (volumesFor[module.id] || []).filter(key => module.id !== 'other' || hasQuantity(key))
    const description = [isSpecified(module.notes) ? module.notes : `Configure the agreed ${module.label} scope.`, quantities(keys), conditions?.dependencies.length ? 'Configure the client source material recorded in Dependencies.' : '', cutoff].filter(Boolean).join('\n')
    const limits = scope.volumes.filter(v => keys.includes(v.key) && isSpecified(v.quantity)).map(v => `${v.label}: ${v.quantity}`).join('; ')
    const title = `Configure ${module.label}${limits ? ` (${limits})` : ''}`
    // Long free-text limits stay intact in the description rather than being cut mid-qualification.
    add(title.length <= 200 ? title : `Configure ${module.label}`, description, day(.2), day(.5), [`module:${module.id}`, ...keys.filter(hasQuantity), ...dependencyIds('source-material', 'device-access')])
  }
  const extras: Record<string, string> = { workflows: 'Configure workflows', biDashboards: 'Set up BI dashboards', aiReviewParameters: 'Configure AI review parameters', languages: 'Configure languages', other: 'Configure additional agreed items' }
  for (const [key, title] of Object.entries(extras)) {
    if (key === 'other' && scope.modules.some(m => m.id === 'other' && m.inScope === 'yes')) continue
    if (scope.volumes.some(v => v.key === key && isSpecified(v.quantity))) add(title, [quantities([key]), cutoff].filter(Boolean).join('\n'), day(.2), day(.5), [key, ...dependencyIds('source-material', 'device-access')])
  }
  for (const volume of scope.volumes.filter(v => v.key.startsWith('custom-') && isSpecified(v.quantity))) {
    add(`Configure ${volume.label}`, [quantities([volume.key]), cutoff].filter(Boolean).join('\n'), day(.2), day(.5), [volume.key, ...dependencyIds('source-material', 'device-access')])
  }
  add('Validate configured scope', ['Check each included product and quantity against the COF scope. Record delivered quantities and any gaps before rollout.', conditions?.exclusions.length ? `Excluded work: ${conditions.exclusions.join('; ')}.` : '', conditions?.clauses.changeControl && !cofConditionWarnings(conditions).length ? 'Additional items or quantities require a Change Request (CRF) or Professional Services. Keep those requests separate from the signed scope.' : ''].filter(Boolean).join('\n'), day(.53), day(.63), ['scope-review'])
  if (!isTrainingExcluded(scope.training.batches)) {
    add(`Complete training${isSpecified(scope.training.batches) ? ` (Batches: ${scope.training.batches})` : ''}`, `Audience: ${scope.training.audience || 'to confirm'}\nBatches: ${scope.training.batches || 'to confirm'}\nLanguages: ${scope.training.languages || 'to confirm'}${isSpecified(scope.training.notes) ? `\n${scope.training.notes}` : ''}${dependencyIds('trainer-nominations').length ? '\nUse the trainer nominations and device access recorded in Dependencies.' : ''}`, day(.67), day(.8), ['training', ...dependencyIds('trainer-nominations', 'device-access')])
  }
  add('Go-live and rollout check', 'Confirm readiness, record the rollout date and check the first completed activities.', day(.83), day(.93), ['rollout'])
  if (conditions?.goLiveReportRequired) add('Complete the Go-Live Report', 'Record what was configured against the signed scope, delivered quantities, outstanding dependencies and items moved to Professional Support. Record the report reference before closing implementation. The subscription term starts as stated in the COF.', total, total, ['go-live-report'])
  add('Close implementation and hand over', `Record delivered quantities, outstanding items and the internal handover owner.${conditions?.goLiveReportRequired ? ' Complete the Go-Live Report first.' : ''}`, total, total, ['handover'])
  return steps
}
