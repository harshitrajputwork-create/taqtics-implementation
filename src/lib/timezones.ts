import { countryZones } from './countries'

// A country's UTC offset and current local time follow from its zones; nobody picks them.

function offsetMinutes(timeZone: string, at: Date) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(at).find(part => part.type === 'timeZoneName')?.value ?? 'GMT'
  const match = name.match(/GMT([+-])(\d{2}):(\d{2})/)
  return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0
}

const utc = (minutes: number) => minutes === 0 ? 'UTC' : `UTC${minutes < 0 ? '−' : '+'}${String(Math.floor(Math.abs(minutes) / 60)).padStart(2, '0')}:${String(Math.abs(minutes) % 60).padStart(2, '0')}`
const clock = (timeZone: string, at: Date) => new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(at)

/** "UTC+04:00 · 2:12 PM local time", or a range for countries with several zones; null for unknown countries. */
export function countryClock(country: string | null | undefined, at = new Date()): string | null {
  const zones = countryZones(country)
  if (!zones) return null
  const byOffset = new Map<number, string>()
  for (const zone of zones) { const offset = offsetMinutes(zone, at); if (!byOffset.has(offset)) byOffset.set(offset, zone) }
  const sorted = [...byOffset].sort((a, b) => a[0] - b[0])
  const [low, lowZone] = sorted[0], [high, highZone] = sorted[sorted.length - 1]
  if (low === high) return `${utc(low)} · ${clock(lowZone, at)} local time`
  return `${utc(low)} to ${utc(high)} · ${clock(lowZone, at)}–${clock(highZone, at)} local time`
}
