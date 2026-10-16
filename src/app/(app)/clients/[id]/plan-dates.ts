export function localDateInput(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function parsePlanDayRange(range: string): { startDay: number; endDay: number } | null {
  if (range.length > 30) return null
  const match = /^d?(\d{1,4})\s*(?:[-–—]\s*d?(\d{1,4}))?$/i.exec(range.trim())
  if (!match) return null
  const startDay = Number(match[1])
  const endDay = Number(match[2] ?? match[1])
  if (startDay < 1 || endDay < startDay || endDay > 3650) return null
  return { startDay, endDay }
}

export function dateDayDifference(start: string, end: string): number {
  const first = Date.parse(`${start}T00:00:00Z`)
  const last = Date.parse(`${end}T00:00:00Z`)
  return Math.round((last - first) / 86_400_000)
}
