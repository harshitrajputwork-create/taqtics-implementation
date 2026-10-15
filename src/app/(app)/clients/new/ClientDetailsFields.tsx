'use client'

import KickoffDateInput from './KickoffDateInput'
import { ExternalLink, CalendarDays } from 'lucide-react'
import { ClientIcon } from '@/components/icons'
import { TZ_AHEAD_OPTIONS, TZ_BEHIND_OPTIONS, TZ_SAME_AS_IST, WEEKDAYS } from '@/lib/schedule-options'
import { INDUSTRIES } from '@/lib/industries'
import type { Profile, ConfigOption } from '@/lib/types'

export interface ClientDetails {
  name: string
  country: string
  accountUrl: string
  salesSpoc: string
  companySize: string
  modules: string[]
}

const TICKET_SIZES = ['Small', 'Medium', 'Large', 'XL']
const TICKET_SIZE_COLORS: Record<string, string> = {
  Small: 'bg-red-100 text-red-700 border-red-200',
  Medium: 'bg-amber-100 text-amber-700 border-amber-200',
  Large: 'bg-green-100 text-green-700 border-green-200',
  XL: 'bg-teal-600 text-white border-teal-600',
}

export default function ClientDetailsFields({ details, onDetailsChange, onModuleChange, userId, isAdmin, members, configOptions, cofBased = false }: {
  details: ClientDetails
  onDetailsChange: (patch: Partial<ClientDetails>) => void
  onModuleChange?: (label: string, selected: boolean) => void
  userId: string
  isAdmin: boolean
  members: Profile[]
  configOptions: ConfigOption[]
  cofBased?: boolean
}) {
  const prefill = details
  const spocOptions = configOptions.filter((o) => o.config_key === 'sales_spoc')
  const countryOptions = configOptions.filter((o) => o.config_key === 'country')
  const moduleOptions = configOptions.filter((o) => o.config_key === 'module')
  const moduleLabels = [...new Set([...moduleOptions.map((o) => o.label), ...details.modules])]
  const inputCls = 'w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm bg-white'
  const labelCls = 'block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5'
  return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* ── LEFT COLUMN ── */}
          <div className="form-section space-y-5">
            <div className="form-section-heading"><span className="page-eyebrow">01 / Account</span><h2 className="flex items-center gap-2"><ClientIcon className="w-4 h-4 text-gray-500" />Client details</h2><p>Identify the account and its implementation scope.</p></div>{/* Client name */}
            <div>
              <label htmlFor="client-name" className={labelCls}>Client name <span className="text-red-500">*</span></label>
              <input id="client-name" name="name" required value={details.name} onChange={(e) => onDetailsChange({ name: e.target.value })} placeholder="e.g. Lenskart, Wow Momo, PVR Inox"
                className={`${inputCls} placeholder-gray-400`} />
            </div>

            {/* Account URL */}
            <div>
              <label htmlFor="client-account_url" className={labelCls}>
                <span className="flex items-center gap-1.5">
                  Account URL
                  <ExternalLink className="w-3 h-3 text-gray-400" />
                </span>
              </label>
              <input id="client-account_url" name="account_url" type="url" value={details.accountUrl} onChange={(e) => onDetailsChange({ accountUrl: e.target.value })} placeholder="https://clientname.taqtics.co/"
                className={`${inputCls} placeholder-gray-400`} />
              <p className="text-xs text-gray-400 mt-1">Link to the client’s Taqtics account.</p>
            </div>

            {/* Industry + Company size */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="client-industry" className={labelCls}>Industry</label>
                <select id="client-industry" name="industry" className={inputCls}>
                  <option value="">Select…</option>
                  {INDUSTRIES.map((ind) => <option key={ind} value={ind}>{ind}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="client-company_size" className={labelCls}>Company size</label>
                <input id="client-company_size" name="company_size" value={details.companySize} onChange={(e) => onDetailsChange({ companySize: e.target.value })} placeholder="e.g. 12 stores"
                  className={`${inputCls} placeholder-gray-400`} />
              </div>
            </div>

            {/* Notes */}
            <div className="flex-1">
              <label htmlFor="client-notes" className={labelCls}>Notes (optional)</label>
              <textarea id="client-notes" name="notes" rows={5} placeholder="Implementation scope and notes"
                className={`${inputCls} resize-none placeholder-gray-400`} />
            </div>
          </div>

          {/* ── RIGHT COLUMN ── */}
          <div className="form-section space-y-5">
            <div className="form-section-heading"><span className="page-eyebrow">02 / Delivery</span><h2 className="flex items-center gap-2"><CalendarDays className="w-4 h-4 text-gray-500" />Ownership & schedule</h2><p>{cofBased ? 'Set the owner and working schedule. Record fee receipt on the client page to start implementation.' : 'Set the owner, kickoff date and working schedule.'}</p></div>{/* Ticket size */}
            <div>
              <label className={labelCls}>Ticket size</label>
              <div className="flex gap-2 flex-wrap">
                {TICKET_SIZES.map((s) => (
                  <label key={s} className="cursor-pointer">
                    <input type="radio" name="ticket_size" value={s} className="sr-only peer" />
                    <span className={`text-xs font-semibold px-3 py-1.5 rounded-full border transition-all peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-600 peer-checked:ring-2 peer-checked:ring-offset-1 peer-checked:ring-blue-400 ${TICKET_SIZE_COLORS[s]} cursor-pointer`}>
                      {s}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {/* Sales SPOC + Country */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="client-sales_spoc" className={labelCls}>Sales SPOC</label>
                <select id="client-sales_spoc" name="sales_spoc" value={details.salesSpoc} onChange={(e) => onDetailsChange({ salesSpoc: e.target.value })} className={inputCls}>
                  <option value="">— none —</option>
                  {prefill?.salesSpoc && !spocOptions.some((o) => o.label === prefill.salesSpoc) && <option value={prefill.salesSpoc}>{prefill.salesSpoc}</option>}
                  {spocOptions.map((o) => <option key={o.id} value={o.label}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="client-country" className={labelCls}>Country</label>
                <select id="client-country" name="country" value={details.country} onChange={(e) => onDetailsChange({ country: e.target.value })} className={inputCls}>
                  <option value="">— none —</option>
                  {prefill?.country && !countryOptions.some((o) => o.label === prefill.country) && <option value={prefill.country}>{prefill.country}</option>}
                  {countryOptions.map((o) => <option key={o.id} value={o.label}>{o.label}</option>)}
                </select>
              </div>
            </div>

            {/* Timezone + Billing type */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="client-tz_offset" className={labelCls}>Timezone vs IST</label>
                <select id="client-tz_offset" name="tz_offset" className={inputCls}>
                  <option value="">— none —</option>
                  <option value={TZ_SAME_AS_IST}>{TZ_SAME_AS_IST}</option>
                  <optgroup label="Ahead of IST">
                    {TZ_AHEAD_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </optgroup>
                  <optgroup label="Behind IST">
                    {TZ_BEHIND_OPTIONS.map((o) => <option key={o} value={o}>{o.replace('behind of IST', 'behind IST')}</option>)}
                  </optgroup>
                </select>
              </div>
              <div>
                <label htmlFor="client-billing_type" className={labelCls}>Billing type</label>
                <select id="client-billing_type" name="billing_type" className={inputCls}>
                  <option value="">— none —</option>
                  <option value="User-wise">User-wise</option>
                  <option value="Store-wise">Store-wise</option>
                </select>
              </div>
            </div>

            {/* Weekly offs */}
            <div>
              <label className={labelCls}>Weekly offs</label>
              <div className="flex gap-1.5 flex-wrap">
                {WEEKDAYS.map((day) => (
                  <label key={day} className="cursor-pointer">
                    <input type="checkbox" name="weekly_offs" value={day} className="sr-only peer" />
                    <span className="text-xs font-medium px-2.5 py-1 rounded-full border border-gray-200 bg-gray-50 text-gray-600 cursor-pointer transition-all peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-600 peer-checked:bg-gray-800 peer-checked:text-white peer-checked:border-gray-800">
                      {day}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {/* Modules */}
            {cofBased ? details.modules.length > 0 && (
              <div>
                <p className={labelCls}>Modules</p>
                <div className="flex gap-2 flex-wrap">{details.modules.map((module) => <span key={module} className="text-xs font-medium px-2.5 py-1 rounded-full bg-blue-50 text-blue-700">{module}</span>)}</div>
                <p className="mt-1.5 text-xs text-gray-500">From the Modules rows of the signed scope. Change them in the scope review.</p>
              </div>
            ) : moduleLabels.length > 0 && (
              <div>
                <label className={labelCls}>Modules</label>
                <div className="flex gap-2 flex-wrap">
                  {moduleLabels.map((module) => (
                    <label key={module} className="cursor-pointer">
                      <input type="checkbox" name="modules" value={module} checked={details.modules.includes(module)} onChange={(e) => onModuleChange?.(module, e.target.checked)} className="sr-only peer" />
                      <span className="text-xs font-medium px-2.5 py-1 rounded-full border border-gray-200 bg-gray-50 text-gray-600 cursor-pointer transition-all peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-600 peer-checked:bg-blue-600 peer-checked:text-white peer-checked:border-blue-600">
                        {module}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Owner */}
            <div>
              <label htmlFor="client-owner_id" className={labelCls}>Implementation owner</label>
              <select id="client-owner_id" name="owner_id" defaultValue={userId} className={inputCls}>
                {members?.filter((m) => isAdmin || m.id === userId).map((m) => (
                  <option key={m.id} value={m.id}>{m.full_name ?? m.email}{m.id === userId ? ' (you)' : ''}</option>
                ))}
              </select>
            </div>

            {/* Kickoff date */}
            {cofBased ? <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
              <p className="text-sm font-medium text-blue-900">Kickoff follows fee receipt</p>
              <p className="mt-1 text-sm text-blue-800">The client is created with a pending start date. Once the onboarding fee is received, record its date and payment reference. That date becomes Day 1 of the onboarding period.</p>
            </div> : <div>
              <label htmlFor="client-kickoff_date" className={labelCls}>Kickoff date (Day 1)</label>
              <KickoffDateInput className={inputCls} />
            </div>}
          </div>
        </div>
  )
}
