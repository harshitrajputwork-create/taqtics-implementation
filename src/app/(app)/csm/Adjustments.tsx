'use client'

import { Fragment, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import type { CsmAccount } from '@/lib/csm'
import { ADJUSTMENT_KINDS, CURRENCIES, adjustmentLabel, type AdjustmentForm, type AdjustmentKind, type CsmAdjustmentRow } from '@/lib/csm-billing'
import { downloadCsv } from '@/lib/utils'
import type { CsmActions } from './types'
import { Field, SaveRow, card, chip, day, head, input, money, primaryButton, th, useSave } from './ui'

const emptyAdjustment = (accountId: string, today: string): AdjustmentForm => ({ accountId, onDate: today, kind: '', stores: '', currency: '', amount: '', remarks: '', confirmedOver: '', confirmedBy: '', approvalRef: '', collectionDelay: '' })
const formOf = (a: CsmAdjustmentRow): AdjustmentForm => ({ id: a.id, accountId: a.account_id, onDate: a.on_date ?? '', kind: a.kind, stores: a.stores?.toString() ?? '', currency: a.currency ?? '', amount: a.amount === null ? '' : String(a.amount), remarks: a.remarks, confirmedOver: a.confirmed_over ?? '', confirmedBy: a.confirmed_by ?? '', approvalRef: a.approval_ref ?? '', collectionDelay: a.collection_delay ?? '' })
const amountOf = (a: CsmAdjustmentRow) => (a.amount === null || a.currency === null ? null : money(Number(a.amount), a.currency))

export function AdjustmentFormPanel({ initial, accounts, saveAdjustment, disabled, onDone }: { initial: AdjustmentForm; accounts: { id: string; name: string }[] | null; saveAdjustment: CsmActions['saveAdjustment']; disabled: boolean; onDone: () => void }) {
  const [f, setF] = useState<AdjustmentForm>(initial)
  const s = useSave()
  const set = (key: keyof AdjustmentForm) => (e: { target: { value: string } }) => { setF(prev => ({ ...prev, [key]: e.target.value })); s.setError('') }
  return (
    <form className="space-y-2 rounded-lg border border-gray-200 bg-white p-3" onSubmit={e => { e.preventDefault(); s.run(() => saveAdjustment(f), onDone) }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {accounts && <Field text="Account" wide><Select aria-label="Account" value={f.accountId} disabled={disabled} onChange={set('accountId')} className={input}>
          <option value="">Choose…</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select></Field>}
        <Field text="Date (if known)"><DateInput value={f.onDate} disabled={disabled} onChange={set('onDate')} className={input} /></Field>
        <Field text="Kind"><Select aria-label="Kind" value={f.kind} disabled={disabled} onChange={set('kind')} className={input}>
          <option value="">Choose…</option>{ADJUSTMENT_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
        </Select></Field>
        <Field text="Stores"><input value={f.stores} disabled={disabled} inputMode="numeric" onChange={set('stores')} className={input} /></Field>
        <Field text="Amount"><div className="flex gap-1">
          <Select aria-label="Currency" value={f.currency} disabled={disabled} onChange={set('currency')} className={`${input} w-20`}><option value="">—</option>{CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}</Select>
          <input aria-label="Amount" value={f.amount} disabled={disabled} inputMode="decimal" onChange={set('amount')} className={input} />
        </div></Field>
        <Field text="What and why" wide><textarea value={f.remarks} disabled={disabled} maxLength={2000} rows={2} onChange={set('remarks')} className={input} /></Field>
        <Field text="Confirmed over"><input value={f.confirmedOver} disabled={disabled} maxLength={200} placeholder="Mail (client), Slack…" onChange={set('confirmedOver')} className={input} /></Field>
        <Field text="Confirmed by"><input value={f.confirmedBy} disabled={disabled} maxLength={200} onChange={set('confirmedBy')} className={input} /></Field>
        <Field text="Approval (link or subject)" wide><input value={f.approvalRef} disabled={disabled} maxLength={500} onChange={set('approvalRef')} className={input} /></Field>
        <Field text="Delay in collection" wide><input value={f.collectionDelay} disabled={disabled} maxLength={500} onChange={set('collectionDelay')} className={input} /></Field>
      </div>
      <SaveRow s={s} disabled={disabled} text={initial.id ? 'Save adjustment' : 'Add adjustment'} onCancel={onDone} />
    </form>
  )
}

/** An account's adjustments inside its details. */
export function AccountAdjustments({ a, today, actions, disabled }: { a: CsmAccount; today: string; actions: CsmActions; disabled: boolean }) {
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-baseline gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Adjustments</p>
        <button type="button" disabled={disabled} onClick={() => setEditing('new')} className="ml-auto text-[11px] font-medium text-blue-700 hover:underline disabled:text-gray-400">Add adjustment</button>
      </div>
      {editing === 'new' && <AdjustmentFormPanel initial={emptyAdjustment(a.id, today)} accounts={null} saveAdjustment={actions.saveAdjustment} disabled={disabled} onDone={() => setEditing(null)} />}
      {!a.adjustments.length && editing !== 'new' && <p className="text-gray-400">No adjustments.</p>}
      {a.adjustments.map(x => editing === x.id
        ? <AdjustmentFormPanel key={x.id} initial={formOf(x)} accounts={null} saveAdjustment={actions.saveAdjustment} disabled={disabled} onDone={() => setEditing(null)} />
        : (
          <button key={x.id} type="button" onClick={() => setEditing(x.id)} className="block w-full rounded-md px-1 py-0.5 text-left hover:bg-white">
            <span className="text-gray-500">{x.on_date ? day(x.on_date) : 'No date'}</span> · <span className="font-medium text-gray-900">{adjustmentLabel(x.kind)}</span>
            {x.stores !== null && <span className="text-gray-700"> · {x.stores} stores</span>}{amountOf(x) && <span className="text-gray-700"> · {amountOf(x)}</span>}
            <span className="block text-[11px] text-gray-600 line-clamp-2">{x.remarks}</span>
          </button>
        ))}
    </div>
  )
}

export default function AdjustmentsView({ accounts, today, actions, disabled }: { accounts: CsmAccount[]; today: string; actions: CsmActions; disabled: boolean }) {
  const [kind, setKind] = useState<AdjustmentKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const all = useMemo(() => accounts.flatMap(a => a.adjustments.map(x => ({ ...x, accountName: a.name, owner: a.owner }))).sort((x, y) => (y.on_date ?? '').localeCompare(x.on_date ?? '')), [accounts])
  const q = query.trim().toLowerCase()
  const rows = all.filter(x => (kind === 'all' || x.kind === kind) && (!q || x.accountName.toLowerCase().includes(q) || x.remarks.toLowerCase().includes(q)))
  const kinds = ADJUSTMENT_KINDS.filter(k => all.some(x => x.kind === k.value))

  function exportCsv() {
    downloadCsv(`adjustments-${today}.csv`, ['Date', 'Account', 'Account manager', 'Kind', 'Stores', 'Currency', 'Amount', 'What and why', 'Confirmed over', 'Confirmed by', 'Approval', 'Delay in collection'],
      rows.map(x => [x.on_date ?? '', x.accountName, x.owner, adjustmentLabel(x.kind), x.stores?.toString() ?? '', x.currency ?? '', x.amount === null ? '' : String(x.amount), x.remarks, x.confirmed_over ?? '', x.confirmed_by ?? '', x.approval_ref ?? '', x.collection_delay ?? '']))
  }

  return (
    <div className="space-y-3">
      {adding && <div className={`${card} p-3`}><AdjustmentFormPanel initial={emptyAdjustment('', today)} accounts={accounts.map(a => ({ id: a.id, name: a.name })).sort((x, y) => x.name.localeCompare(y.name))} saveAdjustment={actions.saveAdjustment} disabled={disabled} onDone={() => setAdding(false)} /></div>}
      <div className={card}>
        <div className={head}>
          <p className="text-sm font-semibold text-gray-900">Adjustments</p><span className="text-[11px] text-gray-500">Billing changes outside the monthly counts, with who approved them. Latest first.</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <input aria-label="Search adjustments" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" className="w-36 text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white" />
            {kinds.length > 1 && <div className="flex flex-wrap rounded-lg bg-gray-100 p-0.5" role="group" aria-label="Kind">
              <button type="button" aria-pressed={kind === 'all'} onClick={() => setKind('all')} className={chip(kind === 'all')}>All ({all.length})</button>
              {kinds.map(k => <button key={k.value} type="button" aria-pressed={kind === k.value} onClick={() => setKind(k.value)} className={chip(kind === k.value)}>{k.label}</button>)}
            </div>}
            <button type="button" onClick={exportCsv} className="text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white text-gray-700 hover:bg-gray-50">Download CSV</button>
            <button type="button" disabled={disabled} onClick={() => setAdding(v => !v)} className={`${primaryButton} inline-flex items-center gap-1`}><Plus className="w-3.5 h-3.5" />Add adjustment</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>Date</th><th className={th}>Account</th><th className={th}>Kind</th><th className={`${th} text-right`}>Stores</th><th className={`${th} text-right`}>Amount</th><th className={th}>What and why</th><th className={th}>Confirmed</th><th className={th}>Delay in collection</th></tr></thead>
            <tbody>
              {rows.map(x => (
                <Fragment key={x.id}>
                  <tr className={`border-t border-gray-100 align-top cursor-pointer hover:bg-gray-50 ${open === x.id ? 'bg-blue-50/40' : ''}`} onClick={() => setOpen(open === x.id ? null : x.id)}>
                    <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{day(x.on_date)}</td>
                    <td className="px-3 py-2 text-gray-900 font-medium">{x.accountName}<span className="block text-[10px] font-normal text-gray-500">{x.owner}</span></td>
                    <td className="px-3 py-2 text-gray-700">{adjustmentLabel(x.kind)}</td>
                    <td className="px-3 py-2 text-right text-gray-700">{x.stores ?? '—'}</td>
                    <td className="px-3 py-2 text-right text-gray-700 whitespace-nowrap">{amountOf(x) ?? '—'}</td>
                    <td className="px-3 py-2 text-gray-700 max-w-[360px]">{x.remarks}</td>
                    <td className="px-3 py-2 text-gray-600">{[x.confirmed_over, x.confirmed_by].filter(Boolean).join(' · ') || '—'}{x.approval_ref && <span className="block text-[10px] text-gray-500 break-all">{x.approval_ref}</span>}</td>
                    <td className="px-3 py-2 text-gray-600 max-w-[200px]">{x.collection_delay ?? '—'}</td>
                  </tr>
                  {open === x.id && <tr><td colSpan={8} className="bg-gray-50 p-3"><AdjustmentFormPanel initial={formOf(x)} accounts={null} saveAdjustment={actions.saveAdjustment} disabled={disabled} onDone={() => setOpen(null)} /></td></tr>}
                </Fragment>
              ))}
              {!rows.length && <tr><td colSpan={8} className="px-4 py-6 text-center text-xs text-gray-400">No adjustments yet. Log mid-cycle store changes, credit notes and rate changes here, with who approved them.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
