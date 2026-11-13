'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Save, Trash2 } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import CountryMultiSelect from '@/components/ui/CountryMultiSelect'
import { INDUSTRIES } from '@/lib/industries'
import { TICKET_SIZES, TRIAL_TICKET_BANDS } from '@/lib/ticket-size'
import { TRIAL_PERIOD_OPTIONS, ticketForMrr, trialLength } from '@/lib/trials'
import { actionErrorMessage } from '@/lib/action-error'
import { subdomainOf } from '@/lib/utils'
import { updateTrialAccountAction, deleteTrialAccountAction } from '../actions'
import type { ConfigOption, Profile, TrialAccount } from '@/lib/types'

const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 bg-white'
const numberOrEmpty = (value: number | null | undefined) => (value === null || value === undefined ? '' : String(value))

/** Trial details: every field here feeds the list row. */
export default function TrialDetailsForm({ trial, configOptions, members, isAdmin, currentUserId, onDone }: {
  trial: TrialAccount
  configOptions: ConfigOption[]
  members: Profile[]
  isAdmin: boolean
  currentUserId: string
  onDone: () => void
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [f, setF] = useState({
    name: trial.name, industry: trial.industry ?? '', country: trial.country ?? '', salesSpoc: trial.sales_spoc ?? '', ownerId: trial.owner_id ?? '',
    storesInTrial: numberOrEmpty(trial.stores_in_trial), totalStores: numberOrEmpty(trial.total_stores), mrr: numberOrEmpty(trial.mrr_usd),
    companySize: trial.company_size ?? '', period: String(trialLength(trial)), startDate: trial.trial_start_date ?? '', endDate: trial.trial_end_date ?? '',
    trialUrl: trial.trial_url ?? '',
  })
  const [modules, setModules] = useState<string[]>(trial.modules ?? [])
  const [showDelete, setShowDelete] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const set = (key: keyof typeof f) => (value: string) => setF(prev => ({ ...prev, [key]: value }))

  const spocOptions = configOptions.filter(o => o.config_key === 'sales_spoc')
  const moduleLabels = [...new Set([...configOptions.filter(o => o.config_key === 'module').map(o => o.label), ...modules])]
  const periods = [...new Set([...TRIAL_PERIOD_OPTIONS, Number(f.period)])].sort((a, b) => a - b)
  const mrrSize = ticketForMrr(f.mrr === '' ? null : Number(f.mrr))
  // Only the current implementation SPOC or an admin can hand a trial to someone else.
  const canReassign = isAdmin || !trial.owner_id || trial.owner_id === currentUserId
  const ended = ['Completed', 'Converted', 'Lost'].includes(trial.status)

  function save() {
    if (pending || !f.name.trim()) return
    setError(null)
    start(async () => {
      try {
        const result = await updateTrialAccountAction(trial.id, {
          name: f.name, industry: f.industry, country: f.country, salesSpoc: f.salesSpoc, modules, trialUrl: f.trialUrl,
          storesInTrial: f.storesInTrial, totalStores: f.totalStores, mrrUsd: f.mrr, companySize: mrrSize ?? f.companySize,
          trialPeriodDays: f.period, trialStartDate: f.startDate || null,
          ...(ended ? { trialEndDate: f.endDate || null } : {}),
          ...(f.ownerId !== (trial.owner_id ?? '') ? { ownerId: f.ownerId || null } : {}),
        })
        if (result.error) throw new Error(result.error)
        onDone()
        router.refresh()
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not save the trial details.')) }
    })
  }

  function remove() {
    if (confirmText !== trial.name) return
    setError(null)
    start(async () => {
      try { const result = await deleteTrialAccountAction(trial.id); if (result?.error) setError(result.error) }
      catch (reason) { setError(actionErrorMessage(reason, 'Could not delete the trial account.')) }
    })
  }

  return (
    <fieldset disabled={pending} className="border-t border-gray-100 bg-gray-50/60 px-5 py-4 min-w-0">
      <div className="flex items-center gap-2 mb-3">
        <p className="text-sm font-semibold text-gray-900">Trial details</p>
        <p className="text-xs text-gray-500">Every field here feeds the list row</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <label className="tracker-field sm:col-span-2"><span>Account name</span><input value={f.name} onChange={e => set('name')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>Sector</span><Select value={f.industry} onChange={e => set('industry')(e.target.value)} className={inputCls}><option value="">Select…</option>{f.industry && !INDUSTRIES.includes(f.industry) && <option value={f.industry}>{f.industry}</option>}{INDUSTRIES.map(i => <option key={i} value={i}>{i}</option>)}</Select></label>
        <div className="tracker-field"><span id="trial-countries">Country</span><CountryMultiSelect value={f.country} onChange={set('country')} aria-labelledby="trial-countries" className={inputCls} /></div>
        <label className="tracker-field"><span>Sales SPOC</span><Select value={f.salesSpoc} onChange={e => set('salesSpoc')(e.target.value)} className={inputCls}><option value="">Select…</option>{f.salesSpoc && !spocOptions.some(o => o.label === f.salesSpoc) && <option value={f.salesSpoc}>{f.salesSpoc}</option>}{spocOptions.map(o => <option key={o.id} value={o.label}>{o.label}</option>)}</Select></label>
        <label className="tracker-field"><span>Implementation SPOC</span><Select value={f.ownerId} onChange={e => set('ownerId')(e.target.value)} disabled={!canReassign} title={canReassign ? undefined : 'Only the current implementation SPOC or an admin can hand this trial over.'} className={inputCls}><option value="">Unassigned</option>{f.ownerId && !members.some(m => m.id === f.ownerId) && <option value={f.ownerId}>{trial.owner?.full_name ?? trial.owner?.email ?? 'Current SPOC'}</option>}{members.map(m => <option key={m.id} value={m.id}>{m.full_name ?? m.email}</option>)}</Select></label>
        <label className="tracker-field"><span>Stores in trial</span><input type="number" min={0} value={f.storesInTrial} onChange={e => set('storesInTrial')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>Total stores</span><input type="number" min={0} value={f.totalStores} onChange={e => set('totalStores')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>MRR (USD / month)</span><input type="number" min={0} value={f.mrr} onChange={e => set('mrr')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>Ticket size</span>
          {mrrSize
            ? <span className="block text-sm px-2.5 py-1.5 rounded-lg border border-gray-100 bg-white text-gray-700" title="Worked out from the monthly value">{mrrSize} · {TRIAL_TICKET_BANDS[mrrSize]}</span>
            : <Select value={f.companySize} onChange={e => set('companySize')(e.target.value)} className={inputCls}><option value="">From the MRR, or pick…</option>{f.companySize && !TICKET_SIZES.includes(f.companySize) && <option value={f.companySize}>{f.companySize}</option>}{TICKET_SIZES.map(s => <option key={s} value={s}>{s} · {TRIAL_TICKET_BANDS[s]}</option>)}</Select>}
        </label>
        <label className="tracker-field"><span>Trial period</span><Select value={f.period} onChange={e => set('period')(e.target.value)} className={inputCls}>{periods.map(d => <option key={d} value={d}>{d} days</option>)}</Select></label>
        <label className="tracker-field"><span>Start date</span><DateInput value={f.startDate} onChange={e => set('startDate')(e.target.value)} className={inputCls} /></label>
        {ended && <label className="tracker-field"><span>{trial.status === 'Lost' ? 'Ended on' : 'Completed on'}</span><DateInput value={f.endDate} onChange={e => set('endDate')(e.target.value)} className={inputCls} /></label>}
        <label className="tracker-field"><span>Subdomain</span><input value={subdomainOf(f.trialUrl) ?? ''} readOnly tabIndex={-1} title="Taken from the trial URL" className={`${inputCls} bg-gray-50 text-gray-500`} /></label>
        <label className="tracker-field sm:col-span-2"><span>Trial URL</span><input value={f.trialUrl} onChange={e => set('trialUrl')(e.target.value)} placeholder="https://account.taqtics.co/" className={inputCls} /></label>
      </div>
      {moduleLabels.length > 0 && (
        <div className="mt-3">
          <p className="text-xs text-gray-500 mb-1.5">Modules being shown</p>
          <div className="flex flex-wrap gap-1.5">
            {moduleLabels.map(module => {
              const active = modules.includes(module)
              return <button key={module} type="button" aria-pressed={active} onClick={() => setModules(prev => active ? prev.filter(m => m !== module) : [...prev, module])} className={`text-xs font-medium px-2.5 py-1 rounded-full border transition-colors ${active ? 'bg-purple-100 text-purple-700 border-purple-300' : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300'}`}>{module}</button>
            })}
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600 mt-3">{error}</p>}
      <div className="flex flex-wrap items-center gap-2 mt-4">
        <button type="button" onClick={save} disabled={pending || !f.name.trim()} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 text-white text-xs font-semibold rounded-lg hover:bg-purple-700 disabled:opacity-40"><Save aria-hidden="true" className="w-3.5 h-3.5" />{pending ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onDone} className="px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-white">Cancel</button>
        {isAdmin && (showDelete ? (
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <span className="text-xs text-red-700">Deletes <strong>{trial.name}</strong> and its notes. Type its name to confirm.</span>
            <input value={confirmText} onChange={e => setConfirmText(e.target.value)} placeholder={trial.name} aria-label="Type the trial name to confirm" className={`${inputCls} w-48 border-red-200 focus:ring-red-400`} />
            <button type="button" onClick={remove} disabled={confirmText !== trial.name || pending} className="px-3 py-1.5 bg-red-600 text-white text-xs font-semibold rounded-lg hover:bg-red-700 disabled:opacity-40">Permanently delete</button>
            <button type="button" onClick={() => { setShowDelete(false); setConfirmText('') }} className="text-xs text-gray-500 px-1">Cancel</button>
          </span>
        ) : <button type="button" onClick={() => setShowDelete(true)} className="ml-auto inline-flex items-center gap-1.5 text-xs text-red-600 hover:text-red-700 font-medium"><Trash2 className="w-3.5 h-3.5" aria-hidden="true" />Delete trial</button>)}
      </div>
    </fieldset>
  )
}
