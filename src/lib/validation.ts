import type { DemoCredential } from './types'

export function requiredText(value: unknown, label: string, maxLength = 10000): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`)
  const text = value.trim()
  if (text.length > maxLength) throw new Error(`${label} must be ${maxLength} characters or fewer.`)
  return text
}

export function dateOnly(value: unknown, label: string, optional = true): string | null {
  if (optional && (value === null || value === undefined || value === '')) return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${label} must be a valid date.`)
  const parsed = new Date(`${value}T00:00:00Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new Error(`${label} must be a valid date.`)
  return value
}

export function httpUrl(value: unknown, label: string): string | null {
  if (value === null || value === undefined || value === '') return null
  const text = requiredText(value, label, 2048)
  let url: URL
  try { url = new URL(text) } catch { throw new Error(`${label} must start with https:// or http://.`) }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error(`${label} must start with https:// or http://.`)
  return url.toString()
}

export function dayRange(value: unknown): { startDay: number; endDay: number } | null {
  // Length cap first, and no two whitespace loops can split the same run of spaces.
  if (typeof value !== 'string' || value.length > 30) return null
  const match = value.trim().match(/^D?\s*(\d{1,4})(?:\s*[-–—]\s*(?:D\s*)?(\d{1,4}))?$/i)
  if (!match) return null
  const startDay = Number(match[1]), endDay = Number(match[2] ?? match[1])
  if (startDay < 1 || endDay < startDay || endDay > 3660) return null
  return { startDay, endDay }
}

export function normalizedDayRange(value: unknown): string {
  const parsed = dayRange(value)
  if (!parsed) throw new Error('Day range must be a day or an ordered range, such as D1 or D2–D5.')
  return parsed.startDay === parsed.endDay ? `D${parsed.startDay}` : `D${parsed.startDay}–D${parsed.endDay}`
}

/** Demo logins as saved: a bounded list of string fields, so a bad value cannot break the trial page. */
export function demoCredentials(value: unknown): DemoCredential[] {
  if (!Array.isArray(value) || value.length > 500) throw new Error('Save up to 500 demo logins.')
  return value.map(row => {
    const extra: unknown = row?.extra ?? {}
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || typeof row.password !== 'string' || row.id.length > 500 || row.password.length > 500
      || !extra || typeof extra !== 'object' || Array.isArray(extra) || Object.keys(extra).length > 20
      || Object.entries(extra).some(([key, text]) => key.length > 100 || typeof text !== 'string' || text.length > 500)) {
      throw new Error('Each demo login needs an ID, a password and column values of up to 500 characters.')
    }
    return { id: row.id, password: row.password, extra: extra as Record<string, string> }
  })
}

/** Reads stored demo logins defensively: rows that are not objects are skipped. */
export function readDemoCredentials(value: unknown): DemoCredential[] {
  return (Array.isArray(value) ? value : []).filter(row => row && typeof row === 'object').map(row => ({
    id: String(row.id ?? ''),
    password: String(row.password ?? ''),
    extra: Object.fromEntries(Object.entries(row.extra && typeof row.extra === 'object' ? row.extra : {}).map(([key, text]) => [key, String(text ?? '')])),
  }))
}

export function safeReturnPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u001f]/.test(value)) return '/dashboard'
  return value
}

/** Optional email: blank becomes null, anything else must look like an address. */
export function optionalEmail(value: unknown, label: string): string | null {
  if (value === null || value === undefined || value === '') return null
  const email = typeof value === 'string' ? value.trim() : ''
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(`${label} must be a valid email address.`)
  return email
}
