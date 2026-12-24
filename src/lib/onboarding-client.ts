import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { ONBOARDING_LISTS } from '@/lib/onboarding'

// The client's side of a link. There is no sign-in: the token is checked here on every request, and the service role
// touches only that one link. See 20261224120000_onboarding_links.sql.

export const ONBOARDING_BUCKET = 'onboarding-files'
export const ONBOARDING_FILE_MAX_BYTES = 25 * 1024 * 1024
export const ONBOARDING_MAX_FILES = 200
/** Vercel takes at most 4.5 MB a request; the answers are gzipped, so this holds lists of tens of thousands of people. */
export const ONBOARDING_MAX_ANSWERS = 4_000_000
const FILE_TYPES = /\.(xlsx|xlsm|xls|csv|tsv|ods|pdf|docx|txt|md|png|jpe?g|webp)$/i

export const isToken = (token: string) => /^[0-9a-f]{32}$/.test(token)

/** The page is sandboxed, so its requests come from no origin. They carry no cookies; the token is the only access. */
export function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } })
}

type Link = { id: string; company: string; modules: string[]; version: number; opened_at: string | null; submitted_at: string | null; closed_at: string | null }

/** The open link for a token, or the reply to send instead. */
export async function openLink(token: string): Promise<{ link: Link; db: ReturnType<typeof createAdminClient> } | { refused: Response }> {
  if (!isToken(token)) return { refused: reply({ error: 'This link does not work.' }, 404) }
  const db = createAdminClient()
  const { data, error } = await db.from('onboarding_links').select('id, company, modules, version, opened_at, submitted_at, closed_at').eq('token', token).maybeSingle()
  if (error) { console.error('onboarding link', error.message); return { refused: reply({ error: 'Try again.' }, 500) } }
  if (!data) return { refused: reply({ error: 'This link does not work.' }, 404) }
  if (data.closed_at) return { refused: reply({ error: 'This link is closed.' }, 410) }
  return { link: data as Link, db }
}

/** The page sends JSON as text/plain, which a sandboxed page may post without a preflight. */
export async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try { const x = JSON.parse(await request.text()); return x && typeof x === 'object' && !Array.isArray(x) ? x : null } catch { return null }
}

const count = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 10_000_000 ? n : null)

/** Only known lists with whole numbers are kept; the page did the counting. */
export function cleanLists(value: unknown): Record<string, { rows: number; to_fix: number }> {
  const out: Record<string, { rows: number; to_fix: number }> = {}
  if (!value || typeof value !== 'object') return out
  for (const { key } of ONBOARDING_LISTS) {
    const x = (value as Record<string, { rows?: unknown; to_fix?: unknown } | undefined>)[key]
    const rows = count(x?.rows), to_fix = count(x?.to_fix)
    if (rows !== null && to_fix !== null) out[key] = { rows, to_fix }
  }
  return out
}

/** gzip starts with 1f 8b 08, which is H4sI in base64. */
export const isAnswers = (v: unknown): v is string => typeof v === 'string' && v.startsWith('H4sI') && /^[A-Za-z0-9+/]+={0,2}$/.test(v)

export function fileError(name: unknown, size: unknown): string | null {
  if (typeof name !== 'string' || !name.trim() || name.length > 255) return 'Give the file a shorter name.'
  if (!FILE_TYPES.test(name)) return 'Send it as Excel, CSV, PDF, Word, a photo or text.'
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) return 'The file is empty.'
  if (size > ONBOARDING_FILE_MAX_BYTES) return 'It is over 25 MB. Send it to your Taqtics contact.'
  return null
}
