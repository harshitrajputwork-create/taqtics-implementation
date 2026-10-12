import { parseCofConditions } from './cof-conditions'
import { buildScopePlan } from './cof-plan'
import type { CofScope, CofSource } from './cof-types'
import type { Client, PlanStep } from './types'
import { getImplementationEnd, getScopeDeliverables, type DeliveryRecord, type ClientDependency, type GoLiveReport } from './cof-workflow'

// Illustrative data only. The unsigned demo COF is never recorded as a signed client.
const excerpt = `Start\tWorks begin on the day the onboarding fee is received
6. HOW ONBOARDING WORKS
1. The quantities above are the agreed scope. Additional items or quantities are handled through a Change Request (CRF) or Professional Services.
2. The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer nominations and device access when Taqtics asks for them.
3. Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period is completed later under the Client's monthly Professional Support hours. This does not extend the Onboarding Period.
4. Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch, hardware or network setup, and languages not listed above.
5. At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured. The Subscription Term starts as set out in the COF.
6. This document records scope only. It does not change the COF, MSA or Terms.
7. SIGNATURES`

export function getMockCofWorkflow(id: string) {
  if (!['demo-cof-workflow', 'demo-cof-report'].includes(id)) return null
  const complete = id === 'demo-cof-report'
  const offset = (days: number) => {
    const value = new Date(); value.setUTCDate(value.getUTCDate() + days)
    return value.toISOString().slice(0, 10)
  }
  const receipt = complete ? offset(-30) : null
  const scope: CofScope = {
    version: 1, reference: 'DEMO-WORKFLOW-EXAMPLE', implementationDays: 30,
    client: { name: complete ? 'DEMO · Go-Live Report' : 'DEMO · COF workflow', country: 'India', accountUrl: '', salesSpoc: 'Demo team' },
    contacts: { clientSpoc: 'Demo client lead', projectManager: 'Demo implementation owner' },
    modules: [{ id: 'tasks', label: 'Tasks & Checklists', inScope: 'yes', notes: 'Daily opening and closing checklists' }],
    volumes: [
      { key: 'locations', label: 'Locations', quantity: '10', notes: '' },
      { key: 'checklistTemplates', label: 'Checklist Templates', quantity: 'Up to 10', notes: '' },
      { key: 'corporateUsers', label: 'Corporate User IDs', quantity: '10', notes: '' },
      { key: 'locationUsers', label: 'Location User IDs', quantity: '10', notes: '' },
    ],
    training: { audience: 'Store managers', batches: '1', languages: 'English', notes: '' },
    conditions: parseCofConditions(excerpt),
  }
  const source: CofSource = { kind: 'upload', fileName: 'Illustrative workflow — no signed document', mimeType: 'application/pdf', sha256: '', annexure: 'Demo conditions', excerpt }
  const delivery: DeliveryRecord = { client_id: id, conditions: scope.conditions!, fee_received_on: receipt, fee_reference: complete ? 'DEMO receipt — example only' : null, fee_recorded_at: complete ? `${receipt}T10:00:00Z` : null, fee_recorded_by: complete ? 'dev-user-1' : null }
  const dependencies: ClientDependency[] = scope.conditions!.dependencies.map((dependency, index) => ({
    id: `${id}-${dependency.id}`, client_id: id, dependency_key: dependency.id, label: dependency.label,
    requested_on: complete ? receipt : null, due_on: complete ? offset(-28 + index) : null,
    received_on: complete ? offset(-29 + index) : null, reference: complete ? `DEMO material receipt ${index + 1}` : null,
    notes: complete && dependency.id === 'source-material' ? 'Eight checklist formats received. The two remaining formats were not supplied within the period; remaining configuration uses Professional Support hours.' : null,
  }))
  const steps: PlanStep[] = buildScopePlan(scope).map((step, index) => ({ ...step, id: `${id}-step-${index + 1}`, client_id: id, status: complete ? (step.scope_item_ids.includes('module:tasks') ? 'in_progress' : 'done') : 'not_started', real_date_completed: complete && !step.scope_item_ids.includes('module:tasks') ? offset(-1) : null, notes: null, notes_client_visible: false, created_at: `${offset(-31)}T10:00:00Z` }))
  const report: GoLiveReport | null = complete ? {
    id: 'demo-report', client_id: id, created_by: 'dev-user-1', created_at: `${offset(-1)}T16:00:00Z`,
    report: {
      scope, source, conditions: scope.conditions!, fee_received_on: receipt!, fee_reference: delivery.fee_reference!, period_end: getImplementationEnd(receipt, 30)!,
      summary: 'Configured 10 locations, 20 user accounts and eight checklist templates. One training batch completed in English.',
      deliveries: getScopeDeliverables(scope).map(item => ({ ...item, delivered: item.key.startsWith('module:') ? 'Configured' : item.key === 'volume:checklistTemplates' ? '8' : item.agreed.replace(/^Up to /i, ''), notes: item.key === 'volume:checklistTemplates' || item.key.startsWith('module:') ? 'Two formats were not supplied by the cutoff. Their configuration will use monthly Professional Support hours.' : '' })),
      outstanding: 'Two checklist formats remain with the client. Configure them under monthly Professional Support hours once received. The signed implementation period is unchanged.',
      dependencies, steps,
    },
  } : null
  const client: Client = {
    id, name: scope.client.name, industry: 'Retail', company_size: '10 locations', owner_id: 'dev-user-1', status: 'on_track', status_override: null,
    kickoff_date: receipt, handover_date: null, handed_over_to_kam: null, is_handed_over: false,
    notes: 'Illustrative workflow data. No real signed client or payment is recorded.', last_activity_at: new Date().toISOString(), created_at: `${offset(-31)}T10:00:00Z`, created_by: 'dev-user-1',
    ticket_size: 'Medium', sales_spoc: 'Demo team', country: 'India', modules: ['Tasks & Checklists'], account_url: null, weekly_offs: 'Sun', tz_offset: null, billing_type: null,
    owner: { id: 'dev-user-1', full_name: 'Demo implementation owner', email: 'demo@example.com', avatar_url: null, role: 'admin', created_at: '2026-09-01T00:00:00Z' }, plan_steps: steps,
  }
  return { scope, source, delivery, dependencies, report, steps, client }
}
