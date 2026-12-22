'use client'

import { useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { CYCLE_LABEL, STATUS_LABEL, addMonths, monthOf, type CsmAccount } from '@/lib/csm'
import { BILLABLE_RULE, CURRENCIES, gridRows, gridSummary, portalLineOf, unbilledStores, type GridRow, type LineForm } from '@/lib/csm-billing'
import PortalFetch from './PortalFetch'
import { downloadCsv } from '@/lib/utils'
import type { CsmActions } from './types'
import { Field, Kpi, SaveRow, card, chip, day, head, input, mon, th, useSave } from './ui'

const lineName = (l: { label: string | null; billing_type: string | null }) => l.label || (l.billing_type === 'user' ? 'Users' : l.billing_type === 'fixed' ? 'Fixed fee' : 'Stores')

/** One line of the month: start count, the count on the 15th, a note, verified and invoiced. */
function GridRowEditor({ row, month, saveCount, disabled }: { row: GridRow; month: string; saveCount: CsmActions['saveCount']; disabled: boolean }) {
  const e = row.entry
  const initial = { start: e?.start?.toString() ?? '', mid: e?.mid?.toString() ?? '', note: e?.note ?? '', verified: !!e?.verifiedBy, invoiced: !!e?.invoiced }
  const [f, setF] = useState(initial)
  const s = useSave()
  const dirty = JSON.stringify(f) !== JSON.stringify(initial)
  const countsChanged = f.start !== initial.start || f.mid !== initial.mid || f.note !== initial.note
  const set = (patch: Partial<typeof f>) => { setF(prev => ({ ...prev, ...patch })); s.setError('') }
  const save = () => s.run(() => saveCount({ lineId: row.line.id, month, ...f }))
  const tone = row.state === 'missing' ? 'bg-amber-50/40' : ''
  const numberInput = 'w-16 text-xs text-right border border-gray-200 rounded-md px-1.5 py-1 bg-white'
  const p = row.portal
  // Under a count: "Portal" when the portal filled it and nobody changed it; otherwise the portal's number to use.
  const portalHint = (half: 'start' | 'mid') => {
    if (p?.scope !== 'line') return null
    const value = p[half], source = half === 'start' ? e?.startSource : e?.midSource
    if (source === 'portal' && f[half] === initial[half]) return <span className="mt-0.5 block text-[10px] font-medium text-emerald-700" title="Filled from the operations portal. Type a number to use your own instead.">Portal</span>
    if (value === null || f[half] === String(value)) return null
    return <button type="button" disabled={disabled} onClick={() => set({ [half]: String(value) })} className="mt-0.5 block text-[10px] text-blue-700 hover:underline whitespace-nowrap" title="The operations portal's working stores">Portal: {value} · use</button>
  }
  return (
    <tr className={`border-t border-gray-100 align-top ${tone}`}>
      <td className="px-3 py-1.5">
        <p className="font-medium text-gray-900">{row.accountName}</p>
        <p className="text-[10px] text-gray-500">{row.owner}</p>
      </td>
      <td className="px-3 py-1.5 text-gray-800">
        {lineName(row.line)}
        <span className="block text-[10px] text-gray-500">{[row.line.billing_entity, row.line.billing_type === 'user' ? 'per user' : row.line.billing_type === 'fixed' ? 'fixed' : 'per store', row.line.billing_cycle ? CYCLE_LABEL[row.line.billing_cycle as keyof typeof CYCLE_LABEL] : null, row.line.status !== 'active' ? STATUS_LABEL[row.line.status] : null].filter(Boolean).join(' · ')}</span>
        {p && p.scope !== 'line' && (
          <span className="mt-0.5 block max-w-[220px] text-[10px] text-indigo-700" title={p.scope === 'shared' ? `This portal URL is also linked to ${p.sharedWith.join(', ')}` : 'The portal gives one number for the account, so it is not split across its lines'}>
            Portal {p.tenants.join(' + ')}: {p.start ?? '—'} / {p.mid ?? '—'} {p.scope === 'shared' ? `(shared with ${p.sharedWith.length} other ${p.sharedWith.length === 1 ? 'account' : 'accounts'})` : '(whole account)'}
          </span>
        )}
      </td>
      <td className="px-3 py-1.5 text-right text-gray-600">{row.previous ?? '—'}</td>
      <td className="px-2 py-1.5"><input aria-label={`${row.accountName} ${lineName(row.line)} start of month`} inputMode="numeric" value={f.start} disabled={disabled} onChange={ev => set({ start: ev.target.value })} className={numberInput} />{portalHint('start')}</td>
      <td className="px-2 py-1.5"><input aria-label={`${row.accountName} ${lineName(row.line)} on the 15th`} inputMode="numeric" value={f.mid} disabled={disabled} onChange={ev => set({ mid: ev.target.value })} className={numberInput} />{portalHint('mid')}
        {row.suggestion && p?.scope !== 'line' && (f.start === '' && f.mid === '') && (
          <button type="button" disabled={disabled} onClick={() => set({ start: row.suggestion?.start?.toString() ?? '', mid: row.suggestion?.mid?.toString() ?? '' })}
            className="mt-0.5 block text-[10px] text-blue-700 hover:underline whitespace-nowrap" title="Working stores the tracker counted on the 1st and the 15th">
            Tracker: {row.suggestion.start ?? '—'} / {row.suggestion.mid ?? '—'} · use
          </button>
        )}
      </td>
      <td className="px-3 py-1.5 text-right font-medium text-gray-900">{row.billable ?? '—'}
        {row.change !== null && row.change !== 0 && <span className={`block text-[10px] font-normal ${row.change > 0 ? 'text-emerald-700' : 'text-red-700'}`}>{row.change > 0 ? '+' : ''}{row.change}</span>}
      </td>
      <td className="px-2 py-1.5"><input aria-label={`${row.accountName} note`} value={f.note} disabled={disabled} maxLength={300} placeholder="Hold, fixed fee…" onChange={ev => set({ note: ev.target.value })} className="w-36 text-xs border border-gray-200 rounded-md px-1.5 py-1 bg-white" /></td>
      <td className="px-3 py-1.5 text-[11px] text-gray-600 whitespace-nowrap">
        {e?.updatedBy ?? '—'}
        <label className="mt-0.5 flex items-center gap-1 text-gray-700"><input type="checkbox" checked={f.verified} disabled={disabled} onChange={ev => set({ verified: ev.target.checked })} />Verified{e?.verifiedBy && !countsChanged ? ` · ${e.verifiedBy}` : ''}</label>
        {row.selfVerified && !countsChanged && <span className="text-[10px] text-amber-700">Verified by the person who entered it</span>}
        {f.verified && countsChanged && initial.verified && <span className="text-[10px] text-amber-700">Count changed: verify again</span>}
      </td>
      <td className="px-3 py-1.5"><input type="checkbox" aria-label={`${row.accountName} invoiced`} checked={f.invoiced} disabled={disabled} onChange={ev => set({ invoiced: ev.target.checked })} /></td>
      <td className={`sticky right-0 px-3 py-1.5 whitespace-nowrap shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.15)] ${row.state === 'missing' ? 'bg-amber-50' : 'bg-white'}`}>
        <button type="button" onClick={save} disabled={disabled || !dirty || s.pending} className="csm-primary px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-40">{s.pending ? 'Saving…' : 'Save'}</button>
        {s.saved && !dirty && <span className="ml-1 text-[10px] text-emerald-700">Saved</span>}
        {s.error && <span role="alert" className="block max-w-[160px] whitespace-normal text-[10px] text-red-700">{s.error}</span>}
      </td>
    </tr>
  )
}

export default function BillingGrid({ accounts, today, actions, disabled, portal }: { accounts: CsmAccount[]; today: string; actions: CsmActions; disabled: boolean; portal: { latest: string | null; canFetch: boolean } }) {
  const [month, setMonth] = useState(monthOf(today))
  const [show, setShow] = useState<'all' | 'missing' | 'unverified' | 'changed' | 'unlinked'>('all')
  const [query, setQuery] = useState('')
  const all = useMemo(() => gridRows(accounts, month), [accounts, month])
  const q = query.trim().toLowerCase()
  const rows = all.filter(r => (!q || r.accountName.toLowerCase().includes(q) || (r.line.label ?? '').toLowerCase().includes(q))
    && (show === 'all' || (show === 'missing' ? r.state === 'missing' : show === 'unverified' ? r.state === 'entered' : show === 'unlinked' ? !r.portal && (r.line.billing_type ?? 'store') === 'store' : r.change !== null && r.change !== 0)))
  const unlinkedRows = all.filter(r => !r.portal && (r.line.billing_type ?? 'store') === 'store').length
  // How many accounts the portal fills by itself, and why the others need typing.
  const live = accounts.filter(a => a.status === 'active' && !a.archived)
  const coverage = {
    auto: live.filter(a => portalLineOf(a)).length,
    linkedByHand: live.filter(a => a.portals.length && !portalLineOf(a)).length,
    unlinked: live.filter(a => !a.portals.length && a.lines.some(l => l.billing_type === 'store' && l.status === 'active')).length,
  }
  const sum = gridSummary(all)
  const thisMonth = monthOf(today)
  const unbilled = useMemo(() => unbilledStores(accounts, month), [accounts, month])
  const linked = accounts.filter(a => a.linked && a.status !== 'churned').length

  function exportCsv() {
    downloadCsv(`billing-${month.slice(0, 7)}.csv`, ['Account', 'Account manager', 'Line', 'Billing entity', 'Type', 'Cycle', 'Rate', 'Start of month', 'On the 15th', 'Billed count', 'Last month', 'Note', 'Updated by', 'Verified by', 'Invoiced'],
      all.map(r => [r.accountName, r.owner, lineName(r.line), r.line.billing_entity ?? '', r.line.billing_type ?? '', r.line.billing_cycle ? CYCLE_LABEL[r.line.billing_cycle as keyof typeof CYCLE_LABEL] : '', r.line.rate?.toString() ?? r.line.rate_note ?? '',
        r.entry?.start?.toString() ?? '', r.entry?.mid?.toString() ?? '', r.billable?.toString() ?? '', r.previous?.toString() ?? '', r.entry?.note ?? '', r.entry?.updatedBy ?? '', r.entry?.verifiedBy ?? '', r.entry?.invoiced ? 'Yes' : 'No']))
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-0.5">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))} className="rounded-md p-1 text-gray-600 hover:bg-gray-100"><ChevronLeft className="w-4 h-4" /></button>
          <span className="min-w-[88px] text-center text-sm font-semibold text-gray-900">{format(parseISO(month), 'MMMM yyyy')}</span>
          <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(addMonths(month, 1))} className="rounded-md p-1 text-gray-600 hover:bg-gray-100 disabled:opacity-30"><ChevronRight className="w-4 h-4" /></button>
        </div>
        {month !== thisMonth && <button type="button" onClick={() => setMonth(thisMonth)} className="text-xs text-blue-700 hover:underline">This month</button>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <input aria-label="Search lines" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" className="w-36 text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white" />
          <div className="flex rounded-lg bg-gray-100 p-0.5" role="group" aria-label="Show">
            {([['all', `All (${all.length})`], ['missing', `Not entered (${all.length - sum.entered})`], ['unverified', `Not verified (${sum.entered - sum.verified})`], ['changed', `Changed (${sum.changed})`], ['unlinked', `No portal URL (${unlinkedRows})`]] as const).map(([v, t]) => (
              <button key={v} type="button" aria-pressed={show === v} onClick={() => setShow(v)} className={chip(show === v)}>{t}</button>
            ))}
          </div>
          <button type="button" onClick={exportCsv} className="text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white text-gray-700 hover:bg-gray-50">Download {mon(month)} CSV</button>
        </div>
      </div>

      <div className={`${card} px-4 py-3 space-y-1.5`}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="text-sm font-semibold text-gray-900">From the operations portal</p>
          <span className="text-[11px] text-gray-600">{coverage.auto} accounts fill themselves on the 1st and 15th · {coverage.linkedByHand} linked but typed by hand (several store lines, per user, or a shared URL) · {coverage.unlinked} store accounts have no portal URL yet</span>
        </div>
        <PortalFetch latest={portal.latest} canFetch={portal.canFetch} fetchNow={actions.fetchPortalNow} disabled={disabled} />
        <p className="text-[11px] text-gray-500">Link an account to its portal URL on its page, under Portal URLs. A count the portal filled says &quot;Portal&quot;; type a different number and save to use your own, and the portal leaves it alone after that.</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
        <Kpi value={`${sum.entered} / ${sum.lines}`} label="Lines counted" tone={sum.entered < sum.lines ? 'amber' : undefined} detail={`${sum.lines - sum.entered} still to enter`} />
        <Kpi value={`${sum.verified} / ${sum.entered}`} label="Verified" tone={sum.verified < sum.entered ? 'amber' : undefined} detail="Of the lines counted" />
        <Kpi value={`${sum.invoiced} / ${sum.lines}`} label="Invoiced" />
        <Kpi value={sum.stores.toLocaleString('en-IN')} label="Billed stores" detail="Per-store lines" />
        <Kpi value={sum.users.toLocaleString('en-IN')} label="Billed users" detail="Per-user lines" />
        <Kpi value={String(sum.changed)} label="Changed vs last count" detail="Lines up or down" />
      </div>

      <div className={card}>
        <div className={head}>
          <p className="text-sm font-semibold text-gray-900">Working stores above billed</p>
          <span className="text-[11px] text-gray-500">Working stores the tracker counted against the stores billed for {format(parseISO(month), 'MMMM')}</span>
          {unbilled.length > 0 && <span className="ml-auto text-xs font-semibold text-amber-700">{unbilled.reduce((s, u) => s + u.gap, 0).toLocaleString('en-IN')} stores across {unbilled.length} {unbilled.length === 1 ? 'account' : 'accounts'}</span>}
        </div>
        {unbilled.length ? (
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>Account</th><th className={`${th} text-right`}>Billed</th><th className={`${th} text-right`}>Working</th><th className={`${th} text-right`}>Gap</th><th className={th}>Tracker count on</th></tr></thead>
            <tbody>{unbilled.map(u => (
              <tr key={u.accountId} className="border-t border-gray-100">
                <td className="px-3 py-1.5 text-gray-800">{u.name}<span className="block text-[10px] text-gray-500">{u.owner}</span></td>
                <td className="px-3 py-1.5 text-right">{u.billed}</td><td className="px-3 py-1.5 text-right">{u.functional}</td>
                <td className="px-3 py-1.5 text-right font-semibold text-amber-700">+{u.gap}</td><td className="px-3 py-1.5 text-gray-600">{day(u.date)}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <p className="px-4 py-3 text-xs text-gray-500">None found.</p>}
        <p className="border-t border-gray-100 px-4 py-2 text-[11px] text-gray-500">Only accounts linked to the tracker have a tracker count ({linked} live accounts now), and only when every store line is counted for the month.</p>
      </div>

      <div className={card}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Counts for {format(parseISO(month), 'MMMM yyyy')}</p><span className="text-[11px] text-gray-500">Live accounts and lines. Each row saves on its own. Amber rows have nothing entered yet.</span></div>
        <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 sticky top-0 z-10"><tr>
              <th className={th}>Account</th><th className={th}>Line</th><th className={`${th} text-right`}>Last count</th><th className={th}>1st</th><th className={th}>15th</th><th className={`${th} text-right`}>Billed</th><th className={th}>Note</th><th className={th}>Updated · verified</th><th className={th}>Invoiced</th><th className={`${th} sticky right-0 bg-gray-50`}><span className="sr-only">Save</span></th>
            </tr></thead>
            <tbody>
              {rows.map(r => <GridRowEditor key={`${r.line.id}-${month}-${r.entry?.start}-${r.entry?.mid}-${r.entry?.note}-${r.entry?.verifiedBy}-${r.entry?.invoiced}`} row={r} month={month} saveCount={actions.saveCount} disabled={disabled} />)}
              {!rows.length && <tr><td colSpan={10} className="px-4 py-6 text-center text-xs text-gray-400">No lines match.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-[11px] text-gray-500">{BILLABLE_RULE} Anyone can tick Verified; it records their name, and a changed count needs verifying again. The portal fills the 1st and 15th for accounts linked to one portal URL (or several) with one store line; it never changes a count someone typed, verified or invoiced. &quot;Tracker&quot; offers the working stores the tracker counted, for accounts linked to it. Anything else stays empty until someone enters it. Add or edit lines from an account&apos;s details.</p>
    </div>
  )
}

const EMPTY_LINE = (accountId: string): LineForm => ({ accountId, label: '', billingEntity: '', billingType: 'store', billingCycle: '', status: 'active', rate: '', currency: '', serviceStart: '' })

export function lineFormOf(l: CsmAccount['lines'][number]): LineForm {
  return { id: l.id, accountId: l.account_id, label: l.label ?? '', billingEntity: l.billing_entity ?? '', billingType: l.billing_type ?? 'store', billingCycle: l.billing_cycle ?? '', archived: !!l.archived, status: l.status, rate: l.rate?.toString() ?? '', currency: l.currency ?? '', serviceStart: l.service_start ?? '' }
}

export function LineFormPanel({ accountId, initial, saveLine, disabled, onDone }: { accountId: string; initial?: LineForm; saveLine: CsmActions['saveLine']; disabled: boolean; onDone: () => void }) {
  const [f, setF] = useState<LineForm>(initial ?? EMPTY_LINE(accountId))
  const s = useSave()
  const set = (key: keyof LineForm) => (e: { target: { value: string } }) => { setF(prev => ({ ...prev, [key]: e.target.value })); s.setError('') }
  return (
    <form className="space-y-2 rounded-lg border border-gray-200 bg-white p-3" onSubmit={e => { e.preventDefault(); s.run(() => saveLine(f), onDone) }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        <Field text="Line name" wide><input value={f.label} disabled={disabled} maxLength={200} placeholder="e.g. No. of HO users, Saudi Arabia" onChange={set('label')} className={input} /></Field>
        <Field text="Billing entity"><input value={f.billingEntity} disabled={disabled} maxLength={100} placeholder="India, Fze…" onChange={set('billingEntity')} className={input} /></Field>
        <Field text="Billed"><Select aria-label="Billed" value={f.billingType} disabled={disabled} onChange={set('billingType')} className={input}>
          <option value="store">Per store</option><option value="user">Per user</option><option value="fixed">Fixed fee</option>
        </Select></Field>
        <Field text="Cycle"><Select aria-label="Cycle" value={f.billingCycle} disabled={disabled} onChange={set('billingCycle')} className={input}>
          <option value="">Not set</option>{Object.entries(CYCLE_LABEL).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select></Field>
        <Field text={f.billingType === 'fixed' ? 'Fee per month' : `Rate per ${f.billingType === 'user' ? 'user' : 'store'}, per month`}><input value={f.rate} disabled={disabled} inputMode="decimal" onChange={set('rate')} className={input} /></Field>
        <Field text="Currency of the rate"><Select aria-label="Currency of the rate" value={f.currency ?? ''} disabled={disabled} onChange={set('currency')} className={input}>
          <option value="">Not entered</option>{CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
        </Select></Field>
        <Field text="Service start"><DateInput value={f.serviceStart} disabled={disabled} onChange={set('serviceStart')} className={input} /></Field>
        <Field text="Status"><Select aria-label="Line status" value={f.status} disabled={disabled} onChange={set('status')} className={input}>
          {(['active', 'hold', 'churned'] as const).map(v => <option key={v} value={v}>{STATUS_LABEL[v]}</option>)}
        </Select></Field>
      </div>
      {initial?.id && <label className="flex items-center gap-1.5 text-xs text-gray-700"><input type="checkbox" checked={!!f.archived} disabled={disabled} onChange={e => { setF(prev => ({ ...prev, archived: e.target.checked })); s.setError('') }} />Entered by mistake: leave this line and its counts out of every total (not allowed once a month is marked invoiced)</label>}
      <SaveRow s={s} disabled={disabled} text={initial?.id ? 'Save line' : 'Add line'} onCancel={onDone} />
    </form>
  )
}
