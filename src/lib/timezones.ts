import { countryZones } from './countries'

// The client's time difference from IST follows its country; nobody picks it.
const IST_MINUTES = 330

function offsetMinutes(timeZone: string, at: Date) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(at).find(part => part.type === 'timeZoneName')?.value ?? 'GMT'
  const match = name.match(/GMT([+-])(\d{2}):(\d{2})/)
  return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0
}

function duration(minutes: number) {
  const h = Math.floor(minutes / 60), m = minutes % 60
  return [h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ')
}

/** "Same as IST", "1h 30m behind IST" or a range such as "9h 30m–12h 30m behind IST"; null for unknown countries. */
export function timezoneVsIst(country: string | null | undefined, at = new Date()): string | null {
  const zones = countryZones(country)
  if (!zones) return null
  const diffs = [...new Set(zones.map(zone => offsetMinutes(zone, at) - IST_MINUTES))].sort((a, b) => a - b)
  const low = diffs[0], high = diffs[diffs.length - 1]
  if (low === 0 && high === 0) return 'Same as IST'
  if (low >= 0) return `${low === high ? duration(high) : `${low ? duration(low) : '0h'}–${duration(high)}`} ahead of IST`
  if (high <= 0) return `${low === high ? duration(-low) : `${high ? duration(-high) : '0h'}–${duration(-low)}`} behind IST`
  return `${duration(-low)} behind to ${duration(high)} ahead of IST`
}
