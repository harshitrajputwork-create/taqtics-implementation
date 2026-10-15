// The client's time difference from IST follows its country; nobody picks it.
// Countries spanning several zones show the range of their main zones.
const ZONES: Record<string, string[]> = {
  india: ['Asia/Kolkata'],
  uae: ['Asia/Dubai'], 'united arab emirates': ['Asia/Dubai'], dubai: ['Asia/Dubai'],
  'saudi arabia': ['Asia/Riyadh'], saudi: ['Asia/Riyadh'], ksa: ['Asia/Riyadh'], 'middle east': ['Asia/Riyadh', 'Asia/Dubai'], gcc: ['Asia/Riyadh', 'Asia/Dubai'], qatar: ['Asia/Qatar'], kuwait: ['Asia/Kuwait'], bahrain: ['Asia/Bahrain'], oman: ['Asia/Muscat'],
  jordan: ['Asia/Amman'], lebanon: ['Asia/Beirut'], iraq: ['Asia/Baghdad'], iran: ['Asia/Tehran'], israel: ['Asia/Jerusalem'], turkey: ['Europe/Istanbul'], 'türkiye': ['Europe/Istanbul'],
  us: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'], usa: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'], 'united states': ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'],
  canada: ['America/Halifax', 'America/Toronto', 'America/Winnipeg', 'America/Edmonton', 'America/Vancouver'],
  mexico: ['America/Cancun', 'America/Mexico_City', 'America/Tijuana'], brazil: ['America/Sao_Paulo', 'America/Manaus'], argentina: ['America/Argentina/Buenos_Aires'], chile: ['America/Santiago'], colombia: ['America/Bogota'], peru: ['America/Lima'],
  uk: ['Europe/London'], 'united kingdom': ['Europe/London'], 'great britain': ['Europe/London'], england: ['Europe/London'], ireland: ['Europe/Dublin'], portugal: ['Europe/Lisbon'],
  france: ['Europe/Paris'], paris: ['Europe/Paris'], germany: ['Europe/Berlin'], spain: ['Europe/Madrid'], italy: ['Europe/Rome'], netherlands: ['Europe/Amsterdam'], belgium: ['Europe/Brussels'], switzerland: ['Europe/Zurich'], austria: ['Europe/Vienna'],
  sweden: ['Europe/Stockholm'], norway: ['Europe/Oslo'], denmark: ['Europe/Copenhagen'], finland: ['Europe/Helsinki'], poland: ['Europe/Warsaw'], greece: ['Europe/Athens'], romania: ['Europe/Bucharest'], ukraine: ['Europe/Kyiv'], russia: ['Europe/Moscow'],
  africa: ['Africa/Abidjan', 'Africa/Lagos', 'Africa/Johannesburg', 'Africa/Nairobi'], egypt: ['Africa/Cairo'], 'south africa': ['Africa/Johannesburg'], nigeria: ['Africa/Lagos'], kenya: ['Africa/Nairobi'], ghana: ['Africa/Accra'], morocco: ['Africa/Casablanca'], ethiopia: ['Africa/Addis_Ababa'], tanzania: ['Africa/Dar_es_Salaam'], uganda: ['Africa/Kampala'], mauritius: ['Indian/Mauritius'],
  pakistan: ['Asia/Karachi'], bangladesh: ['Asia/Dhaka'], 'sri lanka': ['Asia/Colombo'], nepal: ['Asia/Kathmandu'], bhutan: ['Asia/Thimphu'], maldives: ['Indian/Maldives'], afghanistan: ['Asia/Kabul'],
  philippines: ['Asia/Manila'], indonesia: ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'], malaysia: ['Asia/Kuala_Lumpur'], singapore: ['Asia/Singapore'], thailand: ['Asia/Bangkok'], vietnam: ['Asia/Ho_Chi_Minh'], cambodia: ['Asia/Phnom_Penh'], myanmar: ['Asia/Yangon'],
  china: ['Asia/Shanghai'], 'hong kong': ['Asia/Hong_Kong'], taiwan: ['Asia/Taipei'], japan: ['Asia/Tokyo'], 'south korea': ['Asia/Seoul'], korea: ['Asia/Seoul'],
  australia: ['Australia/Perth', 'Australia/Adelaide', 'Australia/Sydney'], 'new zealand': ['Pacific/Auckland'],
}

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
  const zones = country ? ZONES[country.trim().toLowerCase().replace(/\./g, '')] : undefined
  if (!zones) return null
  const diffs = [...new Set(zones.map(zone => offsetMinutes(zone, at) - IST_MINUTES))].sort((a, b) => a - b)
  const low = diffs[0], high = diffs[diffs.length - 1]
  if (low === 0 && high === 0) return 'Same as IST'
  if (low >= 0) return `${low === high ? duration(high) : `${low ? duration(low) : '0h'}–${duration(high)}`} ahead of IST`
  if (high <= 0) return `${low === high ? duration(-low) : `${high ? duration(-high) : '0h'}–${duration(-low)}`} behind IST`
  return `${duration(-low)} behind to ${duration(high)} ahead of IST`
}
