'use client'

import { useState } from 'react'
import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { DOCUMENT_TYPES } from '@/lib/implementations'
import {
  CHURN_REASONS, CURRENT_CSMS, CYCLE_LABEL, HEALTH_LABEL, MODULES, STATUS_LABEL, churnReasonLabel, monthOf,
  type AccountForm, type CsmAccount, type CsmLine,
} from '@/lib/csm'
import { plainText } from '@/lib/rich-text'
import type { CsmActions } from './types'
import { day, input, label, mon, primaryButton, secondaryButton, th, useSave } from './ui'
import { LineFormPanel, lineFormOf } from './BillingGrid'
import { AccountInvoices } from './Invoices'
import { AccountAdjustments } from './Adjustments'
import { AccountSavePlans } from './SavePlans'
import { AccountsMasterDetails, HealthBadge, IcuLog } from './AccountsMaster'
import { PlatformStores } from './PlatformStores'
import PortalLinks, { type PortalOption } from './PortalLinks'
import StoreChanges from './StoreChanges'
import type { OpsStoreChange } from '@/lib/csm-counts'

type SaveAccount = CsmActions['saveAccount']
export type TrackerOption = { id: string; name: string }

// The documents a CSM keeps on every live account; anything else uploaded is listed too.
const KEY_DOCS = ['cof', 'pao', 'purchase_order', 'invoice', 'payment_receipt', 'msa', 'change_request']
const docLabel = (type: string) => DOCUMENT_TYPES.find(d => d.value === type)?.short ?? type

/** Billed stores per month as a small line; one month is a dot. */
export function Sparkline({ series, width = 88, height = 24, name = 'Billed stores' }: { series: { date: string; value: number }[]; width?: number; height?: number; name?: string }) {
  if (!series.length) return <span className="text-[11px] text-gray-400">No counts</span>
  const max = Math.max(...series.map(s => s.value), 1)
  const x = (i: number) => (series.length === 1 ? width / 2 : 3 + i * (width - 6) / (series.length - 1))
  const y = (v: number) => height - 3 - (v / max) * (height - 6)
  const last = series.at(-1)!
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${name}: ${series.map(s => `${mon(s.date)} ${s.value}`).join(', ')}`}>
      <title>{`${name}, ${mon(series[0].date)} to ${mon(last.date)}: ${series[0].value} to ${last.value}`}</title>
      {series.length > 1 && <polyline points={series.map((s, i) => `${x(i)},${y(s.value)}`).join(' ')} fill="none" stroke="#2563eb" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
      <circle cx={x(series.length - 1)} cy={y(last.value)} r="3" fill="#2563eb" stroke="white" strokeWidth="1.5" />
    </svg>
  )
}

export const EMPTY_FORM: AccountForm = {
  name: '', clientId: '', region: '', accountManager: '', size: '', status: 'active', storeCount: '', userCount: '', billingFrequency: '', billingUnit: '',
  spocName: '', spocEmail: '', spocPhone: '', loiDate: '', liveDate: '', renewalDate: '', churnedOn: '', churnReason: '', churnNote: '', churnConfirmedVia: '', billedTill: '', paidTill: '',
  csmName: '', health: '', checklistCount: '', auditCount: '', spocLevel1: '', spocLevel2: '', spocLevel3: '', csmRemarks: '', modules: {},
}
function formOf(a: CsmAccount): AccountForm {
  const r = a.row
  const s = (v: string | number | null) => (v === null ? '' : String(v))
  return {
    id: a.id, name: r.name, clientId: s(r.client_id), region: s(r.region), accountManager: s(r.account_manager), size: s(r.size), status: r.status,
    storeCount: s(r.store_count), userCount: s(r.user_count), billingFrequency: s(r.billing_frequency), billingUnit: s(r.billing_unit), spocName: s(r.spoc_name),
    spocEmail: s(r.spoc_email), spocPhone: s(r.spoc_phone), loiDate: s(r.loi_date), liveDate: s(r.live_date), renewalDate: s(r.renewal_date), churnedOn: s(r.churned_on),
    churnReason: s(r.churn_reason), churnNote: s(r.churn_note), churnConfirmedVia: s(r.churn_confirmed_via), billedTill: s(r.billed_till), paidTill: s(r.paid_till), archived: a.archived,
    csmName: s(r.csm_name ?? null), health: s(r.health ?? null), checklistCount: s(r.checklist_count ?? null), auditCount: s(r.audit_count ?? null),
    spocLevel1: s(r.spoc_level1 ?? null), spocLevel2: s(r.spoc_level2 ?? null), spocLevel3: s(r.spoc_level3 ?? null), csmRemarks: s(r.csm_remarks ?? null),
    modules: Object.fromEntries(MODULES.map(m => [m.key, r.modules?.[m.key] === undefined ? '' : r.modules[m.key] ? 'yes' : 'no'])),
  }
}

export function AccountFormPanel({ initial, saveAccount, trackerOptions, owners, regions, today, disabled, onDone }: {
  initial: AccountForm; saveAccount: SaveAccount; trackerOptions: TrackerOption[]; owners: string[]; regions: string[]; today: string; disabled: boolean; onDone: () => void
}) {
  const [f, setF] = useState<AccountForm>(initial)
  const [localError, setLocalError] = useState('')
  const s = useSave()
  const set = (key: keyof AccountForm) => (e: { target: { value: string } }) => { setF(prev => ({ ...prev, [key]: e.target.value })); setLocalError('') }
  function submit() {
    if (!f.name.trim()) { setLocalError('Enter the account name.'); return }
    if (f.status === 'churned' && !f.churnedOn) { setLocalError('Enter the date the account churned.'); return }
    if (f.status === 'churned' && !f.churnReason) { setLocalError('Choose why the account churned.'); return }
    setLocalError('')
    s.run(() => saveAccount(f), onDone)
  }
  const field = (text: string, el: React.ReactNode, wide = false) => <label className={`text-[11px] text-gray-600 ${wide ? 'sm:col-span-2' : ''}`}>{text}<div className="mt-0.5">{el}</div></label>
  type TextKey = Exclude<keyof AccountForm, 'archived' | 'modules'>
  const text = (key: TextKey, max: number, extra: Record<string, string> = {}) => <input value={f[key] ?? ''} disabled={disabled} maxLength={max} onChange={set(key)} className={input} {...extra} />
  const date = (key: TextKey, max?: string) => <DateInput value={f[key] ?? ''} disabled={disabled} max={max} onChange={set(key)} className={input} />
  return (
    <div className="space-y-3">
      <datalist id="csm-owners">{CURRENT_CSMS.map(o => <option key={o} value={o} />)}</datalist>
      <datalist id="csm-regions">{regions.map(o => <option key={o} value={o} />)}</datalist>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {field('Account name', text('name', 200), true)}
        {field('Tracker account (optional)', <Select aria-label="Tracker account" value={f.clientId} disabled={disabled} onChange={set('clientId')} className={input}>
          <option value="">Not linked</option>{trackerOptions.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>)}
        {field('Status', <Select aria-label="Status" value={f.status} disabled={disabled} onChange={set('status')} className={input}>
          {(['active', 'hold', 'churned'] as const).map(v => <option key={v} value={v}>{STATUS_LABEL[v]}</option>)}
        </Select>)}
        {field('Account manager', text('accountManager', 100, { list: 'csm-owners' }))}
        {field('Region', text('region', 100, { list: 'csm-regions' }))}
        {field('Size', <Select aria-label="Size" value={f.size} disabled={disabled} onChange={set('size')} className={input}>
          <option value="">Not set</option>{['Small', 'Medium', 'Large', 'Enterprise', 'Strategic'].map(v => <option key={v} value={v}>{v}</option>)}
          {f.size && !['Small', 'Medium', 'Large', 'Enterprise', 'Strategic'].includes(f.size) && <option value={f.size}>{f.size}</option>}
        </Select>)}
        {field('Billing frequency', <Select aria-label="Billing frequency" value={f.billingFrequency} disabled={disabled} onChange={set('billingFrequency')} className={input}>
          <option value="">Not set</option>{Object.entries(CYCLE_LABEL).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select>)}
        {field('Stores', text('storeCount', 7, { inputMode: 'numeric' }))}
        {field('Users', text('userCount', 7, { inputMode: 'numeric' }))}
        {field('Billing entity', text('billingUnit', 100))}
        {field('SPOC name', text('spocName', 200))}
        {field('SPOC email', text('spocEmail', 320, { type: 'email' }))}
        {field('SPOC phone', text('spocPhone', 50))}
        {field('LOI signed', date('loiDate'))}
        {field('Live since', date('liveDate'))}
        {field('Renewal date', date('renewalDate'))}
      </div>
      <p className={label}>From the CSM team (Accounts Master)</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {field('CSM', text('csmName', 100, { list: 'csm-owners' }))}
        {field('Health', <Select aria-label="Health" value={f.health ?? ''} disabled={disabled} onChange={set('health')} className={input}>
          <option value="">Not entered</option>{Object.entries(HEALTH_LABEL).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select>)}
        {field('No. of checklists', text('checklistCount', 7, { inputMode: 'numeric' }))}
        {field('No. of audits', text('auditCount', 7, { inputMode: 'numeric' }))}
        {MODULES.map(m => field(m.label, <Select aria-label={m.label} value={f.modules?.[m.key] ?? ''} disabled={disabled} onChange={e => { setF(prev => ({ ...prev, modules: { ...prev.modules, [m.key]: e.target.value } })); setLocalError('') }} className={input}>
          <option value="">Not entered</option><option value="yes">Yes</option><option value="no">No</option>
        </Select>))}
        {field('Level 1 contact', text('spocLevel1', 300))}
        {field('Level 2 contact', text('spocLevel2', 300))}
        {field('Level 3 contact', text('spocLevel3', 300))}
        <span className="hidden lg:block" />
        <label className="text-[11px] text-gray-600 sm:col-span-2 lg:col-span-4">Remarks<div className="mt-0.5"><textarea value={f.csmRemarks ?? ''} rows={2} maxLength={2000} disabled={disabled} onChange={set('csmRemarks')} className={input} /></div></label>
      </div>
      {f.status === 'churned' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 rounded-lg border border-red-100 bg-red-50/40 p-2">
          {field('Churned on', date('churnedOn', today))}
          {field('Reason', <Select aria-label="Churn reason" value={f.churnReason} disabled={disabled} onChange={set('churnReason')} className={input}>
            <option value="">Choose…</option>{CHURN_REASONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </Select>)}
          {field('Billed till', date('billedTill'))}
          {field('Paid till', date('paidTill'))}
          {field('Confirmed over', text('churnConfirmedVia', 200, { placeholder: 'Email, call…' }))}
          {field('What happened', text('churnNote', 1000, { placeholder: 'Optional' }), true)}
        </div>
      )}
      {initial.id && <label className="flex items-center gap-1.5 text-xs text-gray-700"><input type="checkbox" checked={!!f.archived} disabled={disabled} onChange={e => { setF(prev => ({ ...prev, archived: e.target.checked })); setLocalError('') }} />Entered by mistake (a duplicate or a test): keep it, but leave it out of every total and free its tracker link</label>}
      <div className="flex items-center gap-2">
        <button type="button" onClick={submit} disabled={disabled || s.pending} className={primaryButton}>{s.pending ? 'Saving…' : initial.id ? 'Save account' : 'Add account'}</button>
        <button type="button" onClick={onDone} className={secondaryButton}>Cancel</button>
        {(localError || s.error) && <span role="alert" className="text-[11px] text-red-700">{localError || s.error}</span>}
      </div>
    </div>
  )
}

/** The account's billing lines with the last six months of counts, as the sheet keeps them. */
function BillingLines({ accountId, lines, today, saveLine, disabled }: { accountId: string; lines: CsmLine[]; today: string; saveLine: CsmActions['saveLine']; disabled: boolean }) {
  const [editing, setEditing] = useState<string | null>(null)
  const end = monthOf(today)
  const months = Array.from({ length: 6 }, (_, i) => { const d = parseISO(end); d.setMonth(d.getMonth() - 5 + i); return format(d, 'yyyy-MM-01') })
  if (editing) {
    const line = lines.find(l => l.id === editing)
    return <div className="mt-1"><LineFormPanel accountId={accountId} initial={line ? lineFormOf(line) : undefined} saveLine={saveLine} disabled={disabled} onDone={() => setEditing(null)} /></div>
  }
  const addButton = <button type="button" disabled={disabled} onClick={() => setEditing('new')} className="text-[11px] font-medium text-blue-700 hover:underline disabled:text-gray-400">Add line</button>
  if (!lines.length) return <p className="mt-1 text-xs text-gray-400">No billing lines yet. {addButton}</p>
  return (
    <div className="mt-1 overflow-x-auto rounded-lg border border-gray-200 bg-white">
      <table className="w-full text-[11px]">
        <thead className="bg-gray-50"><tr>
          <th className={th}>Line</th><th className={th}>Cycle</th><th className={th}>Rate per month</th>
          {months.map(m => <th key={m} className={`${th} text-right`}>{mon(m)}</th>)}
        </tr></thead>
        <tbody>{lines.map(l => (
          <tr key={l.id} className="border-t border-gray-100 align-top">
            <td className="px-3 py-1.5 text-gray-800">
              {l.label || (l.billing_type === 'user' ? 'Users' : 'Stores')}
              <button type="button" disabled={disabled} onClick={() => setEditing(l.id)} className="ml-1.5 text-[10px] text-blue-700 hover:underline disabled:text-gray-400">Edit</button>
              <span className="block text-[10px] text-gray-500">{[l.billing_entity, l.billing_type === 'user' ? 'per user' : l.billing_type === 'store' ? 'per store' : null, l.status !== 'active' ? STATUS_LABEL[l.status] : null].filter(Boolean).join(' · ')}</span>
            </td>
            <td className="px-3 py-1.5 text-gray-700 whitespace-nowrap">{l.billing_cycle ? CYCLE_LABEL[l.billing_cycle] : '—'}</td>
            <td className="px-3 py-1.5 text-gray-700 whitespace-nowrap">{l.rate !== null && l.rate !== '' ? `${l.currency ? `${l.currency} ` : ''}${l.rate}` : l.rate_note ?? '—'}</td>
            {months.map(m => {
              const c = l.months.find(x => x.month === m)
              const value = c ? (c.start !== null || c.mid !== null ? `${c.start ?? '—'}${c.mid !== null && c.mid !== c.start ? ` → ${c.mid}` : ''}` : c.note) : null
              const who = c ? [c.updatedBy && `Updated by ${c.updatedBy}`, c.verifiedBy && `verified by ${c.verifiedBy}`, c.invoiced && 'invoiced'].filter(Boolean).join(', ') : ''
              return <td key={m} className={`px-3 py-1.5 text-right whitespace-nowrap ${value ? 'text-gray-900' : 'text-gray-300'}`} title={[c?.note, who].filter(Boolean).join(' · ') || undefined}>
                {value ?? '—'}{c?.verifiedBy && <span className="ml-0.5 text-emerald-600" aria-label="verified">✓</span>}
              </td>
            })}
          </tr>
        ))}</tbody>
      </table>
      <p className="flex flex-wrap items-center gap-2 px-3 py-1 text-[10px] text-gray-500 border-t border-gray-100">Start of month → count on the 15th. ✓ verified. Hover a cell for who updated it. Enter counts in Monthly billing. <span className="ml-auto">{addButton}</span></p>
    </div>
  )
}

/** One account on its own page: the details, the CSM team's notes and ICU log, billing, invoices and adjustments. */
export function AccountPage({ a, today, actions, inputsReady, trackerOptions, owners, regions, portalOptions, storeChanges, onBack }: {
  a: CsmAccount; today: string; actions: CsmActions; inputsReady: boolean; trackerOptions: TrackerOption[]; owners: string[]; regions: string[]; portalOptions: PortalOption[]; storeChanges: OpsStoreChange[]; onBack: () => void
}) {
  const [editing, setEditing] = useState(false)
  const present = new Set(a.documents.map(d => d.type))
  const extra = a.documents.filter(d => !KEY_DOCS.includes(d.type))
  const r = a.row
  const fact = (name: string, value: React.ReactNode) => <p className="text-gray-700">{name} <b className="font-medium text-gray-900">{value}</b></p>
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900"><ArrowLeft className="w-3.5 h-3.5" />Back to the list</button>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold text-gray-900">{a.name}</h1>
          <HealthBadge health={a.row.health} />
          <span className="text-xs text-gray-600">{[STATUS_LABEL[a.status], a.owner, a.region, a.size].filter(Boolean).join(' · ')}</span>
        </div>
      </div>
      <div className="rounded-xl border border-gray-200 bg-white px-4 py-4 space-y-4">
      {!inputsReady && <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">Saving needs the CSM workspace SQL. Until it is run, this account is read-only.</p>}
      {editing ? (
        <AccountFormPanel initial={formOf(a)} saveAccount={actions.saveAccount} trackerOptions={trackerOptions} owners={owners} regions={regions} today={today} disabled={!inputsReady} onDone={() => setEditing(false)} />
      ) : <>
        <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
          <div className="space-y-2">
            <p className={label}>Needs attention</p>
            {a.risks.length ? a.risks.map(r => (
              <div key={r.key} className="text-xs">
                <p className="font-medium text-gray-900">{r.label}</p>
                <p className="text-[11px] text-gray-600 break-words">{r.detail}</p>
              </div>
            )) : <p className="text-xs text-gray-500">Nothing flagged.</p>}
          </div>
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <div className="flex items-baseline gap-2"><p className={label}>Account</p>
                <button type="button" onClick={() => setEditing(true)} disabled={!inputsReady} className="ml-auto text-[11px] font-medium text-blue-700 hover:underline disabled:text-gray-400">Edit details</button>
              </div>
              {fact('Status', STATUS_LABEL[a.status])}
              {fact('Account manager', a.owner)}
              {fact('Region · size', [a.region, a.size].filter(Boolean).join(' · ') || '—')}
              {fact('Stores · users', `${a.billedStores ?? '—'} · ${a.billedUsers ?? '—'}`)}
              {fact('Billing', [r.billing_frequency ? CYCLE_LABEL[r.billing_frequency] : null, r.billing_unit].filter(Boolean).join(' · ') || '—')}
              {fact('SPOC', r.spoc_name ?? '—')}
              {r.spoc_email && <p className="text-gray-500 break-all">{r.spoc_email}{r.spoc_phone ? ` · ${r.spoc_phone}` : ''}</p>}
            </div>
            <div className="space-y-1">
              <p className={label}>Dates</p>
              {fact('LOI signed', day(r.loi_date))}
              {a.liveSince || !a.startMonth ? fact('Live since', a.liveSince ? day(a.liveSince) : 'Not entered') : fact('First count in the sheet', `${mon(a.startMonth)}${a.startBeforeData ? ' (the sheet starts here)' : ''}`)}
              {a.status !== 'churned' && fact('Renewal', a.renewal ? day(a.renewal) : 'Not entered')}
              {a.status === 'churned' && <>
                {fact('Churned on', a.churnDate ? day(a.churnDate) : 'Not entered')}
                {fact('Reason', r.churn_reason ? churnReasonLabel(r.churn_reason) : 'Not entered')}
                {!a.churnDate && a.lastBilledMonth && fact('Last billed', mon(a.lastBilledMonth))}
                {fact('Billed till · paid till', `${day(r.billed_till)} · ${day(r.paid_till)}`)}
                {r.churn_confirmed_via && fact('Confirmed over', r.churn_confirmed_via)}
              </>}
            </div>
            {a.statusEvents.length > 0 && <div className="space-y-0.5">
              <p className={label}>Status history</p>
              {a.statusEvents.map(e => <p key={e.id} className="text-gray-700">{day(e.on_date)} <b className="font-medium text-gray-900">{STATUS_LABEL[e.status]}</b>{e.reason ? ` · ${churnReasonLabel(e.reason)}` : ''}<span className="text-gray-400">{e.by_name ? ` · ${e.by_name}` : ''}</span></p>)}
            </div>}
          </div>
          <div className="space-y-3">
            <PortalLinks a={a} options={portalOptions} savePortalLinks={actions.savePortalLinks} disabled={!inputsReady} />
            {a.linked ? (
              <div className="space-y-2 text-xs">
                <p className={label}>From the tracker</p>
                <div className="flex flex-wrap gap-1">
                  {KEY_DOCS.map(t => <span key={t} className={`rounded-md border px-1.5 py-0.5 text-[11px] ${present.has(t) ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-dashed border-gray-300 text-gray-400'}`}>{present.has(t) ? '✓ ' : ''}{docLabel(t)}</span>)}
                  {extra.map((d, i) => <span key={`${d.type}-${i}`} className="rounded-md border border-gray-200 bg-white px-1.5 py-0.5 text-[11px] text-gray-700">{docLabel(d.type)} · {d.reference}</span>)}
                </div>
                {a.lastNote
                  ? <p className="text-gray-700 line-clamp-3"><span className="text-gray-500">{day(a.lastNote.at)}{a.lastNote.by ? ` · ${a.lastNote.by}` : ''}: </span>{plainText(a.lastNote.text)}</p>
                  : <p className="text-gray-400">No notes on this account yet.</p>}
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <Link href={`/clients/${a.linked.id}`} className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">Open {a.linked.name} <ExternalLink className="w-3 h-3" /></Link>
                  {a.linked.accountUrl && <a href={a.linked.accountUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">Open in Taqtics <ExternalLink className="w-3 h-3" /></a>}
                </div>
              </div>
            ) : <p className="text-[11px] text-gray-500">Not linked to a tracker account. Link one under Edit details to see its documents, notes and functional stores.</p>}
          </div>
        </div>
        <StoreChanges a={a} changes={storeChanges} today={today} loadStoreList={actions.loadStoreList} />
        <div className="grid gap-4 grid-cols-1 lg:grid-cols-2 xl:grid-cols-3">
          <AccountsMasterDetails a={a} />
          <IcuLog a={a} actions={actions} today={today} disabled={!inputsReady} />
          <PlatformStores a={a} actions={actions} disabled={!inputsReady} />
        </div>
        <div>
          <div className="flex items-center gap-3"><p className={label}>Billing lines</p><Sparkline name={a.unit === 'users' ? 'Billed users' : 'Billed stores'} series={a.billedSeries.map(m => ({ date: m.month, value: m[a.unit] }))} width={140} height={28} /></div>
          <BillingLines accountId={a.id} lines={a.lines} today={today} saveLine={actions.saveLine} disabled={!inputsReady} />
        </div>
        <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
          <AccountInvoices a={a} today={today} actions={actions} disabled={!inputsReady} />
          <AccountAdjustments a={a} today={today} actions={actions} disabled={!inputsReady} />
          <AccountSavePlans a={a} actions={actions} disabled={!inputsReady} />
        </div>
      </>}
      </div>
    </div>
  )
}
