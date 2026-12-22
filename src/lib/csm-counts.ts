/**
 * The store-count email to finance. The store-count job records every operations-portal tenant's count on the
 * 1st and 15th; the CSM team removes churned tenants (the portal keeps them), ticks which accounts go in this
 * email, edits the wording and sends it. Nothing here guesses a count: a tenant with no count for the day is
 * not in the list.
 */

export const OPS_CLUSTERS = ['operation1', 'operation2', 'operation5'] as const
export type OpsCluster = (typeof OPS_CLUSTERS)[number]
export type OpsTenantCount = { cluster: OpsCluster; tenant: string; snapshot_date: string; functional: number; non_functional: number; total: number }
export type CsmTenantRow = { cluster: OpsCluster; tenant: string; name: string | null; removed: boolean; changed_by_name: string | null; changed_at: string }
export type SentLine = { name: string; tenant: string; cluster: OpsCluster; functional: number; non_functional: number; total: number }
export type CountEmailRow = {
  snapshot_date: string; to_address: string; subject: string; intro: string; left_out: string[]
  updated_by_name: string | null; updated_at: string; sent_at: string | null; sent_by_name: string | null; sent_lines: SentLine[] | null
}

export const tenantKey = (t: { cluster: string; tenant: string }) => `${t.cluster}/${t.tenant}`
export const DEFAULT_FINANCE_TO = 'finance@taqtics.co'

export const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export type CountRow = {
  key: string; cluster: OpsCluster; tenant: string; name: string; named: boolean; removed: boolean
  functional: number; non_functional: number; total: number
  /** Functional stores on the snapshot before this one, when the tenant had one. */
  previous: number | null
}

/** Snapshot days with counts, newest first. */
export function snapshotDays(counts: OpsTenantCount[]): string[] {
  return [...new Set(counts.map(c => c.snapshot_date))].sort().reverse()
}

/** One row per tenant counted on the day, with its name for finance and whether it was removed. */
export function countRows(counts: OpsTenantCount[], tenants: CsmTenantRow[], day: string): CountRow[] {
  const meta = new Map(tenants.map(t => [tenantKey(t), t]))
  const before = snapshotDays(counts).find(d => d < day) ?? null
  const prev = new Map(counts.filter(c => c.snapshot_date === before).map(c => [tenantKey(c), c.functional]))
  return counts.filter(c => c.snapshot_date === day).map(c => {
    const key = tenantKey(c), m = meta.get(key)
    return {
      key, cluster: c.cluster, tenant: c.tenant, name: m?.name?.trim() || c.tenant, named: !!m?.name?.trim(), removed: !!m?.removed,
      functional: c.functional, non_functional: c.non_functional, total: c.total, previous: prev.get(key) ?? null,
    }
  }).sort((a, b) => a.name.localeCompare(b.name) || a.cluster.localeCompare(b.cluster))
}

export function defaultEmail(day: string): { to: string; subject: string; intro: string } {
  return {
    to: DEFAULT_FINANCE_TO,
    subject: `Functional store counts as of ${longDay(day)}`,
    intro: `Hi,\n\nBelow are the functional store counts as of ${longDay(day)}, from the Taqtics operations portal. Please bill each account for its functional stores. Each account's own Head Office store is not counted.\n\nThanks`,
  }
}

/** The lines that go in the email: ticked, not removed. */
export function emailLines(rows: CountRow[], leftOut: string[]): SentLine[] {
  const out = new Set(leftOut)
  return rows.filter(r => !r.removed && !out.has(r.key))
    .map(r => ({ name: r.name, tenant: r.tenant, cluster: r.cluster, functional: r.functional, non_functional: r.non_functional, total: r.total }))
}

const escHtml = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function emailBody(intro: string, lines: SentLine[]): { text: string; html: string } {
  const total = lines.reduce((n, l) => n + l.functional, 0)
  const head = ['Account', 'Functional stores', 'Non-functional', 'Total stores']
  const cells = (l: SentLine) => [l.name === l.tenant ? l.tenant : `${l.name} (${l.tenant})`, l.functional, l.non_functional, l.total]
  const text = [intro.trim(), '', head.join(' | '), ...lines.map(l => cells(l).join(' | ')), '', `Total functional stores: ${total} across ${lines.length} accounts`].join('\n')
  const th = 'style="text-align:left;padding:6px 10px;border-bottom:2px solid #ddd"', td = 'style="padding:6px 10px;border-bottom:1px solid #eee"'
  const html = intro.trim().split(/\n{2,}/).map(p => `<p>${escHtml(p).replace(/\n/g, '<br>')}</p>`).join('')
    + `<table style="border-collapse:collapse;font-family:sans-serif;font-size:14px"><tr>${head.map(h => `<th ${th}>${escHtml(h)}</th>`).join('')}</tr>`
    + lines.map(l => `<tr>${cells(l).map((c, i) => `<td ${td}>${i === 1 ? `<b>${escHtml(c)}</b>` : escHtml(c)}</td>`).join('')}</tr>`).join('')
    + `<tr><td ${td}><b>Total (${lines.length} accounts)</b></td><td ${td}><b>${total}</b></td><td ${td}></td><td ${td}></td></tr></table>`
  return { text, html }
}

// ---------------------------------------------------------------- what the screens send to the server
const ISO = /^\d{4}-\d{2}-\d{2}$/
const isDay = (v: unknown): v is string => typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
const isKey = (v: unknown): v is string => typeof v === 'string' && /^(operation1|operation2|operation5)\/[a-z0-9-]{1,63}$/.test(v)

/** Recipients: up to 10 Taqtics addresses, so client counts never leave the company by a typo. */
export function parseRecipients(raw: string): string[] | { error: string } {
  const list = raw.split(/[,;\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
  if (!list.length) return { error: 'Add who the email goes to.' }
  if (list.length > 10) return { error: 'Send to at most 10 people.' }
  const bad = list.find(e => !/^[a-z0-9._%+-]+@taqtics\.co$/.test(e))
  if (bad) return { error: `${bad} is not a @taqtics.co address.` }
  return [...new Set(list)]
}

export type CountEmailForm = { day: string; to: string; subject: string; intro: string; leftOut: string[] }
export function parseCountEmail(f: Partial<CountEmailForm>): { snapshot_date: string; to_address: string; subject: string; intro: string; left_out: string[] } | { error: string } {
  if (!isDay(f.day)) return { error: 'Choose the day.' }
  const to = parseRecipients(typeof f.to === 'string' ? f.to : '')
  if ('error' in to) return to
  const subject = typeof f.subject === 'string' ? f.subject.trim() : ''
  if (!subject || subject.length > 300) return { error: 'Write a subject of up to 300 characters.' }
  const intro = typeof f.intro === 'string' ? f.intro.replace(/\r\n/g, '\n').trim() : ''
  if (intro.length > 5000) return { error: 'Keep the message under 5,000 characters.' }
  if (!Array.isArray(f.leftOut) || f.leftOut.length > 5000 || !f.leftOut.every(isKey)) return { error: 'Unknown account.' }
  return { snapshot_date: f.day, to_address: to.join(', '), subject, intro, left_out: [...new Set(f.leftOut)] }
}

export type TenantForm = { keys: string[]; removed?: boolean; name?: string | null }
export function parseTenantForm(f: Partial<TenantForm>): { keys: { cluster: OpsCluster; tenant: string }[]; patch: { removed?: boolean; name?: string | null } } | { error: string } {
  if (!Array.isArray(f.keys) || !f.keys.length) return { error: 'Select at least one account.' }
  if (f.keys.length > 1000 || !f.keys.every(isKey)) return { error: 'Unknown account.' }
  const patch: { removed?: boolean; name?: string | null } = {}
  if (typeof f.removed === 'boolean') patch.removed = f.removed
  if (f.name !== undefined) {
    if (f.keys.length !== 1) return { error: 'Rename one account at a time.' }
    const name = typeof f.name === 'string' ? f.name.trim() : ''
    if (name.length > 200) return { error: 'Keep the name under 200 characters.' }
    patch.name = name || null
  }
  if (!Object.keys(patch).length) return { error: 'Choose what to change.' }
  return { keys: [...new Set(f.keys)].map(k => { const [cluster, tenant] = k.split('/'); return { cluster: cluster as OpsCluster, tenant } }), patch }
}
