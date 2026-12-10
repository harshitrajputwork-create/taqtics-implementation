'use client'

import { forwardRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronDown, FileUp, Plus } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import CountryMultiSelect from '@/components/ui/CountryMultiSelect'
import { INDUSTRIES } from '@/lib/industries'
import { TICKET_SIZES, TRIAL_TICKET_BANDS } from '@/lib/ticket-size'
import { ticketForMrr } from '@/lib/trials'
import { ONBOARDING_PERIOD_OPTIONS, ROLLOUTS } from '@/lib/implementations'
import { actionErrorMessage } from '@/lib/action-error'
import { createAccountAction } from '../clients/account-actions'
import type { ConfigOption, Profile } from '@/lib/types'

const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'

function urlForSubdomain(value: string): string {
  const sub = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.taqtics\.co.*$/, '').replace(/\/.*$/, '')
  return sub ? `https://${sub}.taqtics.co/` : ''
}

export type AccountPrefill = Partial<Record<'name' | 'industry' | 'country' | 'salesSpoc' | 'ownerId' | 'mrr' | 'ticketSize', string>>

/**
 * Add an implementation without a COF. Uploading a COF to prefill is still available.
 * Standalone, it is the New client page's "Create without COF" form; with fromTrial, saving converts that trial.
 */
const AddAccountPanel = forwardRef<HTMLDivElement, {
  open: boolean
  onOpenChange: (open: boolean) => void
  configOptions: ConfigOption[]
  members: Profile[]
  currentUserId: string | null
  prefill?: AccountPrefill
  fromTrial?: string
  standalone?: boolean
}>(function AddAccountPanel({ open, onOpenChange, configOptions, members, currentUserId, prefill, fromTrial, standalone = false }, ref) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const blank = { name: '', industry: '', country: '', salesSpoc: '', ownerId: currentUserId ?? '', stores: '', mrr: '', ticketSize: '', period: '30', tentativeStart: '', paidOn: '', rollout: 'single', cofNumber: '', paymentReference: '', subdomain: '', accountUrl: '', csmName: '', firstNote: '' }
  const [f, setF] = useState(() => ({ ...blank, ...Object.fromEntries(Object.entries(prefill ?? {}).filter(([, v]) => v)) }))
  const [urlEdited, setUrlEdited] = useState(false)
  const set = (key: keyof typeof blank) => (value: string) => setF(prev => ({ ...prev, [key]: value }))
  const spocs = configOptions.filter(o => o.config_key === 'sales_spoc')
  const mrrSize = ticketForMrr(f.mrr === '' ? null : Number(f.mrr))

  function submit() {
    if (!f.name.trim() || pending) return
    setError(null)
    start(async () => {
      try {
        const result = await createAccountAction({
          name: f.name, industry: f.industry, country: f.country, salesSpoc: f.salesSpoc, ownerId: f.ownerId,
          storesSubscribed: f.stores, mrrUsd: f.mrr, ticketSize: mrrSize ?? (f.ticketSize || null), onboardingPeriodDays: f.period,
          tentativeStart: f.tentativeStart || null, rollout: f.rollout as 'single' | 'phased', cofNumber: f.cofNumber, paymentReference: f.paymentReference,
          accountUrl: f.accountUrl || null, csmName: f.csmName, paidOn: f.paidOn || null, firstNote: f.firstNote, fromTrial: fromTrial || null,
        })
        if (result.error) { setError(result.error); return }
        setF(blank); setUrlEdited(false); onOpenChange(false)
        if (result.id) router.push(`/clients/${result.id}`)
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not add the account. Try again.')) }
    })
  }

  return (
    <div ref={ref} className="bg-white border border-gray-200 rounded-xl mt-4 scroll-mt-6">
      {standalone ? (
        <div className="px-4 py-3">
          <p className="text-sm font-semibold text-gray-900">Create the account without a COF</p>
          <p className="text-xs text-gray-500 mt-0.5">Add the signed COF later under Signed documents on the client page.{fromTrial ? ' The trial is marked converted.' : ''}</p>
        </div>
      ) : (
        <button type="button" onClick={() => onOpenChange(!open)} aria-expanded={open} className="w-full flex items-center gap-2 px-4 py-3 text-left">
          <Plus className="w-4 h-4 text-blue-600" aria-hidden="true" />
          <span className="text-sm font-semibold text-gray-900">Add an implementation</span>
          <ChevronDown className={`ml-auto w-4 h-4 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      )}
      {(open || standalone) && (
        <fieldset disabled={pending} className="border-t border-gray-100 p-4 min-w-0">
          {!standalone && <div className="flex flex-wrap items-center gap-2 mb-3 text-xs text-gray-600">
            <FileUp className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
            Have the signed COF with its scope sheet? <Link href="/clients/new" className="font-medium text-blue-600 hover:underline">Upload it to prefill the account and scope</Link>
          </div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            <label className="tracker-field sm:col-span-2"><span>Account name *</span><input value={f.name} onChange={e => set('name')(e.target.value)} placeholder="e.g. Acme Retail" className={inputCls} autoFocus /></label>
            <label className="tracker-field"><span>Sector</span><Select value={f.industry} onChange={e => set('industry')(e.target.value)} className={inputCls}><option value="">Select…</option>{INDUSTRIES.map(i => <option key={i} value={i}>{i}</option>)}</Select></label>
            <div className="tracker-field"><span id="add-account-countries">Country</span><CountryMultiSelect value={f.country} onChange={set('country')} aria-labelledby="add-account-countries" className={inputCls} /></div>
            <label className="tracker-field"><span>Sales SPOC</span><Select value={f.salesSpoc} onChange={e => set('salesSpoc')(e.target.value)} className={inputCls}><option value="">Select…</option>{spocs.map(o => <option key={o.id} value={o.label}>{o.label}</option>)}</Select></label>
            <label className="tracker-field"><span>Implementation SPOC</span><Select value={f.ownerId} onChange={e => set('ownerId')(e.target.value)} className={inputCls}>{members.map(m => <option key={m.id} value={m.id}>{m.full_name ?? m.email}</option>)}</Select></label>
            <label className="tracker-field"><span>Stores subscribed</span><input type="number" min={0} value={f.stores} onChange={e => set('stores')(e.target.value)} placeholder="e.g. 12" className={inputCls} /></label>
            <label className="tracker-field"><span>MRR (USD / month)</span><input type="number" min={0} value={f.mrr} onChange={e => set('mrr')(e.target.value)} placeholder="e.g. 280" className={inputCls} /></label>
            <label className="tracker-field"><span>Ticket size</span>
              {mrrSize ? <span className="block text-sm px-2.5 py-1.5 rounded-lg border border-gray-100 bg-gray-50 text-gray-700" title="Worked out from the MRR">{mrrSize} · {TRIAL_TICKET_BANDS[mrrSize]}</span>
                : <Select value={f.ticketSize} onChange={e => set('ticketSize')(e.target.value)} className={inputCls}><option value="">From the MRR, or pick…</option>{TICKET_SIZES.map(s => <option key={s} value={s}>{s}</option>)}</Select>}
            </label>
            <label className="tracker-field"><span>Onboarding period</span><Select value={f.period} onChange={e => set('period')(e.target.value)} className={inputCls}>{ONBOARDING_PERIOD_OPTIONS.map(d => <option key={d} value={d}>{d} days</option>)}</Select></label>
            <label className="tracker-field"><span>Tentative start</span><DateInput value={f.tentativeStart} onChange={e => set('tentativeStart')(e.target.value)} className={inputCls} /></label>
            <label className="tracker-field"><span>Paid on</span><DateInput value={f.paidOn} onChange={e => set('paidOn')(e.target.value)} className={inputCls} /></label>
            <label className="tracker-field"><span>Roll-out</span><Select value={f.rollout} onChange={e => set('rollout')(e.target.value)} className={inputCls}>{ROLLOUTS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></label>
            <label className="tracker-field"><span>COF number</span><input value={f.cofNumber} onChange={e => set('cofNumber')(e.target.value)} placeholder="TQ-COF-ACME-2026-001" className={inputCls} /></label>
            <label className="tracker-field"><span>Payment reference</span><input value={f.paymentReference} onChange={e => set('paymentReference')(e.target.value)} className={inputCls} /></label>
            <label className="tracker-field"><span>Subdomain</span><input value={f.subdomain} onChange={e => { set('subdomain')(e.target.value); if (!urlEdited) set('accountUrl')(urlForSubdomain(e.target.value)) }} placeholder="acme" className={inputCls} /></label>
            <label className="tracker-field sm:col-span-2"><span>Platform URL</span><input value={f.accountUrl} onChange={e => { setUrlEdited(true); set('accountUrl')(e.target.value) }} placeholder="https://acme.taqtics.co/" className={inputCls} /></label>
            <label className="tracker-field"><span>Customer Success Manager</span><input value={f.csmName} onChange={e => set('csmName')(e.target.value)} className={inputCls} /></label>
            <label className="tracker-field sm:col-span-2 lg:col-span-4 xl:col-span-6"><span>First note (optional)</span><input value={f.firstNote} onChange={e => set('firstNote')(e.target.value)} placeholder="What was sold, who is driving it on their side…" className={inputCls} /></label>
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-4">
            {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={() => onOpenChange(false)} className="px-3 py-1.5 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">{standalone ? 'Back to COF upload' : 'Cancel'}</button>
              <button type="button" onClick={submit} disabled={pending || !f.name.trim()} className="px-4 py-1.5 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-40">{pending ? 'Adding…' : standalone ? 'Create account' : 'Add account'}</button>
            </div>
          </div>
        </fieldset>
      )}
    </div>
  )
})

export default AddAccountPanel
