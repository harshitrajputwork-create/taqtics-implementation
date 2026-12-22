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
export type SentLine = { name: string; tenant: string; cluster: OpsCluster; functional: number; non_functional: number; total: number; changes?: SentChange[] }
export type CountEmailRow = {
  snapshot_date: string; to_address: string; subject: string; intro: string; left_out: string[]
  updated_by_name: string | null; updated_at: string; sent_at: string | null; sent_by_name: string | null; sent_lines: SentLine[] | null
}

export const tenantKey = (t: { cluster: string; tenant: string }) => `${t.cluster}/${t.tenant}`

/** A store added, deleted or switched on the portal (public.ops_store_changes, written by the store-count job). */
export type StoreChangeKind = 'added_functional' | 'added_non_functional' | 'removed' | 'to_functional' | 'to_non_functional'
export type OpsStoreChange = { cluster: OpsCluster; tenant: string; change_date: string; store_name: string; change: StoreChangeKind; stores: number }
export type SentChange = { date: string; name: string; change: StoreChangeKind; stores: number }
export type PortalStore = { name: string; status: 'functional' | 'non_functional' }

export const CHANGE_WORDS: Record<StoreChangeKind, string> = {
  added_functional: 'Added (functional)', added_non_functional: 'Added (non-functional)', removed: 'Deleted',
  to_functional: 'Made functional', to_non_functional: 'Made non-functional',
}

const nextDay = (iso: string) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }

/**
 * The count before a day: the 1st or 15th just before it. A count's store changes are those after that day up to
 * and including its own day, so every change belongs to exactly one 1st-to-15th or 15th-to-1st period.
 */
export function periodStart(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  if (d > 15) return `${day.slice(0, 7)}-15`
  if (d > 1) return `${day.slice(0, 7)}-01`
  const prev = new Date(Date.UTC(y, m - 2, 15))
  return prev.toISOString().slice(0, 10)
}

/** The changes for some portal URLs after `from` up to and including `to`, oldest first. */
export function changesFor(changes: OpsStoreChange[], keys: Iterable<string>, from: string, to: string): OpsStoreChange[] {
  const want = new Set(keys)
  return changes.filter(c => want.has(tenantKey(c)) && c.change_date > from && c.change_date <= to)
    .sort((a, b) => a.change_date.localeCompare(b.change_date) || a.store_name.localeCompare(b.store_name) || a.change.localeCompare(b.change))
}

export type ChangeSummary = { added: number; deleted: number; toFunctional: number; toNonFunctional: number }
export function changeSummary(list: { change: StoreChangeKind; stores: number }[]): ChangeSummary {
  const s: ChangeSummary = { added: 0, deleted: 0, toFunctional: 0, toNonFunctional: 0 }
  for (const c of list) {
    if (c.change === 'added_functional' || c.change === 'added_non_functional') s.added += c.stores
    else if (c.change === 'removed') s.deleted += c.stores
    else if (c.change === 'to_functional') s.toFunctional += c.stores
    else s.toNonFunctional += c.stores
  }
  return s
}
export function summaryWords(s: ChangeSummary): string {
  const parts = [s.added && `${s.added} added`, s.deleted && `${s.deleted} deleted`, s.toFunctional && `${s.toFunctional} made functional`, s.toNonFunctional && `${s.toNonFunctional} made non-functional`].filter(Boolean)
  return parts.length ? parts.join(', ') : 'No changes'
}
const storeName = (c: { name: string; stores: number }) => c.stores > 1 ? `${c.name} (${c.stores} stores)` : c.name

/** Plain text to send a client: what changed between two days, grouped by kind, with dates and store names. */
export function clientText(account: string, list: OpsStoreChange[], from: string, to: string): string {
  const head = `Store changes for ${account}, ${longDay(nextDay(from))} to ${longDay(to)}, from the Taqtics platform:`
  if (!list.length) return `${head}\n\nNo stores were added, deleted or switched between functional and non-functional.`
  const groups: [string, StoreChangeKind[]][] = [['Added', ['added_functional', 'added_non_functional']], ['Deleted', ['removed']], ['Made functional', ['to_functional']], ['Made non-functional', ['to_non_functional']]]
  const out = [head]
  for (const [title, kinds] of groups) {
    const rows = list.filter(c => kinds.includes(c.change))
    if (!rows.length) continue
    out.push('', `${title} (${rows.reduce((n, c) => n + c.stores, 0)}):`)
    for (const c of rows) out.push(`${longDay(c.change_date)}  ${storeName({ name: c.store_name, stores: c.stores })}${c.change === 'added_non_functional' ? ' (non-functional)' : ''}`)
  }
  return out.join('\n')
}
export const DEFAULT_FINANCE_TO = 'finance@taqtics.co'

export const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** An account in the CSM book linked to a portal URL (csm_account_portals). */
export type PortalAccount = { cluster: string; tenant: string; name: string; status: string }

export type CountRow = {
  key: string; cluster: OpsCluster; tenant: string; name: string; named: boolean; removed: boolean
  /** The CSM book's accounts linked to this URL. */
  accounts: { name: string; status: string }[]
  functional: number; non_functional: number; total: number
  /** Functional stores on the snapshot before this one, when the tenant had one. */
  previous: number | null
  /** Stores added, deleted or switched since the count before (see periodStart), oldest first. */
  changes: OpsStoreChange[]
}

/** Snapshot days with counts, newest first. */
export function snapshotDays(counts: OpsTenantCount[]): string[] {
  return [...new Set(counts.map(c => c.snapshot_date))].sort().reverse()
}

/**
 * One row per tenant counted on the day, with its name for finance and whether it was removed. The name is the
 * one someone gave it here, else the account's name when exactly one account in the book is linked to the URL,
 * else the URL name.
 */
export function countRows(counts: OpsTenantCount[], tenants: CsmTenantRow[], day: string, linked: PortalAccount[] = [], changes: OpsStoreChange[] = []): CountRow[] {
  const from = periodStart(day)
  const changed = new Map<string, OpsStoreChange[]>()
  for (const c of changesFor(changes, new Set(changes.map(tenantKey)), from, day)) changed.set(tenantKey(c), [...(changed.get(tenantKey(c)) ?? []), c])
  const meta = new Map(tenants.map(t => [tenantKey(t), t]))
  const accountsOf = new Map<string, { name: string; status: string }[]>()
  for (const l of linked) accountsOf.set(tenantKey(l), [...(accountsOf.get(tenantKey(l)) ?? []), { name: l.name, status: l.status }])
  const before = snapshotDays(counts).find(d => d < day) ?? null
  const prev = new Map(counts.filter(c => c.snapshot_date === before).map(c => [tenantKey(c), c.functional]))
  return counts.filter(c => c.snapshot_date === day).map(c => {
    const key = tenantKey(c), m = meta.get(key)
    const accounts = (accountsOf.get(key) ?? []).sort((a, b) => a.name.localeCompare(b.name))
    return {
      key, cluster: c.cluster, tenant: c.tenant, name: m?.name?.trim() || (accounts.length === 1 ? accounts[0].name : c.tenant), named: !!m?.name?.trim(), removed: !!m?.removed, accounts,
      functional: c.functional, non_functional: c.non_functional, total: c.total, previous: prev.get(key) ?? null, changes: changed.get(key) ?? [],
    }
  }).sort((a, b) => a.name.localeCompare(b.name) || a.cluster.localeCompare(b.cluster))
}

export function defaultEmail(day: string): { to: string; subject: string; intro: string } {
  return {
    to: DEFAULT_FINANCE_TO,
    subject: `Functional store counts as of ${longDay(day)}`,
    intro: `Hi,\n\nBelow are the functional store counts as of ${longDay(day)}, from the Taqtics operations portal. Please bill each account for its functional stores. Each account's own Head Office store is not counted. After the table, the stores each account added or deleted since the last count are listed by name and date.\n\nThanks`,
  }
}

/** The lines that go in the email: ticked, not removed. */
export function emailLines(rows: CountRow[], leftOut: string[]): SentLine[] {
  const out = new Set(leftOut)
  return rows.filter(r => !r.removed && !out.has(r.key))
    .map(r => ({ name: r.name, tenant: r.tenant, cluster: r.cluster, functional: r.functional, non_functional: r.non_functional, total: r.total,
      changes: r.changes.map(c => ({ date: c.change_date, name: c.store_name, change: c.change, stores: c.stores })) }))
}

const escHtml = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** The heading of the store-change part of the email: from the day after the count before, to the count's day. */
export const changesHeading = (day: string) => `Stores added or deleted from ${longDay(nextDay(periodStart(day)))} to ${longDay(day)}`

export function emailBody(intro: string, lines: SentLine[], day?: string): { text: string; html: string } {
  const total = lines.reduce((n, l) => n + l.functional, 0)
  const head = ['Account', 'Functional stores', 'Non-functional', 'Total stores', ...(day ? ['Store changes'] : [])]
  const cells = (l: SentLine) => [l.name === l.tenant ? l.tenant : `${l.name} (${l.tenant})`, l.functional, l.non_functional, l.total, ...(day ? [summaryWords(changeSummary(l.changes ?? []))] : [])]
  const changed = day ? lines.filter(l => l.changes?.length) : []
  const changeLine = (c: SentChange) => `${longDay(c.date)}: ${CHANGE_WORDS[c.change]}: ${storeName(c)}`
  const changesText = !day ? [] : ['', changesHeading(day), ...(changed.length ? changed.flatMap(l => ['', `${cells(l)[0]}: ${summaryWords(changeSummary(l.changes!))}`, ...l.changes!.map(c => `  ${changeLine(c)}`)]) : ['No store was added, deleted or switched in any account above.'])]
  const text = [intro.trim(), '', head.join(' | '), ...lines.map(l => cells(l).join(' | ')), '', `Total functional stores: ${total} across ${lines.length} accounts`, ...changesText].join('\n')
  const th = 'style="text-align:left;padding:6px 10px;border-bottom:2px solid #ddd"', td = 'style="padding:6px 10px;border-bottom:1px solid #eee"'
  const html = intro.trim().split(/\n{2,}/).map(p => `<p>${escHtml(p).replace(/\n/g, '<br>')}</p>`).join('')
    + `<table style="border-collapse:collapse;font-family:sans-serif;font-size:14px"><tr>${head.map(h => `<th ${th}>${escHtml(h)}</th>`).join('')}</tr>`
    + lines.map(l => `<tr>${cells(l).map((c, i) => `<td ${td}>${i === 1 ? `<b>${escHtml(c)}</b>` : escHtml(c)}</td>`).join('')}</tr>`).join('')
    + `<tr><td ${td}><b>Total (${lines.length} accounts)</b></td><td ${td}><b>${total}</b></td><td ${td}></td><td ${td}></td>${day ? `<td ${td}></td>` : ''}</tr></table>`
    + (!day ? '' : `<h3 style="font-family:sans-serif;font-size:15px;margin:20px 0 6px">${escHtml(changesHeading(day))}</h3>`
      + (changed.length ? changed.map(l => `<p style="font-family:sans-serif;font-size:14px;margin:12px 0 4px"><b>${escHtml(cells(l)[0])}</b>: ${escHtml(summaryWords(changeSummary(l.changes!)))}</p>`
        + `<table style="border-collapse:collapse;font-family:sans-serif;font-size:13px">${l.changes!.map(c => `<tr><td ${td}>${escHtml(longDay(c.date))}</td><td ${td}>${escHtml(CHANGE_WORDS[c.change])}</td><td ${td}>${escHtml(storeName(c))}</td></tr>`).join('')}</table>`).join('')
        : '<p style="font-family:sans-serif;font-size:14px">No store was added, deleted or switched in any account above.</p>'))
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

export type PortalLinkForm = { accountId: string; keys: string[] }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** An account's portal URLs, as "cluster/tenant" keys; an empty list unlinks it. */
export function parsePortalLinks(f: Partial<PortalLinkForm>): { accountId: string; keys: { cluster: OpsCluster; tenant: string }[] } | { error: string } {
  if (typeof f.accountId !== 'string' || !UUID.test(f.accountId)) return { error: 'Unknown account.' }
  if (!Array.isArray(f.keys) || f.keys.length > 50 || !f.keys.every(isKey)) return { error: 'Unknown portal URL.' }
  return { accountId: f.accountId, keys: [...new Set(f.keys)].map(k => { const [cluster, tenant] = k.split('/'); return { cluster: cluster as OpsCluster, tenant } }) }
}

export type StoreListForm = { cluster: string; tenant: string; day: string }
/** Which portal URL's store list to read, and for which count day. */
export function parseStoreListForm(f: Partial<StoreListForm>): { cluster: OpsCluster; tenant: string; day: string } | { error: string } {
  const key = `${f.cluster}/${f.tenant}`
  if (!isKey(key)) return { error: 'Unknown portal URL.' }
  if (!isDay(f.day)) return { error: 'Choose the day.' }
  return { cluster: f.cluster as OpsCluster, tenant: f.tenant as string, day: f.day }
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
