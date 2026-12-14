// Times are shown in India time (IST, UTC+5:30) everywhere, whether the page is drawn on the server
// (which runs in UTC) or in the browser, so a reloaded page shows the same time as a live one.
const IST_MS = 330 * 60000

/** The instant as an IST wall-clock date, read with the UTC getters. */
function shifted(iso: string): Date {
  return new Date(Date.parse(iso) + IST_MS)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')

/** "22:41" */
export function istTime(iso: string): string {
  const d = shifted(iso)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

/** "2026-12-10": the IST calendar day, for grouping notes by day. */
export function istDay(iso: string): string {
  return shifted(iso).toISOString().slice(0, 10)
}

/** "2026-12": the IST month, for grouping notes by month. */
export function istMonth(iso: string): string {
  return istDay(iso).slice(0, 7)
}

/** Today's IST day, "2026-12-11". */
export function istToday(now = new Date()): string {
  return istDay(now.toISOString())
}

/** "10 Dec 2026, 10:41 pm" */
export function istDateTime(iso: string): string {
  const d = shifted(iso)
  const h = d.getUTCHours()
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${h % 12 || 12}:${pad(d.getUTCMinutes())} ${h < 12 ? 'am' : 'pm'}`
}
