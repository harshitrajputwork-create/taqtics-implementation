'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Save } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import CountryMultiSelect from '@/components/ui/CountryMultiSelect'
import { INDUSTRIES } from '@/lib/industries'
import { TICKET_SIZES, TRIAL_TICKET_BANDS } from '@/lib/ticket-size'
import { ticketForMrr } from '@/lib/trials'
import { ONBOARDING_PERIOD_OPTIONS, ROLLOUTS, periodOf } from '@/lib/implementations'
import { actionErrorMessage } from '@/lib/action-error'
import { subdomainOf } from '@/lib/utils'
import { updateAccountAction } from '../account-actions'
import type { Client, ConfigOption, Profile } from '@/lib/types'

// lg:!min-h overrides the page-wide 40px field height so this long form stays compact on desktop; phones keep full-size targets
export const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1 lg:!min-h-[32px] focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'
const str = (v: number | string | null | undefined) => (v === null || v === undefined ? '' : String(v))

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-3 pt-2.5 border-t border-gray-200/70 first:mt-0 first:pt-0 first:border-t-0">
      <h4 className="text-[13px] font-semibold text-gray-900 mb-1.5">{title}</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-3 gap-y-2">{children}</div>
    </section>
  )
}

/** Account details. Changing a start date or the period once set asks why, for the change log. */
export default function AccountDetailsForm({ client, configOptions, members, isAdmin, currentUserId, onDone }: {
  client: Client
  configOptions: ConfigOption[]
  members: Profile[]
  isAdmin: boolean
  currentUserId: string | null
  onDone: () => void
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const initial = {
    name: client.name, businessName: client.business_name ?? '', industry: client.industry ?? '', country: client.country ?? '', salesSpoc: client.sales_spoc ?? '', ownerId: client.owner_id ?? '',
    stores: str(client.stores_subscribed), mrr: str(client.mrr_usd), ticketSize: client.ticket_size ?? '', period: String(periodOf(client)),
    tentativeStart: client.tentative_start ?? '', actualStart: client.kickoff_date ?? '', rollout: client.rollout ?? 'single',
    cofNumber: client.cof_number ?? '', paymentReference: client.payment_reference ?? '', accountUrl: client.account_url ?? '', csmName: client.csm_name ?? '',
  }
  const [f, setF] = useState(initial)
  const [reason, setReason] = useState('')
  const [modules, setModules] = useState<string[]>(client.modules ?? [])
  const phases = client.phases ?? []
  const phased = f.rollout === 'phased' || phases.length > 0
  const inPhases = { stores: phases.reduce((s, p) => s + (p.additional_stores ?? 0), 0), mrr: phases.reduce((s, p) => s + Number(p.mrr_usd ?? 0), 0) }
  const set = (key: keyof typeof initial) => (value: string) => setF(prev => ({ ...prev, [key]: value }))
  const spocs = configOptions.filter(o => o.config_key === 'sales_spoc')
  const moduleLabels = [...new Set([...configOptions.filter(o => o.config_key === 'module').map(o => o.label), ...modules])]
  const periods = [...new Set([...ONBOARDING_PERIOD_OPTIONS, Number(f.period)])].sort((a, b) => a - b)
  const mrrSize = ticketForMrr(f.mrr === '' ? null : Number(f.mrr))
  const canReassign = isAdmin || !client.owner_id || client.owner_id === currentUserId
  // Dates that already had a value need a reason when they change.
  const needsReason = (initial.actualStart && f.actualStart !== initial.actualStart) || (initial.tentativeStart && f.tentativeStart !== initial.tentativeStart) || f.period !== initial.period

  function save() {
    if (pending || !f.name.trim()) return
    setError(null)
    start(async () => {
      try {
        const result = await updateAccountAction(client.id, {
          name: f.name, ...(f.businessName !== initial.businessName ? { businessName: f.businessName } : {}), industry: f.industry, country: f.country, salesSpoc: f.salesSpoc,
          ...(f.ownerId !== initial.ownerId ? { ownerId: f.ownerId || null } : {}),
          storesSubscribed: f.stores, mrrUsd: f.mrr, ticketSize: mrrSize ?? (f.ticketSize || null), onboardingPeriodDays: f.period,
          tentativeStart: f.tentativeStart || null, actualStart: f.actualStart || null, rollout: f.rollout as 'single' | 'phased',
          cofNumber: f.cofNumber, paymentReference: f.paymentReference, accountUrl: f.accountUrl || null, csmName: f.csmName, modules,
        }, needsReason ? reason : null)
        if (result.error) throw new Error(result.error)
        onDone()
        router.refresh()
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not save the account.')) }
    })
  }

  return (
    <fieldset disabled={pending} className="border-t border-gray-100 bg-gray-50/60 px-5 py-3 min-w-0">
      <Section title="Account">
        <label className="tracker-field sm:col-span-2"><span>Account name</span><input value={f.name} onChange={e => set('name')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field sm:col-span-2"><span>Business name (as on the COF)</span><input value={f.businessName} onChange={e => set('businessName')(e.target.value)} placeholder="Registered company name" title="What finance knows the client by" className={inputCls} /></label>
        <label className="tracker-field"><span>Sector</span><Select value={f.industry} onChange={e => set('industry')(e.target.value)} className={inputCls}><option value="">Select…</option>{f.industry && !INDUSTRIES.includes(f.industry) && <option value={f.industry}>{f.industry}</option>}{INDUSTRIES.map(i => <option key={i} value={i}>{i}</option>)}</Select></label>
        <div className="tracker-field"><span id="account-countries">Country</span><CountryMultiSelect value={f.country} onChange={set('country')} aria-labelledby="account-countries" className={inputCls} /></div>
      </Section>
      <Section title="People">
        <label className="tracker-field"><span>Sales SPOC</span><Select value={f.salesSpoc} onChange={e => set('salesSpoc')(e.target.value)} className={inputCls}><option value="">Select…</option>{f.salesSpoc && !spocs.some(o => o.label === f.salesSpoc) && <option value={f.salesSpoc}>{f.salesSpoc}</option>}{spocs.map(o => <option key={o.id} value={o.label}>{o.label}</option>)}</Select></label>
        <label className="tracker-field"><span>Implementation SPOC</span><Select value={f.ownerId} disabled={!canReassign} title={canReassign ? undefined : 'Only the current SPOC or an admin can hand this account over.'} onChange={e => set('ownerId')(e.target.value)} className={inputCls}><option value="">Unassigned</option>{members.map(m => <option key={m.id} value={m.id}>{m.full_name ?? m.email}</option>)}</Select></label>
        <label className="tracker-field"><span>Customer Success Manager</span><Select value={f.csmName} onChange={e => set('csmName')(e.target.value)} className={inputCls}><option value="">Not assigned</option>{[...new Set([...(f.csmName ? [f.csmName] : []), ...configOptions.filter(o => o.config_key === 'kam').map(o => o.label)])].map(n => <option key={n} value={n}>{n}</option>)}</Select></label>
      </Section>
      <Section title="Scope & commercials">
        <label className="tracker-field"><span>Roll-out</span><Select value={f.rollout} onChange={e => set('rollout')(e.target.value)} className={inputCls}>{ROLLOUTS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></label>
        <label className="tracker-field"><span>{phased ? 'Total stores (all phases)' : 'Stores subscribed'}</span><input type="number" min={0} value={f.stores} onChange={e => set('stores')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>{phased ? 'Total MRR (USD / month, all phases)' : 'MRR (USD / month)'}</span><input type="number" min={0} value={f.mrr} onChange={e => set('mrr')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>Ticket size</span>
          {mrrSize ? <span className="block text-sm px-2.5 py-1.5 rounded-lg border border-gray-100 bg-white text-gray-700" title="Worked out from the MRR">{mrrSize} · {TRIAL_TICKET_BANDS[mrrSize]}</span>
            : <Select value={f.ticketSize} onChange={e => set('ticketSize')(e.target.value)} className={inputCls}><option value="">From the MRR, or pick…</option>{f.ticketSize && !TICKET_SIZES.includes(f.ticketSize) && <option value={f.ticketSize}>{f.ticketSize}</option>}{TICKET_SIZES.map(s => <option key={s} value={s}>{s}</option>)}</Select>}
        </label>
      </Section>
      {moduleLabels.length > 0 && (
        <div className="mt-2.5">
          <p className="text-xs text-gray-500 mb-1">{phased ? 'Modules (all phases): each phase takes some of these' : 'Modules'}</p>
          <div className="flex flex-wrap gap-1.5">
            {moduleLabels.map(module => {
              const active = modules.includes(module)
              return <button key={module} type="button" aria-pressed={active} onClick={() => setModules(prev => active ? prev.filter(m => m !== module) : [...prev, module])} className={`text-xs font-medium px-2.5 py-0.5 lg:!min-h-[26px] rounded-full border ${active ? 'bg-blue-50 text-blue-700 border-blue-300' : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300'}`}>{active ? '✓ ' : ''}{module}</button>
            })}
          </div>
        </div>
      )}
      {phases.length > 0 && (
        <p className="mt-2 text-xs text-gray-600">
          Across {phases.length} phases: <b>{inPhases.stores}</b>{f.stores ? ` of ${f.stores}` : ''} stores · <b>USD {Math.round(inPhases.mrr).toLocaleString('en-US')}</b>{f.mrr ? ` of USD ${Number(f.mrr).toLocaleString('en-US')}` : ''} MRR
          {modules.filter(m => !phases.some(p => p.modules.includes(m))).length > 0 && <> · not yet in a phase: {modules.filter(m => !phases.some(p => p.modules.includes(m))).join(', ')}</>}
        </p>
      )}
      <Section title="Timeline">
        <label className="tracker-field"><span>Tentative start</span><DateInput value={f.tentativeStart} onChange={e => set('tentativeStart')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>Actual start (Day 1)</span><DateInput value={f.actualStart} onChange={e => set('actualStart')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>Onboarding period</span><Select value={f.period} onChange={e => set('period')(e.target.value)} className={inputCls}>{periods.map(d => <option key={d} value={d}>{d} days</option>)}</Select></label>
        {needsReason && (
          <label className="tracker-field sm:col-span-2 lg:col-span-1"><span>Why is the {[initial.actualStart && f.actualStart !== initial.actualStart && 'start date', initial.tentativeStart && f.tentativeStart !== initial.tentativeStart && 'tentative start', f.period !== initial.period && 'onboarding period'].filter(Boolean).join(' and ')} changing? *</span>
            <input value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} placeholder="Who asked for it and why; this goes in the change log" className={`${inputCls} border-amber-300`} />
          </label>
        )}
      </Section>
      <Section title="Platform & paperwork">
        <label className="tracker-field sm:col-span-2"><span>Platform URL</span><input value={f.accountUrl} onChange={e => set('accountUrl')(e.target.value)} placeholder="https://acme.taqtics.co/" className={inputCls} />{subdomainOf(f.accountUrl) && <small className="text-[11px] text-gray-500">Subdomain: {subdomainOf(f.accountUrl)}</small>}</label>
        <label className="tracker-field"><span>COF number</span><input value={f.cofNumber} onChange={e => set('cofNumber')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>Payment reference</span><input value={f.paymentReference} onChange={e => set('paymentReference')(e.target.value)} className={inputCls} /></label>
      </Section>
      {error && <p role="alert" className="text-sm text-red-600 mt-3">{error}</p>}
      <div className="flex gap-2 mt-3">
        <button type="button" onClick={save} disabled={pending || !f.name.trim() || (needsReason && !reason.trim())} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-40 lg:!min-h-[32px]"><Save aria-hidden="true" className="w-3.5 h-3.5" />{pending ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onDone} className="px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-white lg:!min-h-[32px]">Cancel</button>
      </div>
    </fieldset>
  )
}
