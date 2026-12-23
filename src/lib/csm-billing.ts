/**
 * CSM workspace billing: the monthly count grid (Monthly Billing tab), the invoice and payment register
 * (Payment Master tab) and the adjustments log (Invoice Adjustment tab). Pure functions only.
 *
 * Only what someone entered is shown: amounts stay in their own currency (nothing is converted), an invoice
 * without a due date is never called overdue, and a month nobody counted stays empty.
 * Still to confirm with the CSM team: the billed count for a month is the count on the 15th when entered,
 * else the start-of-month count (BILLABLE_RULE).
 */

export type Currency = 'INR' | 'USD' | 'AED'
export const CURRENCIES: Currency[] = ['INR', 'USD', 'AED']
/** Amounts per currency: nothing is converted, so totals are kept apart. */
export type Money = Partial<Record<Currency, number>>
export function addMoney(m: Money, currency: Currency, amount: number): Money {
  if (amount) m[currency] = Math.round(100 * ((m[currency] ?? 0) + amount)) / 100
  return m
}
export const sumMoney = (items: { currency: Currency; amount: number }[]): Money => items.reduce<Money>((m, i) => addMoney(m, i.currency, i.amount), {})
export const hasMoney = (m: Money) => CURRENCIES.some(c => (m[c] ?? 0) !== 0)
export const BILLABLE_RULE = "Billed count = the count on the 15th when entered, otherwise the 1st-of-month count."

export type InvoiceStatus = 'open' | 'paid' | 'credit_note' | 'void'
export type CsmInvoiceRow = {
  id: string
  account_id: string
  invoice_no: string
  invoice_date: string
  billing_period: string | null
  billing_name: string | null
  currency: Currency
  amount: number | string
  due_date: string | null
  status: InvoiceStatus
  paid_on: string | null
  expected_on: string | null
  followup_note: string | null
  followup_on: string | null
  /** Received so far on an invoice that is not fully paid. */
  received_amount: number | string | null
  /** The client disputes it (often our own billing mistake): it does not count against their payment health. */
  disputed: boolean
  /** For a credit note: the invoice it reduces. */
  credit_for: string | null
  source: 'manual' | 'sheet'
}
export type AdjustmentKind = 'stores_added' | 'stores_removed' | 'unbilled_stores' | 'credit_note' | 'rate_change' | 'billing_start' | 'cross_sell' | 'other'
export const ADJUSTMENT_KINDS: { value: AdjustmentKind; label: string }[] = [
  { value: 'stores_added', label: 'Stores added mid-cycle' },
  { value: 'stores_removed', label: 'Stores removed' },
  { value: 'unbilled_stores', label: 'Stores not billed' },
  { value: 'credit_note', label: 'Credit note' },
  { value: 'rate_change', label: 'Rate change' },
  { value: 'billing_start', label: 'Billing start date' },
  { value: 'cross_sell', label: 'Module or service sold to an existing client' },
  { value: 'other', label: 'Other' },
]
export const adjustmentLabel = (kind: AdjustmentKind) => ADJUSTMENT_KINDS.find(k => k.value === kind)?.label ?? 'Other'
export type CsmAdjustmentRow = {
  id: string
  account_id: string
  on_date: string | null
  kind: AdjustmentKind
  stores: number | null
  currency: Currency | null
  amount: number | string | null
  remarks: string
  confirmed_over: string | null
  confirmed_by: string | null
  approval_ref: string | null
  collection_delay: string | null
  source: 'manual' | 'sheet'
}

const DAY = 86_400_000
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY)

// ---------------------------------------------------------------- invoices

/** What a CSM sees: Due, Overdue, Paid, Settled (by credit notes), Credit note or Void. */
export type InvoiceState = 'due' | 'overdue' | 'paid' | 'settled' | 'credit_note' | 'void'
export const INVOICE_STATE_LABEL: Record<InvoiceState, string> = { due: 'Not yet due', overdue: 'Overdue', paid: 'Paid', settled: 'Settled by credit note', credit_note: 'Credit note', void: 'Void' }
export type AgeBucket = '1-30' | '31-60' | '61-90' | '90+'
export const AGE_BUCKETS: AgeBucket[] = ['1-30', '31-60', '61-90', '90+']

export type Invoice = CsmInvoiceRow & {
  amountNum: number
  received: number
  /** Credit notes raised against it, in its currency. */
  credited: number
  /** Still to collect, in its currency (0 unless due or overdue). */
  outstanding: number
  /** Credit notes beyond what was left to pay (or against an invoice already paid): money owed back to the client. */
  refundDue: number
  /** Unpaid, but no due date was entered, so it can't be called overdue. */
  noDueDate: boolean
  state: InvoiceState
  /** Days past the due date (overdue only). */
  daysOverdue: number | null
  bucket: AgeBucket | null
  /** Days from invoice to payment (paid only). */
  daysToPay: number | null
}

export function invoiceOf(row: CsmInvoiceRow, today: string, credited = 0): Invoice {
  const amountNum = Number(row.amount) || 0
  const received = row.status === 'open' ? Math.max(0, Number(row.received_amount) || 0) : 0
  const left = row.status === 'open' ? Math.max(0, Math.round(100 * (amountNum - received - credited)) / 100) : 0
  const state: InvoiceState = row.status !== 'open' ? row.status : left <= 0 ? (credited > 0 ? 'settled' : 'paid') : row.due_date && row.due_date < today ? 'overdue' : 'due'
  const daysOverdue = state === 'overdue' ? daysBetween(row.due_date as string, today) : null
  const bucket: AgeBucket | null = daysOverdue === null ? null : daysOverdue <= 30 ? '1-30' : daysOverdue <= 60 ? '31-60' : daysOverdue <= 90 ? '61-90' : '90+'
  const outstanding = state === 'due' || state === 'overdue' ? left : 0
  const refundDue = credited <= 0 ? 0 : row.status === 'paid' ? credited : row.status === 'open' ? Math.max(0, Math.round(100 * (received + credited - amountNum)) / 100) : 0
  return {
    ...row, disputed: !!row.disputed, amountNum, received, credited, outstanding, refundDue, noDueDate: state === 'due' && !row.due_date, state, daysOverdue, bucket,
    daysToPay: row.status === 'paid' && row.paid_on ? Math.max(0, daysBetween(row.invoice_date, row.paid_on)) : null,
  }
}

/** Every invoice, with credit notes taken off the invoice they were raised against (same currency only: nothing is converted). */
export function invoicesOf(rows: CsmInvoiceRow[], today: string): Invoice[] {
  const byId = new Map(rows.map(r => [r.id, r]))
  const credits = new Map<string, number>()
  for (const r of rows) {
    const target = r.status === 'credit_note' && r.credit_for ? byId.get(r.credit_for) : null
    if (!target || target.currency !== r.currency) continue
    credits.set(target.id, (credits.get(target.id) ?? 0) + (Number(r.amount) || 0))
  }
  return rows.map(r => invoiceOf(r, today, credits.get(r.id) ?? 0))
}

export type InvoiceSummary = {
  outstanding: Money
  /** Overdue and not disputed. */
  overdue: Money
  overdueCount: number
  dueCount: number
  noDueDateCount: number
  disputed: Money
  disputedCount: number
  partPaidCount: number
  refundDue: Money
  refundCount: number
  byBucket: Record<AgeBucket, { count: number; amount: Money }>
  /** Average days from invoice to payment over invoices paid in the last 12 months. */
  avgDaysToPay: number | null
  paidLast12: number
  /** Of invoices paid in the last 12 months that have a due date, the share paid by it. */
  onTimeRate: number | null
}

export function invoiceSummary(invoices: Invoice[], today: string): InvoiceSummary {
  const byBucket = Object.fromEntries(AGE_BUCKETS.map(b => [b, { count: 0, amount: {} }])) as InvoiceSummary['byBucket']
  const outstanding: Money = {}, overdue: Money = {}, disputed: Money = {}, refundDue: Money = {}
  let overdueCount = 0, dueCount = 0, noDueDateCount = 0, disputedCount = 0, partPaidCount = 0, refundCount = 0
  for (const i of invoices) {
    if (i.refundDue > 0) { addMoney(refundDue, i.currency, i.refundDue); refundCount++ }
    if (i.state !== 'due' && i.state !== 'overdue') continue
    addMoney(outstanding, i.currency, i.outstanding)
    if (i.received > 0) partPaidCount++
    if (i.disputed) { addMoney(disputed, i.currency, i.outstanding); disputedCount++; continue }
    if (i.state === 'due') { dueCount++; if (i.noDueDate) noDueDateCount++ }
    else {
      addMoney(overdue, i.currency, i.outstanding); overdueCount++
      const b = byBucket[i.bucket as AgeBucket]; b.count++; addMoney(b.amount, i.currency, i.outstanding)
    }
  }
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 10)}`
  const paid = invoices.filter(i => i.daysToPay !== null && (i.paid_on as string) >= yearAgo)
  const withDue = paid.filter(i => i.due_date)
  const onTime = withDue.filter(i => (i.paid_on as string) <= (i.due_date as string)).length
  return {
    outstanding, overdue, overdueCount, dueCount, noDueDateCount, disputed, disputedCount, partPaidCount, refundDue, refundCount, byBucket,
    avgDaysToPay: paid.length ? Math.round(paid.reduce((s, i) => s + (i.daysToPay as number), 0) / paid.length) : null,
    paidLast12: paid.length,
    onTimeRate: withDue.length ? onTime / withDue.length : null,
  }
}

// ---------------------------------------------------------------- monthly grid

export type GridLine = {
  id: string
  account_id: string
  label: string | null
  billing_entity: string | null
  billing_type: 'store' | 'user' | 'fixed' | null
  billing_cycle: string | null
  status: 'active' | 'hold' | 'churned'
  rate: number | string | null
  rate_note: string | null
  months: { month: string; start: number | null; mid: number | null; note: string | null; updatedBy: string | null; verifiedBy: string | null; invoiced: boolean; startSource?: 'portal' | null; midSource?: 'portal' | null }[]
}
/** What the operations portal says for a line's month (see portalLineOf for which lines it fills). */
export type GridPortal = {
  start: number | null
  mid: number | null
  /** line: the portal fills this line; account: the number is the whole account's (several store lines); shared: the URL is shared with other accounts. */
  scope: 'line' | 'account' | 'shared'
  tenants: string[]
  sharedWith: string[]
}
export type GridRow = {
  line: GridLine
  accountId: string
  accountName: string
  owner: string
  entry: GridLine['months'][number] | null
  billable: number | null
  previous: number | null
  change: number | null
  /** Suggested counts from the billing job for accounts linked to the tracker (functional stores on the 1st and the 15th). */
  suggestion: { start: number | null; mid: number | null } | null
  /** The portal's count for this month, for accounts linked to portal URLs; null otherwise. */
  portal: GridPortal | null
  state: 'missing' | 'entered' | 'verified'
  selfVerified: boolean
}

export const billable = (e: { start: number | null; mid: number | null } | null) => (e ? e.mid ?? e.start : null)

/** The job's functional count closest to a day, within 3 days. */
export function jobCountNear(series: { date: string; functional: number }[], day: string): number | null {
  let best: { gap: number; value: number } | null = null
  for (const s of series) {
    const gap = Math.abs(daysBetween(day, s.date))
    if (gap <= 3 && (!best || gap < best.gap)) best = { gap, value: s.functional }
  }
  return best?.value ?? null
}

type PortalOf = { tenant: string; sharedWith: string[]; counts: { date: string; functional: number }[] }
const nextMonth = (month: string) => { const d = new Date(`${month.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10) }

/**
 * The portal's count for the 1st (each URL's first count from the 1st to the 14th) or the 15th (its first from
 * the 15th to the month's end), summed over the account's URLs; null unless every URL has one. The same rule as
 * public.csm_fill_counts_from_portal.
 */
export function portalCount(portals: PortalOf[], month: string, half: 'start' | 'mid'): number | null {
  if (!portals.length) return null
  const from = half === 'start' ? month : `${month.slice(0, 8)}15`
  const to = half === 'start' ? `${month.slice(0, 8)}15` : nextMonth(month)
  let sum = 0
  for (const p of portals) {
    const c = p.counts.find(x => x.date >= from && x.date < to)
    if (!c) return null
    sum += c.functional
  }
  return sum
}

/**
 * The line the store-count job fills from the portal, or null: an active account linked to portal URLs no other
 * account shares, with exactly one store line that is not churned, and that line active. Mirrors
 * public.csm_fill_counts_from_portal, which does the filling.
 */
export function portalLineOf(a: { status: string; archived?: boolean; lines: GridLine[]; portals?: PortalOf[] }): string | null {
  const portals = a.portals ?? []
  if (a.status !== 'active' || a.archived || !portals.length || portals.some(p => p.sharedWith.length)) return null
  // A line with no billing type may be a store line too, so it counts here and blocks the fill.
  const store = a.lines.filter(l => (l.billing_type ?? 'store') === 'store' && l.status !== 'churned')
  return store.length === 1 && store[0].billing_type === 'store' && store[0].status === 'active' ? store[0].id : null
}

export function gridRows(accounts: { id: string; name: string; owner: string; status: string; archived?: boolean; lines: GridLine[]; storeSeries: { date: string; functional: number }[]; linked: unknown; portals?: PortalOf[] }[], month: string): GridRow[] {
  const rows: GridRow[] = []
  for (const a of accounts) {
    if (a.status === 'churned') continue
    const portals = a.portals ?? []
    const fills = portalLineOf(a)
    const portalBase = portals.length ? {
      start: portalCount(portals, month, 'start'), mid: portalCount(portals, month, 'mid'),
      tenants: portals.map(p => p.tenant), sharedWith: [...new Set(portals.flatMap(p => p.sharedWith))].sort(),
    } : null
    for (const line of a.lines) {
      if (line.status === 'churned') continue
      const entry = line.months.find(m => m.month === month) ?? null
      const prev = [...line.months].reverse().find(m => m.month < month && billable(m) !== null) ?? null
      const value = billable(entry)
      const previous = prev ? billable(prev) : null
      const suggestion = a.linked && line.billing_type !== 'user'
        ? { start: jobCountNear(a.storeSeries, month), mid: jobCountNear(a.storeSeries, `${month.slice(0, 8)}15`) }
        : null
      rows.push({
        line, accountId: a.id, accountName: a.name, owner: a.owner, entry, billable: value, previous,
        change: value !== null && previous !== null ? value - previous : null,
        suggestion: suggestion && (suggestion.start !== null || suggestion.mid !== null) ? suggestion : null,
        portal: portalBase && (line.billing_type ?? 'store') === 'store'
          ? { ...portalBase, scope: fills === line.id ? 'line' : portalBase.sharedWith.length ? 'shared' : 'account' }
          : null,
        state: !entry || (value === null && !entry.note) ? 'missing' : entry.verifiedBy ? 'verified' : 'entered',
        selfVerified: !!entry?.verifiedBy && !!entry.updatedBy && entry.verifiedBy.trim().toLowerCase() === entry.updatedBy.trim().toLowerCase(),
      })
    }
  }
  return rows.sort((x, y) => x.accountName.localeCompare(y.accountName) || (x.line.label ?? '').localeCompare(y.line.label ?? ''))
}

export type Unbilled = { accountId: string; name: string; owner: string; billed: number; functional: number; date: string; gap: number }
/**
 * Linked accounts where the tracker's billing job saw more working stores than the month's billed store
 * count: stores in use that may not be billed. Uses the job's latest count on or before the month's end and
 * the month's own counts; an account with a store line not yet counted for the month is left out.
 */
export function unbilledStores(accounts: { id: string; name: string; owner: string; status: string; linked: unknown; lines: GridLine[]; storeSeries: { date: string; functional: number }[] }[], month: string): Unbilled[] {
  const monthEnd = `${month.slice(0, 7)}-31`
  const out: Unbilled[] = []
  for (const a of accounts) {
    if (a.status === 'churned' || !a.linked) continue
    const job = a.storeSeries.filter(s => s.date <= monthEnd).at(-1)
    if (!job) continue
    const lines = a.lines.filter(l => l.status !== 'churned' && l.billing_type !== 'user')
    const counts = lines.map(l => billable(l.months.find(m => m.month === month) ?? null))
    if (!counts.length || counts.some(c => c === null)) continue
    const billed = counts.reduce<number>((sum, c) => sum + (c ?? 0), 0)
    if (job.functional > billed) out.push({ accountId: a.id, name: a.name, owner: a.owner, billed, functional: job.functional, date: job.date, gap: job.functional - billed })
  }
  return out.sort((x, y) => y.gap - x.gap)
}

export function gridSummary(rows: GridRow[]) {
  return {
    lines: rows.length,
    entered: rows.filter(r => r.state !== 'missing').length,
    verified: rows.filter(r => r.state === 'verified').length,
    invoiced: rows.filter(r => r.entry?.invoiced).length,
    stores: rows.filter(r => r.line.billing_type !== 'user').reduce((s, r) => s + (r.billable ?? 0), 0),
    users: rows.filter(r => r.line.billing_type === 'user').reduce((s, r) => s + (r.billable ?? 0), 0),
    changed: rows.filter(r => r.change !== null && r.change !== 0).length,
  }
}

// ---------------------------------------------------------------- inputs

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isIsoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null
const date = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const whole = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? Number(v.trim()) : null)
const money = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/,/g, '').trim()) : null)

export type CountForm = { lineId: string; month: string; start: string; mid: string; note: string; verified: boolean; invoiced: boolean }
export type CountInput = { lineId: string; month: string; start_count: number | null; mid_count: number | null; note: string | null; verified: boolean; invoiced: boolean }
export function parseCountInput(f: Partial<CountForm>, today: string): CountInput | { error: string } {
  if (typeof f.lineId !== 'string' || !UUID.test(f.lineId)) return { error: 'Unknown billing line.' }
  if (typeof f.month !== 'string' || !/^\d{4}-\d{2}-01$/.test(f.month)) return { error: 'Pick a month.' }
  if (f.month > `${today.slice(0, 7)}-01`) return { error: 'You cannot enter a count for a month that has not started.' }
  const start = whole(f.start), mid = whole(f.mid)
  for (const n of [start, mid]) if (n !== null && (!Number.isInteger(n) || n < 0 || n > 1_000_000)) return { error: 'Counts must be whole numbers.' }
  const note = text(f.note, 300)
  if (f.verified && start === null && mid === null && !note) return { error: 'Enter a count before verifying it.' }
  return { lineId: f.lineId, month: f.month, start_count: start, mid_count: mid, note, verified: !!f.verified, invoiced: !!f.invoiced }
}

export type LineForm = { id?: string; accountId: string; label: string; billingEntity: string; billingType: string; billingCycle: string; status: string; rate: string; currency?: string; serviceStart: string; archived?: boolean }
export type LineInput = { id: string | null; account_id: string; label: string | null; billing_entity: string | null; billing_type: 'store' | 'user' | 'fixed'; billing_cycle: 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | null; status: 'active' | 'hold' | 'churned'; rate: number | null; currency: Currency | null; service_start: string | null; archived: boolean }
export function parseLineInput(f: Partial<LineForm>): LineInput | { error: string } {
  if (typeof f.accountId !== 'string' || !UUID.test(f.accountId)) return { error: 'Unknown account.' }
  const id = typeof f.id === 'string' && f.id ? f.id : null
  if (id && !UUID.test(id)) return { error: 'Unknown billing line.' }
  if (f.billingType !== 'store' && f.billingType !== 'user' && f.billingType !== 'fixed') return { error: 'Choose per store, per user or fixed.' }
  const cycle = f.billingCycle || null
  if (cycle && !['monthly', 'quarterly', 'half_yearly', 'yearly'].includes(cycle)) return { error: 'Choose a billing cycle.' }
  if (f.status !== 'active' && f.status !== 'hold' && f.status !== 'churned') return { error: 'Choose a status.' }
  const rate = money(f.rate)
  if (rate !== null && (!Number.isFinite(rate) || rate < 0)) return { error: 'Enter the rate as a number.' }
  const currency = f.currency ? (CURRENCIES.includes(f.currency as Currency) ? f.currency as Currency : undefined) : null
  if (currency === undefined) return { error: 'Choose INR, USD or AED.' }
  if (rate !== null && !currency) return { error: 'Choose the currency of the rate.' }
  const start = date(f.serviceStart)
  if (start && !isIsoDate(start)) return { error: 'Enter a valid service start date.' }
  return { id, account_id: f.accountId, label: text(f.label, 200), billing_entity: text(f.billingEntity, 100), billing_type: f.billingType, billing_cycle: cycle as LineInput['billing_cycle'], status: f.status, rate, currency: rate === null ? null : currency, service_start: start, archived: !!f.archived }
}

export type InvoiceForm = { id?: string; accountId: string; invoiceNo: string; invoiceDate: string; billingPeriod: string; currency: string; amount: string; dueDate: string; status: string; paidOn: string; expectedOn: string; followupNote: string; received: string; disputed: boolean; creditFor: string }
export type InvoiceInput = { id: string | null; account_id: string; invoice_no: string; invoice_date: string; billing_period: string | null; currency: Currency; amount: number; due_date: string | null; status: InvoiceStatus; paid_on: string | null; expected_on: string | null; followup_note: string | null; received_amount: number | null; disputed: boolean; credit_for: string | null }
export function parseInvoiceInput(f: Partial<InvoiceForm>, today: string): InvoiceInput | { error: string } {
  if (typeof f.accountId !== 'string' || !UUID.test(f.accountId)) return { error: 'Choose the account.' }
  const id = typeof f.id === 'string' && f.id ? f.id : null
  if (id && !UUID.test(id)) return { error: 'Unknown invoice.' }
  const invoiceNo = text(f.invoiceNo, 100)
  if (!invoiceNo) return { error: 'Enter the invoice number.' }
  const invoiceDate = date(f.invoiceDate)
  if (!invoiceDate || !isIsoDate(invoiceDate)) return { error: 'Enter the invoice date.' }
  if (!CURRENCIES.includes(f.currency as Currency)) return { error: 'Choose the currency.' }
  const amount = money(f.amount)
  if (amount === null || !Number.isFinite(amount) || amount < 0) return { error: 'Enter the invoice amount.' }
  if (!['open', 'paid', 'credit_note', 'void'].includes(f.status ?? '')) return { error: 'Choose the payment status.' }
  const dates = { due_date: date(f.dueDate), paid_on: date(f.paidOn), expected_on: date(f.expectedOn) }
  for (const v of Object.values(dates)) if (v && !isIsoDate(v)) return { error: 'Enter valid dates.' }
  if (dates.due_date && dates.due_date < invoiceDate) return { error: 'The due date is before the invoice date.' }
  if (f.status === 'paid') {
    if (!dates.paid_on) return { error: 'Enter the date it was paid.' }
    if (dates.paid_on > today) return { error: 'The payment date cannot be in the future.' }
  } else dates.paid_on = null
  const received = f.status === 'open' ? money(f.received) : null
  if (received !== null && (!Number.isFinite(received) || received < 0)) return { error: 'Enter the amount received as a number.' }
  if (received !== null && received >= amount) return { error: 'The full amount is received: mark it paid instead.' }
  const creditFor = f.status === 'credit_note' && f.creditFor ? f.creditFor : null
  if (creditFor && (!UUID.test(creditFor) || creditFor === id)) return { error: 'Choose the invoice this credit note is for.' }
  return { id, account_id: f.accountId, invoice_no: invoiceNo, invoice_date: invoiceDate, billing_period: text(f.billingPeriod, 50), currency: f.currency as Currency, amount, status: f.status as InvoiceStatus, followup_note: text(f.followupNote, 1000), ...dates,
    received_amount: received || null, disputed: f.status === 'open' && !!f.disputed, credit_for: creditFor }
}

export type AdjustmentForm = { id?: string; accountId: string; onDate: string; kind: string; stores: string; currency: string; amount: string; remarks: string; confirmedOver: string; confirmedBy: string; approvalRef: string; collectionDelay: string }
export type AdjustmentInput = Omit<CsmAdjustmentRow, 'id' | 'source' | 'amount'> & { id: string | null; amount: number | null }
export function parseAdjustmentInput(f: Partial<AdjustmentForm>): AdjustmentInput | { error: string } {
  if (typeof f.accountId !== 'string' || !UUID.test(f.accountId)) return { error: 'Choose the account.' }
  const id = typeof f.id === 'string' && f.id ? f.id : null
  if (id && !UUID.test(id)) return { error: 'Unknown adjustment.' }
  const onDate = date(f.onDate)
  if (onDate && !isIsoDate(onDate)) return { error: 'Enter a valid date.' }
  const kind = ADJUSTMENT_KINDS.find(k => k.value === f.kind)?.value
  if (!kind) return { error: 'Choose what kind of adjustment.' }
  const stores = whole(f.stores)
  if (stores !== null && (!Number.isInteger(stores) || stores < 0)) return { error: 'Stores must be a whole number.' }
  const amount = money(f.amount)
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return { error: 'Enter the amount as a number.' }
  const currency = f.currency ? (CURRENCIES.includes(f.currency as Currency) ? f.currency as Currency : null) : null
  if (amount !== null && !currency) return { error: 'Choose the currency for the amount.' }
  const remarks = text(f.remarks, 2000)
  if (!remarks) return { error: 'Describe the adjustment.' }
  return { id, account_id: f.accountId, on_date: onDate, kind, stores, currency: amount === null ? null : currency, amount, remarks,
    confirmed_over: text(f.confirmedOver, 200), confirmed_by: text(f.confirmedBy, 200), approval_ref: text(f.approvalRef, 500), collection_delay: text(f.collectionDelay, 500) }
}

/** A credit note settles an open or paid invoice of the same account, in the same currency. */
export function creditTargetError(target: { account_id: string; status: string; currency: string } | null, note: { account_id: string; credit_for: string | null; currency: string }): string | null {
  if (!note.credit_for) return null
  if (!target) return 'Choose the invoice this credit note is for.'
  if (target.account_id !== note.account_id) return 'A credit note must be for an invoice of the same account.'
  if (target.currency !== note.currency) return 'A credit note must be in the same currency as its invoice.'
  if (target.status !== 'open' && target.status !== 'paid') return 'A credit note can only be for an open or paid invoice.'
  return null
}
export const INVOICED_LINE = 'Some months on this line are marked invoiced. Untick "Invoiced" on those months first, so billed history does not change without anyone noticing.'
