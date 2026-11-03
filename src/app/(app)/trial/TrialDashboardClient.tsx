'use client'

import { countryList } from '@/lib/countries'
import Select from '@/components/ui/Select'
import CountryMultiSelect from '@/components/ui/CountryMultiSelect'
import { INDUSTRIES } from '@/lib/industries'
import { TRIAL_STATUSES, trialDays } from '@/lib/trials'
import { actionErrorMessage } from '@/lib/action-error'

import { useState, useTransition, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Plus, ExternalLink, X, Search, CirclePause, CircleX, Layers, Flag } from 'lucide-react'
import { TrialIcon, CompleteIcon } from '@/components/icons'
import { addTrialAccountAction } from './actions'
import { subdomainOf } from '@/lib/utils'
import { TICKET_SIZES, TICKET_SIZE_COLOR, TRIAL_TICKET_BANDS } from '@/lib/ticket-size'
import MultiFilter, { unique } from '@/components/MultiFilter'
import type { TrialAccount, TrialStatus, ConfigOption, Profile } from '@/lib/types'

const STATUSES = TRIAL_STATUSES
const STATUS_ICON = { Active: TrialIcon, Completed: Flag, Stalled: CirclePause, Converted: CompleteIcon, Lost: CircleX }
const STATUS_COLOR: Record<TrialStatus, string> = {
  Active:    'bg-purple-100 text-purple-700 border-purple-200',
  Completed: 'bg-blue-100 text-blue-700 border-blue-200',
  Stalled:   'bg-amber-100 text-amber-700 border-amber-200',
  Converted: 'bg-green-100 text-green-700 border-green-200',
  Lost:      'bg-gray-100 text-gray-500 border-gray-200',
}

const inputCls = 'text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 bg-white'

interface Props {
  initialTrials: TrialAccount[]
  configOptions: ConfigOption[]
  members: Profile[]
  isVisitor: boolean
}

export default function TrialDashboardClient({ initialTrials, configOptions, isVisitor }: Props) {
  const router = useRouter()
  const trials = initialTrials
  const [statusFilter, setStatusFilter] = useState<TrialStatus | 'All'>('Active')
  const [search, setSearch] = useState('')
  const [isPending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [trialUrl, setTrialUrl] = useState('')
  const [salesSpoc, setSalesSpoc] = useState('')
  const [country, setCountry] = useState('')
  const [companySize, setCompanySize] = useState('')
  const [industry, setIndustry] = useState('')

  const [countryF, setCountryF] = useState<string[]>([])
  const [spocF, setSpocF]       = useState<string[]>([])
  const [sizeF, setSizeF]       = useState<string[]>([])

  const spocOptions    = configOptions.filter((o) => o.config_key === 'sales_spoc')
  
  const countryOpts = unique(trials.flatMap((t) => countryList(t.country)))
  const spocOpts     = unique(trials.map((t) => t.sales_spoc))
  const sizeOpts      = unique(trials.map((t) => t.company_size))
  const anyFilter = countryF.length || spocF.length || sizeF.length

  const filtered = useMemo(
    () => trials.filter((t) => {
      if (![t.name, t.country, t.industry, t.sales_spoc, t.owner?.full_name, ...(t.modules ?? [])].join(' ').toLowerCase().includes(search.trim().toLowerCase())) return false
      if (statusFilter !== 'All' && t.status !== statusFilter) return false
      if (countryF.length && !countryList(t.country).some(c => countryF.includes(c))) return false
      if (spocF.length && !spocF.includes(t.sales_spoc ?? '')) return false
      if (sizeF.length && !sizeF.includes(t.company_size ?? '')) return false
      return true
    }),
    [trials, statusFilter, countryF, spocF, sizeF, search],
  )

  const counts = STATUSES.reduce<Record<string, number>>((acc, s) => {
    acc[s] = trials.filter((t) => t.status === s).length
    return acc
  }, {})

  function addTrial() {
    if (!name.trim() || isPending) return
    setError(null)
    start(async () => {
      try {
        const result = await addTrialAccountAction({ name, trialUrl, salesSpoc, country, companySize, industry })
        if (result.error) { setError(result.error); return }
        if (result.id) router.push(`/trial/${result.id}`)
      } catch (error) { setError(actionErrorMessage(error, 'Could not add the trial. Try again.')) }
    })
  }

  return (
    <div className="w-full" data-tour="trial-dashboard">
      <div className="flex items-center gap-3 mb-8">
        <div className="w-10 h-10 bg-purple-50 rounded-xl flex items-center justify-center">
          <TrialIcon aria-hidden="true" className="w-5 h-5 text-purple-500" />
        </div>
        <div>
          <p className="page-eyebrow">Account pipeline</p><h1 className="text-2xl font-semibold text-gray-900">Free trials</h1>
          <p className="text-gray-500 text-sm">Track accounts before implementation</p>
        </div>
      </div>

      {/* Quick add */}
      {!isVisitor && (
        <fieldset disabled={isPending} className="bg-white border border-gray-200 rounded-xl p-4 mb-6 min-w-0">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3 flex items-center gap-2"><TrialIcon aria-hidden="true" className="w-4 h-4" />Add a trial</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3 mb-3 items-start">
            <label className="tracker-field"><span>Account name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Retail" className={inputCls} /></label>
            <label className="tracker-field"><span>Trial URL</span><input value={trialUrl} onChange={(e) => setTrialUrl(e.target.value)} placeholder="https://acme.taqtics.co/" className={inputCls} /></label>
            <label className="tracker-field"><span>Sales SPOC</span><Select value={salesSpoc} onChange={(e) => setSalesSpoc(e.target.value)} className={inputCls}>
              <option value="">Select…</option>
              {spocOptions.map((o) => <option key={o.id} value={o.label}>{o.label}</option>)}
            </Select></label>
            <div className="tracker-field"><span id="new-trial-countries">Countries</span><CountryMultiSelect value={country} onChange={setCountry} aria-labelledby="new-trial-countries" className={inputCls} /></div>
            <label className="tracker-field"><span>Sector</span><Select value={industry} onChange={(e) => setIndustry(e.target.value)} className={inputCls}>
              <option value="">Select…</option>
              {INDUSTRIES.map((i) => <option key={i} value={i}>{i}</option>)}
            </Select></label>
            <label className="tracker-field"><span>Ticket size (monthly value)</span><Select value={companySize} onChange={(e) => setCompanySize(e.target.value)} className={inputCls}>
              <option value="">Select…</option>
              {TICKET_SIZES.map((s) => <option key={s} value={s}>{s} · {TRIAL_TICKET_BANDS[s]}</option>)}
            </Select></label>
          </div>
          <p className="text-[11px] text-gray-400 mb-2">Set the start date on the account page when the trial begins.</p>
          <div className="flex justify-end">
            <button
              onClick={addTrial}
              disabled={isPending || !name.trim()}
              className="flex items-center gap-1.5 px-4 py-2 bg-purple-600 text-white text-sm font-semibold rounded-lg hover:bg-purple-700 disabled:opacity-40 transition-colors"
            >
              <Plus className="w-4 h-4" /> {isPending ? 'Saving…' : 'Add trial account'}
            </button>
          </div>
          {error && <p role="alert" className="text-xs text-red-600 mt-2">{error}</p>}
        </fieldset>
      )}

      {/* Status filter */}
      <label className="tracker-field mb-4"><span className="flex items-center gap-1.5"><Search aria-hidden="true" className="w-3.5 h-3.5" />Find a trial</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search accounts, owners or modules" className="px-3 py-2 border border-gray-200 bg-white rounded-lg w-full" /></label>
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <button
          onClick={() => setStatusFilter('All')}
          aria-pressed={statusFilter === 'All'}
          className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${statusFilter === 'All' ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}
        >
          <Layers aria-hidden="true" className="w-3.5 h-3.5" />All ({trials.length})
        </button>
        {STATUSES.map((s) => { const StatusIcon = STATUS_ICON[s]; return (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            aria-pressed={statusFilter === s}
            className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${statusFilter === s ? STATUS_COLOR[s] + ' ring-1 ring-offset-1 ring-purple-400' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}
          >
            <StatusIcon aria-hidden="true" className="w-3.5 h-3.5" />{s} ({counts[s] ?? 0})
          </button>
        )})}
        <span className="w-px h-5 bg-gray-200 mx-1" />
        {countryOpts.length > 0 && <MultiFilter label="Country" options={countryOpts} selected={countryF} onChange={setCountryF} accentColor="purple" />}
        {spocOpts.length > 0 && <MultiFilter label="Sales SPOC" options={spocOpts} selected={spocF} onChange={setSpocF} accentColor="purple" />}
        {sizeOpts.length > 0 && <MultiFilter label="Ticket size" options={sizeOpts} selected={sizeF} onChange={setSizeF} accentColor="purple" />}
        {!!anyFilter && (
          <button
            onClick={() => { setCountryF([]); setSpocF([]); setSizeF([]) }}
            className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600 px-2 py-1.5"
          >
            <X className="w-3 h-3" /> Clear filters
          </button>
        )}
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-gray-400 text-sm"><TrialIcon aria-hidden="true" className="w-8 h-8 mx-auto mb-3 text-purple-400" />{search || anyFilter ? 'No trial accounts match these filters.' : trials.length ? 'No accounts in this status.' : 'No trial accounts yet. Add an account to start tracking a trial.'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-3">Account</th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-3">Country</th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-3">Sales SPOC</th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-3">Ticket size</th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-3">In trial</th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-3">Status</th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-3">Subdomain</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((t) => {
                  const days = trialDays(t)
                  // Trials usually run a week; an active one past that is due to be marked Completed.
                  const overdue = t.status === 'Active' && days != null && days > 7
                  const owner = t.owner as Profile | null
                  const sub = subdomainOf(t.trial_url)
                  const StatusIcon = STATUS_ICON[t.status]
                  return (
                    <tr
                      key={t.id}
                      onClick={() => router.push(`/trial/${t.id}`)}
                      className="hover:bg-purple-50/40 transition-colors cursor-pointer group"
                    >
                      <td className="px-6 py-4">
                        <Link href={`/trial/${t.id}`} className="font-semibold text-gray-900 group-hover:text-purple-700 transition-colors">{t.name}</Link>
                        <p className="text-xs text-gray-400">{[t.industry, owner?.full_name ?? owner?.email].filter(Boolean).join(' · ')}</p>
                      </td>
                      <td className="px-4 py-4 text-sm text-gray-600">{t.country ?? '—'}</td>
                      <td className="px-4 py-4 text-sm text-gray-600">{t.sales_spoc ?? '—'}</td>
                      <td className="px-4 py-4">
                        {t.company_size ? (
                          <>
                            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${TICKET_SIZE_COLOR[t.company_size] ?? ''}`}>
                              {t.company_size}
                            </span>
                            {TRIAL_TICKET_BANDS[t.company_size] && <span className="block mt-1 text-[11px] text-gray-500 whitespace-nowrap">{TRIAL_TICKET_BANDS[t.company_size]}</span>}
                          </>
                        ) : <span className="text-sm text-gray-400">—</span>}
                      </td>
                      <td className="px-4 py-4 text-sm text-gray-600"><span className={overdue ? 'font-semibold text-amber-700' : undefined} title={overdue ? 'Past the usual 7 days: mark it Completed once the trial is over.' : undefined}>{days != null ? `${days}d` : '—'}</span></td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full border ${STATUS_COLOR[t.status]}`}><StatusIcon aria-hidden="true" className="w-3.5 h-3.5" />{t.status}</span>
                      </td>
                      <td className="px-4 py-4">
                        {t.trial_url && sub ? (
                          <a
                            href={t.trial_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 text-xs font-medium text-purple-600 hover:text-purple-700 transition-colors"
                            title={t.trial_url}
                          >
                            {sub} <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : <span className="text-sm text-gray-400">—</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
