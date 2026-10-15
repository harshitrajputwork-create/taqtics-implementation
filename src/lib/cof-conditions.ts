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

function compact(value: string): string { return value.replace(/\s+/g, ' ').trim() }
function comparable(value: string): string {
  return compact(value).toLowerCase().replace(/[‘’]/g, "'").replace(/[‐‑–—]/g, '-').replace(/\bimplementation\b/g, 'onboarding').replace(/\.$/, '')
}
function recognized(value: string, field: keyof typeof TEMPLATE): boolean {
  return comparable(value) === comparable(TEMPLATE[field])
}
function fromClauses(clauses: CofConditions['clauses']): CofConditions {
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
  const start = lines.findIndex(line => /^(?:\d+[.)]?\s*)?HOW (?:ONBOARDING|IMPLEMENTATION) WORKS$/i.test(compact(line)))
  const end = lines.findIndex((line, index) => index > start && /^(?:\d+[.)]?\s*)?SIGNATURES$/i.test(compact(line)))
  const section = start < 0 ? '' : lines.slice(start + 1, end < 0 ? undefined : end).join('\n')
  const numbered = Array.from(section.matchAll(/^\s*(\d+)[.)]\s+([\s\S]*?)(?=^\s*\d+[.)]\s+|$(?![\s\S]))/gm))
  const byNumber = (number: number) => {
    const matches = numbered.filter(match => Number(match[1]) === number)
    return matches.length === 1 ? compact(matches[0][2]) : ''
  }
  const fees = lines.filter(line => /^Start(?:\t|\s{2,}|\s*:\s*)/i.test(line.trim()))
  const clauses: CofConditions['clauses'] = {
    fee: fees.length === 1 ? compact(fees[0].replace(/^\s*Start(?:\t|\s{2,}|\s*:\s*)/i, '')) : '',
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

export function validateCofConditions(value: unknown): CofConditions {
  const invalid = () => new Error('COF workflow conditions are invalid. Upload the signed COF again.')
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  const data = value as Record<string, unknown>
  if (data.version !== 1 || typeof data.feeBeforeKickoff !== 'boolean' || typeof data.startOnFeeReceipt !== 'boolean' || typeof data.goLiveReportRequired !== 'boolean' || !['professional_support_no_extension', 'review_required'].includes(String(data.lateSubmissionPolicy))) throw invalid()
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
  if (!conditions) return ['The COF workflow conditions have not been captured. Upload the complete signed scope sheet before creating the client.']
  const warnings: string[] = []
  if (!conditions.feeBeforeKickoff || !conditions.startOnFeeReceipt) warnings.push('Review the signed COF start condition: the fee receipt rule is missing or differs from the supported scope sheet.')
  if (conditions.dependencies.length !== DEPENDENCIES.length) warnings.push('Review the client dependencies clause in the signed COF; the required inputs could not be confirmed.')
  if (conditions.lateSubmissionPolicy !== 'professional_support_no_extension') warnings.push('Review the signed COF late submission clause; the support hours and fixed period rule could not be confirmed.')
  if (conditions.exclusions.length !== EXCLUSIONS.length) warnings.push('Review the exclusions in the signed COF; the excluded work could not be confirmed.')
  if (!conditions.goLiveReportRequired) warnings.push('Review the Go-Live Report clause in the signed COF; the reporting requirement could not be confirmed.')
  if (!recognized(conditions.clauses.changeControl, 'changeControl')) warnings.push('Review the signed COF change control terms; additional or modified conditions need review before this workflow can be used.')
  return warnings
}

export function assertCofConditionsReady(conditions?: CofConditions): void {
  if (conditions) validateCofConditions(conditions)
  const warnings = cofConditionWarnings(conditions)
  if (warnings.length) throw new Error(`${warnings.join(' ')} Creation is blocked until the signed terms are supported; do not replace them with default conditions.`)
}
