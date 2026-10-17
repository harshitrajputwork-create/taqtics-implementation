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

const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const addDaysIso = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`

/** Planned dates from Day 1, and how the task finished against them; null without a Day 1 or a day range. */
export function plannedVsActual(dayOne: string | null, range: string, status: string, completed: string | null, today = localDateInput()):
  { planned: string; outcome: string | null; late: boolean } | null {
  const parsed = dayOne ? parsePlanDayRange(range) : null
  if (!dayOne || !parsed) return null
  const start = addDaysIso(dayOne, parsed.startDay - 1), end = addDaysIso(dayOne, parsed.endDay - 1)
  const planned = `Planned ${start === end ? shortDate(start) : `${shortDate(start)} – ${shortDate(end)}`}`
  if (status === 'done' && completed) {
    const diff = dateDayDifference(end, completed)
    return { planned, outcome: `Done ${shortDate(completed)} · ${diff === 0 ? 'on time' : diff < 0 ? `${days(-diff)} early` : `${days(diff)} late`}`, late: diff > 0 }
  }
  const overdue = dateDayDifference(end, today)
  return { planned, outcome: status !== 'done' && overdue > 0 ? `${days(overdue)} overdue` : null, late: status !== 'done' && overdue > 0 }
}
