import type { CofConditions } from './cof-types'

const DEPENDENCIES = [
  { id: 'client-spoc', label: 'Client SPOC' },
  { id: 'source-material', label: 'Source material (SOPs, checklists and audit formats)' },
  { id: 'user-details', label: 'User details' },
  { id: 'trainer-nominations', label: 'Trainer nominations' },
  { id: 'device-access', label: 'Device access' },
] as const

const EXCLUSIONS = [
  'On-site visits',
  'Custom development',
  'Integrations',
  'Writing SOP or checklist content from scratch',
  'Hardware or network setup',
  'Languages not listed in the signed scope',
] as const

const TEMPLATE = {
  fee: 'Works begin on the day the onboarding fee is received',
  dependencies: 'The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer nominations and device access when Taqtics asks for them.',
  lateSubmissions: "Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period is completed later under the Client's monthly Professional Support hours. This does not extend the Onboarding Period.",
  exclusions: 'Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch, hardware or network setup, and languages not listed above.',
  goLiveReport: 'At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured. The Subscription Term starts as set out in the COF.',
  changeControl: 'The quantities above are the agreed scope. Additional items or quantities are handled through a Change Request (CRF) or Professional Services.',
} as const

// The November 2026 scope sheet replaced "How Onboarding Works" with Sections 4-7. It has no late-inputs
// rule; the Go-Live Report remains the record of Section 7 (Configuration Validation).
// Device access (clause f) is not tracked as an input for these clients.
const DEPENDENCIES_V2 = [
  { id: 'configuration-data', label: 'Configuration and data requirements' },
  ...DEPENDENCIES.filter(item => item.id !== 'device-access'),
] as const

const EXCLUSIONS_V2 = [
  'On-site visits or travel',
  'Custom software development',
  'API or bespoke integrations',
  'Bespoke reports, dashboards or functionality',
  'Writing SOPs, checklist content or other Client content from scratch',
  'Hardware procurement or device setup',
  'Network configuration or remediation at Client locations',
  'Modules, features or products not in scope',
  'Configuration volumes above the agreed quantities',
  'Other requirements materially outside the agreed scope',
] as const

const SECTIONS_V2 = [
  ['changeControl', 'Configuration Activities', 'Subject to the scope identified in this Scope Sheet, the configuration activities may include: (a) creation and configuration of applicable Locations and organisational structures; (b) creation and configuration of User accounts and applicable User hierarchies; (c) configuration of agreed use cases, processes and workflows; (d) configuration of checklists, audit templates, issue categories and related operational components; (e) configuration of dashboards and reporting features included within the agreed scope; (f) configuration of applicable language, content and Platform settings; (g) configuration of agreed AI Review / VM templates, where applicable; and (h) review and validation of the configured Platform with the Client prior to training and launch. The specific configuration activities shall be limited to the modules, quantities and requirements identified in this Scope Sheet and shall not include Professional Services or other out-of-scope work unless expressly agreed in writing.'],
  ['exclusions', 'Out-of-Scope Items', 'The following items are outside the scope recorded in this Scope Sheet and may be addressed separately through the applicable CRF or Professional Services process, as applicable: (a) on-site visits or travel; (b) custom software development; (c) API integrations or bespoke integrations; (d) bespoke reports, dashboards or functionality not included in the agreed scope; (e) authoring of SOPs, checklist content or other substantive Client content from scratch; (f) hardware procurement or device setup; (g) network configuration or remediation at Client locations; (h) configuration of modules, features or products not identified as being in scope; (i) configuration volumes exceeding the quantities identified in this Scope Sheet; and (j) any other requirement materially outside the agreed configuration scope.'],
  ['dependencies', 'Client Dependencies', 'The Client shall provide such information, access, personnel and other inputs reasonably required by Taqtics to undertake the configuration and rollout activities, including: (a) completed configuration and data requirements reasonably requested by Taqtics; (b) a designated Client SPOC responsible for coordinating implementation activities and obtaining required decisions and approvals; (c) relevant source materials required for configuration of checklists, audits, workflows and other agreed items; (d) required User information and access details necessary for User creation and configuration; (e) nominated trainers and relevant trainee groups for scheduled training sessions; and (f) devices, connectivity, access permissions and other Client-side technical requirements necessary for configuration, testing, training and launch. The Client shall provide such information, approvals, access and other dependencies within the timelines reasonably requested by Taqtics to facilitate implementation.'],
  ['goLiveReport', 'Configuration Validation', 'Following completion of the applicable configuration activities, Taqtics shall make the configured Platform available to the Client for review and validation. The Client shall review the configured Platform and provide its comments, corrections or approvals within a reasonable period communicated by Taqtics. Comments relating to configuration items within the agreed scope shall be considered by Taqtics for incorporation as part of the implementation. Any requirement that constitutes a material change to, or falls outside, the agreed configuration scope may be addressed separately through the applicable CRF or Professional Services process, as applicable.'],
] as const

function compact(value: string): string { return value.replace(/\s+/g, ' ').trim() }
function comparable(value: string): string {
  return compact(value).toLowerCase().replace(/[‘’]/g, "'").replace(/[‐‑–—]/g, '-').replace(/\bimplementation\b/g, 'onboarding').replace(/\.$/, '')
}
function recognized(value: string, field: keyof typeof TEMPLATE): boolean {
  return comparable(value) === comparable(TEMPLATE[field])
}
/** True when the clauses are exactly the November 2026 template's Sections 4-7, with no late-inputs clause. */
function isTemplateV2(clauses: CofConditions['clauses']): boolean {
  return clauses.lateSubmissions === '' && SECTIONS_V2.every(([field, , text]) => comparable(clauses[field]) === comparable(text))
}
function fromClauses(clauses: CofConditions['clauses']): CofConditions {
  if (isTemplateV2(clauses)) return {
    version: 1,
    feeBeforeKickoff: recognized(clauses.fee, 'fee'),
    startOnFeeReceipt: recognized(clauses.fee, 'fee'),
    dependencies: DEPENDENCIES_V2.map(item => ({ ...item })),
    lateSubmissionPolicy: 'not_in_cof',
    exclusions: [...EXCLUSIONS_V2],
    goLiveReportRequired: true,
    clauses,
  }
  return {
    version: 1,
    feeBeforeKickoff: recognized(clauses.fee, 'fee'),
    startOnFeeReceipt: recognized(clauses.fee, 'fee'),
    dependencies: recognized(clauses.dependencies, 'dependencies') ? DEPENDENCIES.map(item => ({ ...item })) : [],
    lateSubmissionPolicy: recognized(clauses.lateSubmissions, 'lateSubmissions') ? 'professional_support_no_extension' : 'review_required',
    exclusions: recognized(clauses.exclusions, 'exclusions') ? [...EXCLUSIONS] : [],
    goLiveReportRequired: recognized(clauses.goLiveReport, 'goLiveReport'),
    clauses,
  }
}

/** Recognises complete supported COF clauses, never fragments or guessed obligations. */
export function parseCofConditions(excerpt: string): CofConditions {
  const lines = excerpt.replace(/\r/g, '').split('\n')
  const fees = lines.filter(line => /^Start(?:\t|\s{2,}|\s*:\s*)/i.test(line.trim()))
  const fee = fees.length === 1 ? compact(fees[0].replace(/^\s*Start(?:\t|\s{2,}|\s*:\s*)/i, '')) : ''
  const v2 = parseSectionsV2(lines, fee)
  if (v2) return fromClauses(v2)
  const start = lines.findIndex(line => /^(?:\d+[.)]?\s*)?HOW (?:ONBOARDING|IMPLEMENTATION) WORKS$/i.test(compact(line)))
  const end = lines.findIndex((line, index) => index > start && /^(?:\d+[.)]?\s*)?SIGNATURES$/i.test(compact(line)))
  const section = start < 0 ? '' : lines.slice(start + 1, end < 0 ? undefined : end).join('\n')
  const numbered = Array.from(section.matchAll(/^\s*(\d+)[.)]\s+([\s\S]*?)(?=^\s*\d+[.)]\s+|$(?![\s\S]))/gm))
  const byNumber = (number: number) => {
    const matches = numbered.filter(match => Number(match[1]) === number)
    return matches.length === 1 ? compact(matches[0][2]) : ''
  }
  const clauses: CofConditions['clauses'] = {
    fee,
    dependencies: byNumber(2),
    lateSubmissions: byNumber(3),
    exclusions: byNumber(4),
    goLiveReport: byNumber(5),
    changeControl: byNumber(1),
  }
  // Extra conditions or edits to the scope-only clause require review too. They may override an earlier rule.
  const scopeOnly = 'This document records scope only. It does not change the COF, MSA or Terms.'
  if (numbered.length !== 6 || comparable(byNumber(6)) !== comparable(scopeOnly) || compact(section.replace(/^\s*\d+[.)]\s+[\s\S]*$/m, ''))) {
    clauses.changeControl = compact(section)
  }
  return fromClauses(clauses)
}

/**
 * Sections 4-7 of the November 2026 scope sheet, in order, each heading once and nothing after Section 7
 * but the closing "No signature" line. Anything else returns null and the sheet is read as the older template.
 */
function parseSectionsV2(lines: string[], fee: string): CofConditions['clauses'] | null {
  const heading = (title: string) => lines.flatMap((line, index) => new RegExp(`^\\d+\\.\\s*${title.replace(/-/g, '\\-')}$`, 'i').test(compact(line)) ? [index] : [])
  const starts = SECTIONS_V2.map(([, title]) => heading(title))
  if (starts.some(found => found.length !== 1) || starts.some((found, i) => i > 0 && found[0] <= starts[i - 1][0])) return null
  const tail = lines.slice(starts[3][0] + 1)
  const closing = tail.findIndex(line => /^No signature by the Client is required/i.test(compact(line)))
  if (closing >= 0 && tail.slice(closing + 1).some(line => compact(line))) return null
  const clauses = { fee, dependencies: '', lateSubmissions: '', exclusions: '', goLiveReport: '', changeControl: '' } as CofConditions['clauses']
  SECTIONS_V2.forEach(([field], i) => {
    const end = i < 3 ? starts[i + 1][0] : starts[3][0] + 1 + (closing >= 0 ? closing : tail.length)
    clauses[field] = compact(lines.slice(starts[i][0] + 1, end).join(' '))
  })
  return clauses
}

export function validateCofConditions(value: unknown): CofConditions {
  const invalid = () => new Error('The COF terms are invalid. Upload the signed COF again.')
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  const data = value as Record<string, unknown>
  if (data.version !== 1 || typeof data.feeBeforeKickoff !== 'boolean' || typeof data.startOnFeeReceipt !== 'boolean' || typeof data.goLiveReportRequired !== 'boolean' || !['professional_support_no_extension', 'not_in_cof', 'review_required'].includes(String(data.lateSubmissionPolicy))) throw invalid()
  if (!data.clauses || typeof data.clauses !== 'object' || Array.isArray(data.clauses)) throw invalid()
  const rawClauses = data.clauses as Record<string, unknown>
  const clauses = {} as CofConditions['clauses']
  for (const key of Object.keys(TEMPLATE) as (keyof CofConditions['clauses'])[]) {
    if (typeof rawClauses[key] !== 'string' || rawClauses[key].length > 24000) throw invalid()
    clauses[key] = compact(rawClauses[key])
  }
  const result = fromClauses(clauses)
  if (!Array.isArray(data.dependencies) || !Array.isArray(data.exclusions) || data.dependencies.length > 20 || data.exclusions.length > 20) throw invalid()
  const dependencies = data.dependencies.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw invalid()
    const row = item as Record<string, unknown>
    if (typeof row.id !== 'string' || typeof row.label !== 'string') throw invalid()
    return { id: row.id, label: row.label }
  })
  if (data.exclusions.some(item => typeof item !== 'string') || JSON.stringify(dependencies) !== JSON.stringify(result.dependencies) || JSON.stringify(data.exclusions) !== JSON.stringify(result.exclusions) || data.feeBeforeKickoff !== result.feeBeforeKickoff || data.startOnFeeReceipt !== result.startOnFeeReceipt || data.goLiveReportRequired !== result.goLiveReportRequired || data.lateSubmissionPolicy !== result.lateSubmissionPolicy) throw invalid()
  return result
}

export function cofConditionWarnings(conditions?: CofConditions): string[] {
  if (!conditions) return ['The COF terms were not read. Upload the complete signed scope sheet.']
  const warnings: string[] = []
  if (!conditions.feeBeforeKickoff || !conditions.startOnFeeReceipt) warnings.push('Review the signed COF start condition: the fee receipt rule is missing or differs from the supported scope sheet.')
  if (isTemplateV2(conditions.clauses)) return warnings
  if (conditions.dependencies.length !== DEPENDENCIES.length) warnings.push('Review the client dependencies clause in the signed COF; the required inputs could not be confirmed.')
  if (conditions.lateSubmissionPolicy !== 'professional_support_no_extension') warnings.push('Review the signed COF late submission clause; the support hours and fixed period rule could not be confirmed.')
  if (conditions.exclusions.length !== EXCLUSIONS.length) warnings.push('Review the exclusions in the signed COF; the excluded work could not be confirmed.')
  if (!conditions.goLiveReportRequired) warnings.push('Review the Go-Live Report clause in the signed COF; the reporting requirement could not be confirmed.')
  if (!recognized(conditions.clauses.changeControl, 'changeControl')) warnings.push('Review the signed COF change control terms; they include extra or changed conditions.')
  return warnings
}

export function assertCofConditionsReady(conditions?: CofConditions): void {
  if (conditions) validateCofConditions(conditions)
  const warnings = cofConditionWarnings(conditions)
  if (warnings.length) throw new Error(`${warnings.join(' ')} Creation is blocked until these terms are supported.`)
}
