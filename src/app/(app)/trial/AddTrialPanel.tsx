'use client'

import { forwardRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Plus } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import CountryMultiSelect from '@/components/ui/CountryMultiSelect'
import { INDUSTRIES } from '@/lib/industries'
import { TICKET_SIZES, TRIAL_TICKET_BANDS } from '@/lib/ticket-size'
import { DEFAULT_TRIAL_DAYS, TRIAL_PERIOD_OPTIONS, ticketForMrr } from '@/lib/trials'
import { actionErrorMessage } from '@/lib/action-error'
import { addTrialAccountAction } from './actions'
import type { ConfigOption, Profile } from '@/lib/types'

const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 bg-white'

/** "acme" or "acme.taqtics.co" becomes https://acme.taqtics.co/ */
function urlForSubdomain(value: string): string {
  const sub = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.taqtics\.co.*$/, '').replace(/\/.*$/, '')
  return sub ? `https://${sub}.taqtics.co/` : ''
}

/** The Add a trial form at the bottom of the list. Sales request the trial; implementation fills in the rest later. */
const AddTrialPanel = forwardRef<HTMLDivElement, {
  open: boolean
  onOpenChange: (open: boolean) => void
  configOptions: ConfigOption[]
  members: Profile[]
  currentUserId: string | null
}>(function AddTrialPanel({ open, onOpenChange, configOptions, members, currentUserId }, ref) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const blank = { name: '', industry: '', country: '', salesSpoc: '', implSpocId: currentUserId ?? '', mrr: '', companySize: '', totalStores: '', storesInTrial: '', period: String(DEFAULT_TRIAL_DAYS), startDate: '', subdomain: '', trialUrl: '', firstNote: '' }
  const [f, setF] = useState(blank)
  const [urlEdited, setUrlEdited] = useState(false)
  const set = (key: keyof typeof blank) => (value: string) => setF(prev => ({ ...prev, [key]: value }))
  const spocOptions = configOptions.filter(o => o.config_key === 'sales_spoc')
  const mrrSize = ticketForMrr(f.mrr === '' ? null : Number(f.mrr))

  function submit() {
    if (!f.name.trim() || pending) return
    setError(null)
    start(async () => {
      try {
        const result = await addTrialAccountAction({
          name: f.name, industry: f.industry, country: f.country, salesSpoc: f.salesSpoc, implSpocId: f.implSpocId,
          mrrUsd: f.mrr, companySize: mrrSize ?? f.companySize, totalStores: f.totalStores, storesInTrial: f.storesInTrial,
          trialPeriodDays: f.period, trialStartDate: f.startDate, trialUrl: f.trialUrl, firstNote: f.firstNote,
        })
        if (result.error) { setError(result.error); return }
        setF(blank); setUrlEdited(false); onOpenChange(false)
        if (result.id) router.push(`/trial/${result.id}`)
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not add the trial. Try again.')) }
    })
  }

  return (
    <div ref={ref} className="bg-white border border-gray-200 rounded-xl mt-4 scroll-mt-6">
      <button type="button" onClick={() => onOpenChange(!open)} aria-expanded={open} className="w-full flex items-center gap-2 px-4 py-3 text-left">
        <Plus className="w-4 h-4 text-purple-600" aria-hidden="true" />
        <span className="text-sm font-semibold text-gray-900">Add a trial</span>
        <span className="text-xs text-gray-500">Requested by sales; the implementation team fills in the rest</span>
        <ChevronDown className={`ml-auto w-4 h-4 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <fieldset disabled={pending} className="border-t border-gray-100 p-4 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            <label className="tracker-field sm:col-span-2"><span>Account name *</span><input value={f.name} onChange={e => set('name')(e.target.value)} placeholder="e.g. Acme Retail" className={inputCls} autoFocus /></label>
            <label className="tracker-field"><span>Sector</span><Select value={f.industry} onChange={e => set('industry')(e.target.value)} className={inputCls}><option value="">Select…</option>{INDUSTRIES.map(i => <option key={i} value={i}>{i}</option>)}</Select></label>
            <div className="tracker-field"><span id="add-trial-countries">Country</span><CountryMultiSelect value={f.country} onChange={set('country')} aria-labelledby="add-trial-countries" className={inputCls} /></div>
            <label className="tracker-field"><span>Sales SPOC</span><Select value={f.salesSpoc} onChange={e => set('salesSpoc')(e.target.value)} className={inputCls}><option value="">Select…</option>{spocOptions.map(o => <option key={o.id} value={o.label}>{o.label}</option>)}</Select></label>
            <label className="tracker-field"><span>Implementation SPOC</span><Select value={f.implSpocId} onChange={e => set('implSpocId')(e.target.value)} className={inputCls}>{members.map(m => <option key={m.id} value={m.id}>{m.full_name ?? m.email}</option>)}</Select></label>
            <label className="tracker-field"><span>Monthly billing value (MRR, USD)</span><input type="number" min={0} inputMode="decimal" value={f.mrr} onChange={e => set('mrr')(e.target.value)} placeholder="e.g. 650" className={inputCls} /></label>
            <label className="tracker-field"><span>Ticket size</span>
              {mrrSize
                ? <span className="block text-sm px-2.5 py-1.5 rounded-lg border border-gray-100 bg-gray-50 text-gray-700" title="Worked out from the monthly value">{mrrSize} · {TRIAL_TICKET_BANDS[mrrSize]}</span>
                : <Select value={f.companySize} onChange={e => set('companySize')(e.target.value)} className={inputCls}><option value="">From the MRR, or pick…</option>{TICKET_SIZES.map(s => <option key={s} value={s}>{s} · {TRIAL_TICKET_BANDS[s]}</option>)}</Select>}
            </label>
            <label className="tracker-field"><span>Total stores (prospect)</span><input type="number" min={0} value={f.totalStores} onChange={e => set('totalStores')(e.target.value)} placeholder="e.g. 140" className={inputCls} /></label>
            <label className="tracker-field"><span>Stores in trial</span><input type="number" min={0} value={f.storesInTrial} onChange={e => set('storesInTrial')(e.target.value)} placeholder="e.g. 5" className={inputCls} /></label>
            <label className="tracker-field"><span>Trial period *</span><Select value={f.period} onChange={e => set('period')(e.target.value)} className={inputCls}>{TRIAL_PERIOD_OPTIONS.map(d => <option key={d} value={d}>{d} days</option>)}</Select></label>
            <label className="tracker-field"><span>Start date (planned)</span><DateInput value={f.startDate} onChange={e => set('startDate')(e.target.value)} className={inputCls} /></label>
            <label className="tracker-field"><span>Subdomain</span><input value={f.subdomain} onChange={e => { set('subdomain')(e.target.value); if (!urlEdited) set('trialUrl')(urlForSubdomain(e.target.value)) }} placeholder="impl3" className={inputCls} /></label>
            <label className="tracker-field sm:col-span-2"><span>Trial URL</span><input value={f.trialUrl} onChange={e => { setUrlEdited(true); set('trialUrl')(e.target.value) }} placeholder="https://acme.taqtics.co/" className={inputCls} /></label>
            <label className="tracker-field sm:col-span-2 lg:col-span-4 xl:col-span-3"><span>First note (optional)</span><input value={f.firstNote} onChange={e => set('firstNote')(e.target.value)} placeholder="Scope agreed with sales, modules, who on their side is driving it…" className={inputCls} /></label>
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-4">
            <p className="text-[11px] text-gray-500">Status is worked out from the start date, trial period and milestones. You set Completed, Stalled and Lost on the trial page.</p>
            {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={() => onOpenChange(false)} className="px-3 py-1.5 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
              <button type="button" onClick={submit} disabled={pending || !f.name.trim()} className="px-4 py-1.5 bg-purple-600 text-white text-sm font-semibold rounded-lg hover:bg-purple-700 disabled:opacity-40">{pending ? 'Adding…' : 'Add trial'}</button>
            </div>
          </div>
        </fieldset>
      )}
    </div>
  )
})

export default AddTrialPanel
