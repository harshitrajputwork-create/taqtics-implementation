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
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^D?\s*(\d+)(?:\s*[-–—]\s*D?\s*(\d+))?$/i)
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

export function safeReturnPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u001f]/.test(value)) return '/dashboard'
  return value
}
