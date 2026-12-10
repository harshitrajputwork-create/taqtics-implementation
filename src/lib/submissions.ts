import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Live submissions: Taqtics posts each process submission to our webhook (Admin config → Webhook
 * Configurations → PROCESS Settings). One URL per Taqtics account (subdomain), carrying that account's key.
 * The payload's key names aren't documented, so fields are found by name wherever they sit, and the raw
 * JSON is kept so the mapping can improve later.
 */

export const SUBMISSION_MAX_BYTES = 1_000_000

/** A Taqtics subdomain as used in account URLs: impl3 in https://impl3.taqtics.co/. */
export function isSubdomain(value: string | null | undefined): value is string {
  return !!value && /^[a-z0-9-]{1,63}$/.test(value)
}

/** The Taqtics subdomain of an account URL, or null when it isn't a {subdomain}.taqtics.co address. */
export function taqticsSubdomain(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const host = new URL(url).hostname.toLowerCase()
    const match = host.match(/^([a-z0-9-]{1,63})\.taqtics\.co$/)
    return match ? match[1] : null
  } catch { return null }
}

/** The account's webhook key: an HMAC of the subdomain, so each account's URL works for that account only. */
export function webhookKey(subdomain: string, secret: string): string {
  return createHmac('sha256', secret).update(`taqtics-webhook:v1:${subdomain}`).digest('hex').slice(0, 40)
}

export function validWebhookKey(subdomain: string, key: string | null | undefined, secret: string): boolean {
  if (!key) return false
  const expected = Buffer.from(webhookKey(subdomain, secret))
  const given = Buffer.from(key)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export interface SubmissionFields {
  formId: string | null
  processTitle: string | null
  storeName: string | null
  userName: string | null
  userEmail: string | null
  submittedOn: string | null
  status: string | null
  compliance: number | null
  score: number | null
  maxScore: number | null
  nonCompliances: number | null
  actionPoints: number | null
  submissionIndex: string | null
}

// Field names as Taqtics may send them, compared without case, spaces or punctuation ("Store Name" = storeName).
const NAMES: Record<keyof SubmissionFields, string[]> = {
  formId: ['formid', 'formcode', 'processcode', 'processid'],
  processTitle: ['title', 'processtitle', 'processname', 'formtitle', 'formname', 'checklistname'],
  storeName: ['storename', 'store', 'storetitle'],
  userName: ['username', 'submittedby', 'submittedbyname', 'createdbyname', 'auditorname'],
  userEmail: ['email', 'useremail', 'submittedbyemail'],
  submittedOn: ['submissiondate', 'submittedat', 'submittedon', 'submissiontime', 'createdat'],
  status: ['status', 'submissionstatus'],
  compliance: ['compliance', 'compliancepercentage', 'compliancepercent', 'compliancescore'],
  score: ['totalscore', 'score'],
  maxScore: ['maxscore', 'maximumscore', 'totalmaxscore'],
  nonCompliances: ['noncompliances', 'noncompliancecount', 'noncompliance'],
  actionPoints: ['actionpointcount', 'actionpointscount', 'actionpoints'],
  submissionIndex: ['submissionindex', 'submissionid', 'submissionno', 'submissionnumber'],
}
const NUMERIC = new Set<keyof SubmissionFields>(['compliance', 'score', 'maxScore', 'nonCompliances', 'actionPoints'])

const norm = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Plain values by normalised key, from the top level first, then nested objects (not arrays: those are per question). */
function plainValues(payload: unknown): Map<string, string | number> {
  const found = new Map<string, string | number>()
  let level: unknown[] = [payload]
  for (let depth = 0; depth < 4 && level.length; depth++) {
    const next: unknown[] = []
    for (const node of level) {
      if (!node || typeof node !== 'object' || Array.isArray(node)) continue
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        const k = norm(key)
        if ((typeof value === 'string' && value.trim()) || (typeof value === 'number' && Number.isFinite(value))) { if (!found.has(k)) found.set(k, typeof value === 'string' ? value.trim() : value) }
        else if (value && typeof value === 'object' && !Array.isArray(value)) next.push(value)
      }
    }
    level = next
  }
  return found
}

function toNumber(value: string | number | undefined): number | null {
  if (value === undefined) return null
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[%,\s]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** The fields the tracker shows, found in a submission payload. Missing ones are null. */
export function readSubmission(payload: unknown): SubmissionFields {
  const values = plainValues(payload)
  const out = {} as Record<keyof SubmissionFields, string | number | null>
  for (const field of Object.keys(NAMES) as (keyof SubmissionFields)[]) {
    const hit = NAMES[field].map(name => values.get(name)).find(v => v !== undefined)
    out[field] = NUMERIC.has(field) ? toNumber(hit) : hit === undefined ? null : String(hit).slice(0, 500)
  }
  if (typeof out.compliance === 'number' && (out.compliance < 0 || out.compliance > 1000)) out.compliance = null
  return out as unknown as SubmissionFields
}

/** Identifies a submission so a repeat delivery is stored once: form + submission index, else the body itself. */
export function dedupeKey(fields: SubmissionFields, rawBody: string): string {
  if (fields.formId && fields.submissionIndex) return `form:${fields.formId}#${fields.submissionIndex}`
  return `sha256:${createHash('sha256').update(rawBody).digest('hex')}`
}
