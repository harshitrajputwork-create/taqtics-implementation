'use client'

import { Fragment, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import type { CsmAccount } from '@/lib/csm'
import { AGE_BUCKETS, CURRENCIES, INVOICE_STATE_LABEL, hasMoney, invoiceSummary, sumMoney, type Invoice, type InvoiceForm, type InvoiceState } from '@/lib/csm-billing'
import { downloadCsv } from '@/lib/utils'
import type { CsmActions } from './types'
import { Bars, Field, Kpi, SaveRow, amounts, card, chip, day, head, input, money, plural, primaryButton, th, useSave } from './ui'

const STATE_STYLE: Record<InvoiceState, string> = {
  overdue: 'bg-red-50 text-red-800 border-red-200',
  due: 'bg-amber-50 text-amber-800 border-amber-200',
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  settled: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  credit_note: 'bg-gray-50 text-gray-700 border-gray-200',
  void: 'bg-gray-50 text-gray-500 border-gray-200',
}
export function InvoiceBadge({ i }: { i: Invoice }) {
  return <span className="inline-flex flex-wrap gap-1">
    <span className={`inline-flex rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${STATE_STYLE[i.state]}`}>{INVOICE_STATE_LABEL[i.state]}{i.daysOverdue ? ` · ${i.daysOverdue}d` : ''}</span>
    {i.disputed && <span className="inline-flex rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-800">Disputed</span>}
    {i.refundDue > 0 && <span className="inline-flex rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800">Refund owed {money(i.refundDue, i.currency)}</span>}
    {(i.state === 'due' || i.state === 'overdue') && (i.received > 0 || i.credited > 0) && <span className="inline-flex rounded-md border border-gray-200 bg-white px-1.5 py-0.5 text-[11px] text-gray-700">{money(i.outstanding, i.currency)} left</span>}
  </span>
}

type InvoiceOption = { id: string; label: string }
const optionsOf = (invoices: Invoice[]): InvoiceOption[] => invoices.filter(i => i.status !== 'credit_note' && i.status !== 'void').map(i => ({ id: i.id, label: `${i.invoice_no} · ${day(i.invoice_date)} · ${money(i.amountNum, i.currency)}` }))

const emptyInvoice = (accountId: string, today: string): InvoiceForm => ({ accountId, invoiceNo: '', invoiceDate: today, billingPeriod: '', currency: 'INR', amount: '', dueDate: '', status: 'open', paidOn: '', expectedOn: '', followupNote: '', received: '', disputed: false, creditFor: '' })
const formOf = (i: Invoice): InvoiceForm => ({ id: i.id, accountId: i.account_id, invoiceNo: i.invoice_no, invoiceDate: i.invoice_date, billingPeriod: i.billing_period ?? '', currency: i.currency, amount: String(i.amountNum), dueDate: i.due_date ?? '', status: i.status, paidOn: i.paid_on ?? '', expectedOn: i.expected_on ?? '', followupNote: i.followup_note ?? '', received: i.received ? String(i.received) : '', disputed: i.disputed, creditFor: i.credit_for ?? '' })

export function InvoiceFormPanel({ initial, accounts, invoiceOptions, today, saveInvoice, disabled, onDone }: { initial: InvoiceForm; accounts: { id: string; name: string }[] | null; invoiceOptions: (accountId: string) => InvoiceOption[]; today: string; saveInvoice: CsmActions['saveInvoice']; disabled: boolean; onDone: () => void }) {
  const [f, setF] = useState<InvoiceForm>(initial)
  const s = useSave()
  const set = (key: keyof InvoiceForm) => (e: { target: { value: string } }) => { setF(prev => ({ ...prev, [key]: e.target.value })); s.setError('') }
  const creditOptions = invoiceOptions(f.accountId).filter(o => o.id !== f.id)
  return (
    <form className="space-y-2 rounded-lg border border-gray-200 bg-white p-3" onSubmit={e => { e.preventDefault(); s.run(() => saveInvoice(f), onDone) }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {accounts && <Field text="Account" wide><Select aria-label="Account" value={f.accountId} disabled={disabled} onChange={set('accountId')} className={input}>
          <option value="">Choose…</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select></Field>}
        <Field text="Invoice number"><input value={f.invoiceNo} disabled={disabled} maxLength={100} onChange={set('invoiceNo')} className={input} /></Field>
        <Field text="Invoice date"><DateInput value={f.invoiceDate} disabled={disabled} onChange={set('invoiceDate')} className={input} /></Field>
        <Field text="Billing period"><Select aria-label="Billing period" value={f.billingPeriod} disabled={disabled} onChange={set('billingPeriod')} className={input}>
          <option value="">Not set</option>{['Monthly', 'Quarterly', 'Half Yearly', 'Yearly', 'Onboarding'].map(v => <option key={v} value={v}>{v}</option>)}
          {f.billingPeriod && !['Monthly', 'Quarterly', 'Half Yearly', 'Yearly', 'Onboarding'].includes(f.billingPeriod) && <option value={f.billingPeriod}>{f.billingPeriod}</option>}
        </Select></Field>
        <Field text="Currency"><Select aria-label="Currency" value={f.currency} disabled={disabled} onChange={set('currency')} className={input}>{CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}</Select></Field>
        <Field text="Amount"><input value={f.amount} disabled={disabled} inputMode="decimal" onChange={set('amount')} className={input} /></Field>
        <Field text="Due date"><DateInput value={f.dueDate} disabled={disabled} onChange={set('dueDate')} className={input} /></Field>
        <Field text="Payment"><Select aria-label="Payment status" value={f.status} disabled={disabled} onChange={set('status')} className={input}>
          <option value="open">Not paid yet</option><option value="paid">Paid</option><option value="credit_note">Credit note</option><option value="void">Void</option>
        </Select></Field>
        {f.status === 'paid'
          ? <Field text="Paid on"><DateInput value={f.paidOn} disabled={disabled} max={today} onChange={set('paidOn')} className={input} /></Field>
          : <Field text="Expected payment"><DateInput value={f.expectedOn} disabled={disabled} onChange={set('expectedOn')} className={input} /></Field>}
        {f.status === 'open' && <>
          <Field text="Received so far"><input value={f.received} disabled={disabled} inputMode="decimal" placeholder="Part payment, if any" onChange={set('received')} className={input} /></Field>
          <label className="flex items-center gap-1.5 self-end pb-1.5 text-xs text-gray-700"><input type="checkbox" checked={f.disputed} disabled={disabled} onChange={e => { setF(prev => ({ ...prev, disputed: e.target.checked })); s.setError('') }} />Client disputes it</label>
        </>}
        {f.status === 'credit_note' && <Field text="Credit note for" wide><Select aria-label="Credit note for" value={f.creditFor} disabled={disabled} onChange={set('creditFor')} className={input}>
          <option value="">Not linked to an invoice</option>{creditOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </Select></Field>}
        <Field text="Follow-up note" wide><input value={f.followupNote} disabled={disabled} maxLength={1000} placeholder="Who you chased and what they said" onChange={set('followupNote')} className={input} /></Field>
      </div>
      <SaveRow s={s} disabled={disabled} text={initial.id ? 'Save invoice' : 'Add invoice'} onCancel={onDone} />
    </form>
  )
}

/** An account's invoices inside its details. */
export function AccountInvoices({ a, today, actions, disabled }: { a: CsmAccount; today: string; actions: CsmActions; disabled: boolean }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const list = showAll ? a.invoices : a.invoices.slice(0, 5)
  const options = () => optionsOf(a.invoices)
  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-baseline gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Invoices</p>
        {hasMoney(a.outstanding) && <span className="text-[11px] text-gray-600">{amounts(a.outstanding)} unpaid{hasMoney(a.overdue) ? `, ${amounts(a.overdue)} past due date` : ''}</span>}
        {a.invoices.some(i => i.refundDue > 0) && <span className="text-[11px] font-medium text-sky-800">{amounts(sumMoney(a.invoices.map(i => ({ currency: i.currency, amount: i.refundDue }))))} refund owed</span>}
        <button type="button" disabled={disabled} onClick={() => setEditing('new')} className="ml-auto text-[11px] font-medium text-blue-700 hover:underline disabled:text-gray-400">Add invoice</button>
      </div>
      {editing === 'new' && <InvoiceFormPanel initial={emptyInvoice(a.id, today)} accounts={null} invoiceOptions={options} today={today} saveInvoice={actions.saveInvoice} disabled={disabled} onDone={() => setEditing(null)} />}
      {!a.invoices.length && editing !== 'new' && <p className="text-gray-400">No invoices yet.</p>}
      {list.map(i => editing === i.id
        ? <InvoiceFormPanel key={i.id} initial={formOf(i)} accounts={null} invoiceOptions={options} today={today} saveInvoice={actions.saveInvoice} disabled={disabled} onDone={() => setEditing(null)} />
        : (
          <button key={i.id} type="button" onClick={() => setEditing(i.id)} className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md px-1 py-0.5 text-left hover:bg-white">
            <span className="font-medium text-gray-900">{i.invoice_no}</span><span className="text-gray-500">{day(i.invoice_date)}</span>
            <span className="text-gray-700">{money(i.amountNum, i.currency)}</span><InvoiceBadge i={i} />
            {i.followup_note && <span className="w-full truncate text-[11px] text-gray-500">{i.followup_note}</span>}
          </button>
        ))}
      {a.invoices.length > 5 && <button type="button" onClick={() => setShowAll(v => !v)} className="text-[11px] text-blue-700 hover:underline">{showAll ? 'Show fewer' : `Show all ${a.invoices.length}`}</button>}
    </div>
  )
}

type Row = Invoice & { accountName: string; owner: string }
type Show = 'overdue' | 'due' | 'disputed' | 'refund' | 'paid' | 'closed' | 'all'
const shows = (i: Invoice, s: Show) => s === 'all' ? true
  : s === 'refund' ? i.refundDue > 0
  : s === 'disputed' ? i.disputed && (i.state === 'due' || i.state === 'overdue')
  : s === 'overdue' || s === 'due' ? i.state === s && !i.disputed
  : s === 'paid' ? i.state === 'paid' || i.state === 'settled'
  : i.state === 'credit_note' || i.state === 'void'

export default function InvoicesView({ accounts, today, actions, disabled }: { accounts: CsmAccount[]; today: string; actions: CsmActions; disabled: boolean }) {
  const [show, setShow] = useState<Show>('overdue')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [limit, setLimit] = useState(150)
  const all: Row[] = useMemo(() => accounts.flatMap(a => a.invoices.map(i => ({ ...i, accountName: a.name, owner: a.owner }))).sort((x, y) => (y.daysOverdue ?? -1) - (x.daysOverdue ?? -1) || y.invoice_date.localeCompare(x.invoice_date)), [accounts])
  const sum = invoiceSummary(all, today)
  const q = query.trim().toLowerCase()
  const count = (s: Show) => all.filter(i => shows(i, s)).length
  const rows = all.filter(i => shows(i, show) && (!q || i.accountName.toLowerCase().includes(q) || i.invoice_no.toLowerCase().includes(q)))
  // Accounts with invoices past their due date, oldest first; amounts stay in their own currency.
  const overdueByAccount = [...all.filter(i => i.state === 'overdue' && !i.disputed).reduce((m, i) => {
    const row = m.get(i.accountName) ?? { days: 0, count: 0, items: [] as { currency: Invoice['currency']; amount: number }[] }
    row.days = Math.max(row.days, i.daysOverdue as number); row.count++; row.items.push({ currency: i.currency, amount: i.outstanding })
    return m.set(i.accountName, row)
  }, new Map<string, { days: number; count: number; items: { currency: Invoice['currency']; amount: number }[] }>())].sort((a, b) => b[1].days - a[1].days).slice(0, 8)
  const byAccount = useMemo(() => new Map(accounts.map(a => [a.id, a.invoices])), [accounts])
  const options = (accountId: string) => optionsOf(byAccount.get(accountId) ?? [])

  function exportCsv() {
    downloadCsv(`invoices-${today}.csv`, ['Invoice number', 'Account', 'Account manager', 'Invoice date', 'Billing period', 'Currency', 'Amount', 'Received', 'Credited', 'Outstanding', 'Due date', 'Status', 'Disputed', 'Days overdue', 'Paid on', 'Days to pay', 'Expected payment', 'Follow-up note', 'Follow-up on'],
      rows.map(i => [i.invoice_no, i.accountName, i.owner, i.invoice_date, i.billing_period ?? '', i.currency, String(i.amountNum), String(i.received), String(Math.round(i.credited * 100) / 100), String(i.outstanding), i.due_date ?? '', INVOICE_STATE_LABEL[i.state], i.disputed ? 'Yes' : 'No', i.daysOverdue?.toString() ?? '', i.paid_on ?? '', i.daysToPay?.toString() ?? '', i.expected_on ?? '', i.followup_note ?? '', i.followup_on ?? '']))
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
        <Kpi value={amounts(sum.outstanding, '0')} label="Unpaid" detail={`${plural(sum.overdueCount + sum.dueCount + sum.disputedCount, 'invoice')}${sum.refundCount ? ` · ${amounts(sum.refundDue)} refund owed on ${plural(sum.refundCount, 'invoice')}` : ''}`} />
        <Kpi value={amounts(sum.overdue, '0')} label="Overdue" tone={sum.overdueCount ? 'red' : undefined} detail={`${plural(sum.overdueCount, 'invoice')}${sum.disputedCount ? ` · ${amounts(sum.disputed)} disputed, not counted` : ''}`} />
        <Kpi value={amounts(sum.byBucket['90+'].amount, '0')} label="Over 90 days past due" tone={sum.byBucket['90+'].count ? 'red' : undefined} detail={plural(sum.byBucket['90+'].count, 'invoice')} />
        <Kpi value={String(sum.dueCount)} label="Unpaid, not yet due" detail={[sum.noDueDateCount ? `${sum.noDueDateCount} with no due date entered` : '', sum.partPaidCount ? `${plural(sum.partPaidCount, 'invoice')} part paid` : ''].filter(Boolean).join(' · ') || undefined} />
        <Kpi value={sum.avgDaysToPay === null ? '—' : `${sum.avgDaysToPay} days`} label="Average time to pay" detail={`${sum.paidLast12} paid in 12 months`} />
        <Kpi value={sum.onTimeRate === null ? '—' : `${Math.round(sum.onTimeRate * 100)}%`} label="Paid by the due date" detail="Last 12 months, invoices with a due date" tone={sum.onTimeRate !== null && sum.onTimeRate < 0.5 ? 'amber' : undefined} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">How long past the due date</p><span className="text-[11px] text-gray-500">Number of invoices</span></div>
          <Bars rows={AGE_BUCKETS.map(b => ({ key: b, label: `${b} days`, value: sum.byBucket[b].count, max: sum.overdueCount, right: <><b className="text-gray-900">{plural(sum.byBucket[b].count, 'invoice')}</b>{sum.byBucket[b].count ? ` · ${amounts(sum.byBucket[b].amount)}` : ''}</> }))} empty="Nothing past its due date." />
        </div>
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">Longest past the due date</p><span className="text-[11px] text-gray-500">Days past due of each account&apos;s oldest invoice</span></div>
          <Bars rows={overdueByAccount.map(([name, v]) => ({ key: name, label: name, value: v.days, max: overdueByAccount[0]?.[1].days ?? 0, right: <><b className="text-gray-900">{v.days} days</b> · {amounts(sumMoney(v.items))}</> }))} empty="Nothing past its due date." />
        </div>
      </div>

      {adding && <div className={`${card} p-3`}><InvoiceFormPanel initial={emptyInvoice('', today)} accounts={accounts.map(a => ({ id: a.id, name: a.name })).sort((x, y) => x.name.localeCompare(y.name))} invoiceOptions={options} today={today} saveInvoice={actions.saveInvoice} disabled={disabled} onDone={() => setAdding(false)} /></div>}

      <div className={card}>
        <div className={head}>
          <p className="text-sm font-semibold text-gray-900">Invoices</p><span className="text-[11px] text-gray-500">Most overdue first. Click one to log a follow-up or mark it paid.</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <input aria-label="Search invoices" value={query} onChange={e => setQuery(e.target.value)} placeholder="Account or invoice no." className="w-44 text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white" />
            <div className="flex rounded-lg bg-gray-100 p-0.5" role="group" aria-label="Show">
              {([['overdue', 'Overdue'], ['due', 'Not yet due'], ['disputed', 'Disputed'], ...(sum.refundCount ? [['refund', 'Refund owed'] as const] : []), ['paid', 'Paid'], ['closed', 'Credit note / void'], ['all', 'All']] as const).map(([v, t]) => (
                <button key={v} type="button" aria-pressed={show === v} onClick={() => setShow(v)} className={chip(show === v)}>{t} ({count(v)})</button>
              ))}
            </div>
            <button type="button" onClick={exportCsv} className="text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white text-gray-700 hover:bg-gray-50">Download CSV</button>
            <button type="button" disabled={disabled} onClick={() => setAdding(v => !v)} className={`${primaryButton} inline-flex items-center gap-1`}><Plus className="w-3.5 h-3.5" />Add invoice</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr>
              <th className={th}>Invoice</th><th className={th}>Account</th><th className={th}>Date</th><th className={th}>Period</th><th className={`${th} text-right`}>Amount</th><th className={th}>Due</th><th className={th}>Status</th><th className={th}>Paid / expected</th><th className={th}>Follow-up</th>
            </tr></thead>
            <tbody>
              {rows.slice(0, limit).map(i => (
                <Fragment key={i.id}>
                  <tr className={`border-t border-gray-100 cursor-pointer hover:bg-gray-50 ${open === i.id ? 'bg-blue-50/40' : ''}`} onClick={() => setOpen(open === i.id ? null : i.id)}>
                    <td className="px-3 py-2 font-medium text-gray-900 whitespace-nowrap">{i.invoice_no}</td>
                    <td className="px-3 py-2 text-gray-800">{i.accountName}<span className="block text-[10px] text-gray-500">{i.owner}</span></td>
                    <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{day(i.invoice_date)}</td>
                    <td className="px-3 py-2 text-gray-700">{i.billing_period ?? '—'}</td>
                    <td className="px-3 py-2 text-right text-gray-900 whitespace-nowrap">{money(i.amountNum, i.currency)}</td>
                    <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{i.due_date ? day(i.due_date) : <span className="text-gray-400">Not entered</span>}</td>
                    <td className="px-3 py-2"><InvoiceBadge i={i} /></td>
                    <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{i.state === 'paid' ? `${day(i.paid_on)}${i.daysToPay !== null ? ` · ${i.daysToPay}d` : ''}` : i.expected_on ? `Expected ${day(i.expected_on)}` : '—'}</td>
                    <td className="px-3 py-2 text-gray-600 max-w-[260px]"><span className="line-clamp-2">{i.followup_note ?? '—'}</span>{i.followup_on && <span className="block text-[10px] text-gray-400">{day(i.followup_on)}</span>}</td>
                  </tr>
                  {open === i.id && <tr><td colSpan={9} className="bg-gray-50 p-3"><InvoiceFormPanel initial={formOf(i)} accounts={null} invoiceOptions={options} today={today} saveInvoice={actions.saveInvoice} disabled={disabled} onDone={() => setOpen(null)} /></td></tr>}
                </Fragment>
              ))}
              {!rows.length && <tr><td colSpan={9} className="px-4 py-6 text-center text-xs text-gray-400">No invoices match.</td></tr>}
            </tbody>
          </table>
        </div>
        {rows.length > limit && <div className="border-t border-gray-100 px-4 py-2 text-xs"><button type="button" onClick={() => setLimit(rows.length)} className="text-blue-700 hover:underline">Show all {rows.length}</button></div>}
      </div>
      <p className="text-[11px] text-gray-500">Amounts stay in the currency they were invoiced in. Past the due date means unpaid after the due date entered; an invoice with no due date is never counted as past due. Amounts left take off part payments and linked credit notes. Disputed invoices are not counted as past due.</p>
    </div>
  )
}
