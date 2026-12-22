/**
 * Store status from the operations portal (Tenant statistics → download): one row per store, one column per
 * day, each cell Functional, Non-Functional, or blank when the store did not exist that day (not yet added, or
 * deleted). Only daily totals are kept: store names never leave the browser.
 */

export type PlatformDay = { day: string; functional: number; non_functional: number; added: number; removed: number }
export type ParsedStoreStatus = { days: PlatformDay[]; stores: number; from: string; to: string; tenant: string | null }

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const isIsoDay = (v: string) => ISO_DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))

/** A CSV reader for quoted fields, doubled quotes and either line ending. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++ }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some(c => c !== '')) rows.push(row)
      row = []
    } else field += ch
  }
  row.push(field)
  if (row.some(c => c !== '')) rows.push(row)
  return rows
}

/** The tenant a download is for, from its file name (barns_login_users.csv → barns). */
export function tenantOfFile(name: string): string | null {
  const m = /^([a-z0-9-]+)_login_users/i.exec(name.trim())
  return m ? m[1].toLowerCase() : null
}
/** The tenant of a Taqtics account address (https://barns.taqtics.co/... → barns). */
export function tenantOfUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try { return new URL(url).hostname.split('.')[0].toLowerCase() || null } catch { return null }
}

export function parseStoreStatusCsv(text: string, fileName = ''): ParsedStoreStatus | { error: string } {
  const rows = csvRows(text)
  if (!rows.length || rows[0][0]?.trim().toLowerCase() !== 'store name') return { error: 'This is not a store status download: the first column should be Store Name.' }
  const header = rows[0]
  const cols = header.slice(1).map((d, i) => ({ day: d.trim(), i: i + 1 }))
  const bad = cols.find(c => !isIsoDay(c.day))
  if (bad) return { error: `Column "${bad.day}" is not a date.` }
  if (!cols.length) return { error: 'The file has no days.' }
  if (new Set(cols.map(c => c.day)).size !== cols.length) return { error: 'A day appears twice in the file.' }
  // The portal does not always order the columns by date.
  cols.sort((a, b) => a.day.localeCompare(b.day))
  const stores = rows.slice(1)
  const days: PlatformDay[] = cols.map(c => ({ day: c.day, functional: 0, non_functional: 0, added: 0, removed: 0 }))
  for (const r of stores) {
    let before = false
    cols.forEach((c, k) => {
      const v = (r[c.i] ?? '').trim().toLowerCase()
      const here = v !== ''
      if (v === 'functional') days[k].functional++
      else if (v === 'non-functional' || v === 'non functional') days[k].non_functional++
      else if (here) throw new Error(`Unexpected value "${r[c.i]}" for ${c.day}.`)
      // The first day of the file has nothing before it, so nothing is counted as added or removed on it.
      if (k > 0 && here && !before) days[k].added++
      if (k > 0 && !here && before) days[k].removed++
      before = here
    })
  }
  return { days, stores: stores.length, from: cols[0].day, to: cols.at(-1)!.day, tenant: tenantOfFile(fileName) }
}
/** The parser, with an unexpected cell value turned into an error message. */
export function readStoreStatusCsv(text: string, fileName = ''): ParsedStoreStatus | { error: string } {
  try { return parseStoreStatusCsv(text, fileName) } catch (e) { return { error: e instanceof Error ? e.message : 'Could not read the file.' } }
}

export const MAX_PLATFORM_DAYS = 1500
export type PlatformUpload = { accountId: string; fileName: string; days: PlatformDay[] }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const count = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1_000_000
export function parsePlatformUpload(f: Partial<PlatformUpload>, today: string): { account_id: string; file_name: string | null; days: PlatformDay[] } | { error: string } {
  if (typeof f.accountId !== 'string' || !UUID.test(f.accountId)) return { error: 'Unknown account.' }
  if (!Array.isArray(f.days) || !f.days.length) return { error: 'The file has no days.' }
  if (f.days.length > MAX_PLATFORM_DAYS) return { error: `Upload at most ${MAX_PLATFORM_DAYS} days at a time.` }
  const seen = new Set<string>()
  for (const d of f.days) {
    if (!d || typeof d.day !== 'string' || !isIsoDay(d.day)) return { error: 'A day in the file is not a valid date.' }
    if (d.day > today) return { error: 'The file has a day in the future.' }
    if (seen.has(d.day)) return { error: 'A day appears twice in the file.' }
    seen.add(d.day)
    if (![d.functional, d.non_functional, d.added, d.removed].every(count)) return { error: 'Store counts must be whole numbers.' }
  }
  const name = typeof f.fileName === 'string' ? f.fileName.trim().slice(0, 200) : ''
  return { account_id: f.accountId, file_name: name || null, days: f.days.map(d => ({ day: d.day, functional: d.functional, non_functional: d.non_functional, added: d.added, removed: d.removed })) }
}
