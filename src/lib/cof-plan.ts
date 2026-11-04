import type { CofScope, CofPlanStep, ScopeGroup, ScopeItem } from './cof-types'
import { cofConditionWarnings } from './cof-conditions'

export const SCOPE_GROUPS: { id: ScopeGroup; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'modules', label: 'Modules' },
  { id: 'product_addons', label: 'Product add-ons' },
  { id: 'platform_addons', label: 'Platform add-ons' },
]

function isSpecified(value: string): boolean {
  return !!value.trim() && !/^(?:[—–\-�●\s]+|n\/?a|not applicable|not included|no|none|0(?:\.0+)?|client to complete|to be (?:completed|confirmed).*|confirm|\[.*\]|\{.*\})$/i.test(value.trim()) && !/^(?:tbd|tbc|unknown|to confirm|pending|not specified|not stated)(?:\b.*)?$/i.test(value.trim())
}

export function scopeItemId(label: string): string {
  return label.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '')
}

/** What was agreed for a row: its quantity, or simply that it is included. */
export function itemAgreed(item: ScopeItem): string {
  return isSpecified(item.quantity) ? item.quantity : 'Included'
}

export function scopeWarnings(scope: CofScope): string[] {
  const warnings: string[] = []
  if (!scope.client.name.trim()) warnings.push('Client name is missing. Enter it before creating the client.')
  if (!scope.reference.trim()) warnings.push('The COF reference is missing. Confirm it against the document.')
  if (!scope.implementationDays) warnings.push('Onboarding period is missing. The proposed plan uses 30 days; enter the period from the COF.')
  if (!scope.items.some(item => item.included)) warnings.push('Mark at least one row as In scope.')
  warnings.push(...cofConditionWarnings(scope.conditions))
  return warnings
}

// Rows that come switched on with nothing to configure. They get no task of their own; kickoff covers them.
const NO_SETUP_ITEMS = new Set(['noticeboard', 'soc2-compliant-environment', 'enterprise-security-and-data-protection', 'auto-action-point-assignment'])
// Extra storage is just switched on, whatever its size ("Add-on Data Storage (100 GB /mo)").
const NO_SETUP_PREFIXES = ['add-on-data-storage', 'data-storage']
export const needsNoSetup = (item: Pick<ScopeItem, 'label'>) => {
  const id = scopeItemId(item.label)
  return NO_SETUP_ITEMS.has(id) || NO_SETUP_PREFIXES.some(prefix => id.startsWith(prefix))
}

const isSetupItem = (item: ScopeItem) => item.group === 'general' && /^locations?$|user ids?$/i.test(item.label.trim())

/** Proposes calendar-day ranges; quantities are agreed limits, never estimates of effort. */
export function buildScopePlan(scope: CofScope): CofPlanStep[] {
  const total = scope.implementationDays || 30
  const steps: CofPlanStep[] = []
  const day = (fraction: number) => Math.max(1, Math.min(total, Math.round(total * fraction)))
  const add = (name: string, description: string, start: number, end: number, ids: string[]) => {
    steps.push({ step_name: name, description, ideated_day_range: start === end ? `D${start}` : `D${start}–D${end}`, step_order: steps.length + 1, scope_item_ids: ids })
  }
  const named = (item: ScopeItem) => `${item.label}${isSpecified(item.quantity) ? ` (${item.quantity})` : ''}`
  const included = scope.items.filter(item => item.included)
  const inputs = scope.conditions.dependencies.map(item => item.label)
  const noSetup = included.filter(needsNoSetup)

  add('Kickoff and fee receipt', [`Review COF ${scope.reference || '(reference to confirm)'} with the team.`, 'Record the onboarding fee receipt. Day 1 is the receipt date.', scope.contacts.clientSpoc ? `Client SPOC: ${scope.contacts.clientSpoc}.` : '', scope.contacts.projectManager ? `Taqtics project manager: ${scope.contacts.projectManager}.` : '', noSetup.length ? `Included with no setup: ${noSetup.map(named).join(', ')}.` : ''].filter(Boolean).join('\n'), 1, 1, ['kickoff', ...noSetup.map(item => `item:${item.id}`)])
  add('Collect client inputs', [inputs.length ? `Ask the client for: ${inputs.join('; ')}.` : 'Ask the client for the inputs listed in the COF.', scope.conditions.lateSubmissionPolicy === 'not_in_cof' ? 'Follow up on anything still missing during the onboarding period.' : `Anything not supplied by Day ${total} is completed later under monthly Professional Support hours.`].join('\n'), 1, day(.15), ['client-inputs'])

  const setup = included.filter(isSetupItem)
  if (setup.length) add('Set up locations and users', setup.map(named).join('\n'), day(.1), day(.3), setup.map(item => `item:${item.id}`))
  const verbs: Record<ScopeGroup, string> = { general: 'Configure', modules: 'Configure', product_addons: 'Set up', platform_addons: 'Set up' }
  const windows: Record<ScopeGroup, [number, number]> = { general: [.2, .6], modules: [.2, .65], product_addons: [.4, .7], platform_addons: [.15, .7] }
  for (const item of included.filter(item => !isSetupItem(item) && !needsNoSetup(item))) {
    const [start, end] = windows[item.group]
    const title = `${verbs[item.group]} ${named(item)}`
    add(title.length <= 200 ? title : `${verbs[item.group]} ${item.label}`.slice(0, 200), `Agreed in the COF: ${itemAgreed(item)}.`, day(start), day(end), [`item:${item.id}`])
  }

  add('Train users', 'Train the users nominated by the client on the configured scope.', day(.7), day(.85), ['training'])
  add('Validate configuration against the COF', ['Check every in-scope row against what was configured. Note any gaps for the Go-Live Report.', 'Extra items or quantities need a Change Request (CRF) or Professional Services.'].join('\n'), day(.8), day(.9), ['validation'])
  add('Go-live', 'Confirm the go-live date and check the first completed activities.', day(.88), day(.95), ['rollout'])
  add('Prepare the Go-Live Report', scope.conditions.lateSubmissionPolicy === 'not_in_cof' ? 'Record what was configured against each in-scope row for the client to review and validate.' : 'Record what was configured against each in-scope row and any work moved to Professional Support.', total, total, ['go-live-report'])
  add('Hand over', 'Hand the account to the account manager once the Go-Live Report is saved.', total, total, ['handover'])
  return steps
}

// The database requires a task for each of these and for every in-scope row.
const REQUIRED_PLAN_REFS = ['kickoff', 'client-inputs', 'training', 'go-live-report', 'handover']

function requiredPlanRefs(scope: CofScope): Set<string> {
  return new Set([...scope.items.filter(item => item.included).map(item => `item:${item.id}`), ...REQUIRED_PLAN_REFS])
}

/** Steps added by hand, and generated steps nothing depends on, can be removed. */
export function isRemovableStep(step: CofPlanStep, scope: CofScope): boolean {
  const required = requiredPlanRefs(scope)
  return !step.scope_item_ids.some(ref => required.has(ref))
}

/**
 * Generated steps keep their scope links unchanged and appear at most once;
 * added steps carry none. Returns why the plan is unacceptable, or null.
 */
export function planScopeProblem(plan: CofPlanStep[], scope: CofScope): string | null {
  const generated = new Set(buildScopePlan(scope).filter(step => step.scope_item_ids.length).map(step => JSON.stringify(step.scope_item_ids)))
  const used = new Set<string>()
  for (const step of plan) {
    if (!step.scope_item_ids.length) continue
    const key = JSON.stringify(step.scope_item_ids)
    if (!generated.has(key) || used.has(key)) return 'Rebuild the plan from the signed scope. Task links to the scope cannot be changed.'
    used.add(key)
  }
  const present = new Set(plan.flatMap(step => step.scope_item_ids))
  if ([...requiredPlanRefs(scope)].some(ref => !present.has(ref))) return 'Keep a task for every in-scope row, and for kickoff, client inputs, training, the Go-Live Report and handover.'
  return null
}
