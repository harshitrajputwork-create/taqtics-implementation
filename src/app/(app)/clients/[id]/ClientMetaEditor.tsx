'use client'

import { COUNTRIES } from '@/lib/countries'
import { useState, useEffect, useRef, useId, isValidElement, cloneElement } from 'react'
import { useClientMutation } from './useClientMutation'
import { SquarePen, Save, X, ExternalLink, Loader2, Clock3 } from 'lucide-react'
import { updateClientMetaAction } from './actions'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { INDUSTRIES } from '@/lib/industries'
import { TICKET_SIZE_COLOR, TICKET_SIZE_RULE, locationCount, ticketSizeFor } from '@/lib/ticket-size'
import { countryClock } from '@/lib/timezones'
import { OPERATIONS_GROUPS } from '@/lib/store-counts'
import { formatDate } from '@/lib/utils'
import type { Client, Profile, ConfigOption } from '@/lib/types'

export function TicketSizeBadge({ size, className = 'px-2 py-0.5' }: { size: string | null; className?: string }) {
  if (!size) return null
  const color = TICKET_SIZE_COLOR[size]
  if (!color) return <span className="text-sm text-gray-600">{size}</span>
  return (
    <span className={`inline-flex items-center text-xs font-semibold rounded-full border ${className} ${color}`}>
      {size}
    </span>
  )
}

interface Props {
  client: Client
  members: Profile[]
  configOptions: ConfigOption[]
  canEdit: boolean
  compact?: boolean
  isAdmin?: boolean
  signedScope?: boolean
  /** Locations quantity from the signed scope. */
  scopeLocations?: number | null
}

export default function ClientMetaEditor({ client, members, configOptions, canEdit, compact, isAdmin, signedScope = false, scopeLocations = null }: Props) {
  const [open, setOpen]       = useState(false)
  const { isPending, error, setError, start } = useClientMutation()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const [name,       setName]       = useState(client.name)
  const [industry,   setIndustry]   = useState(client.industry ?? '')
  const [size,       setSize]       = useState(client.company_size ?? '')
  const [ownerId,    setOwnerId]    = useState(client.owner_id ?? '')
  const [kickoff,    setKickoff]    = useState(client.kickoff_date ?? '')
  const [notes,      setNotes]      = useState(client.notes ?? '')
  const [spoc,       setSpoc]       = useState(client.sales_spoc ?? '')
  const [country,    setCountry]    = useState(client.country ?? '')
  const [modules,    setModules]    = useState<string[]>(client.modules ?? [])
  const [accountUrl, setAccountUrl] = useState(client.account_url ?? '')
  const [billingType, setBillingType] = useState(client.billing_type ?? '')
  const [opsGroup, setOpsGroup] = useState(client.operations_group ?? '')

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => { dialog?.close(); triggerRef.current?.focus() }
  }, [open])

  function openEditor() {
    setName(client.name)
    setIndustry(client.industry ?? '')
    setSize(client.company_size ?? '')
    setOwnerId(client.owner_id ?? '')
    setKickoff(client.kickoff_date ?? '')
    setNotes(client.notes ?? '')
    setSpoc(client.sales_spoc ?? '')
    setCountry(client.country ?? '')
    setModules(client.modules ?? [])
    setAccountUrl(client.account_url ?? '')
    setBillingType(client.billing_type ?? '')
    setOpsGroup(client.operations_group ?? '')
    setError(null)
    setOpen(true)
  }

  const spocOptions    = configOptions.filter((o) => o.config_key === 'sales_spoc')
    const moduleOptions  = configOptions.filter((o) => o.config_key === 'module')
  const moduleLabels = [...new Set([...moduleOptions.map((o) => o.label), ...(client.modules ?? [])])]
  const locations = signedScope ? scopeLocations : locationCount(size)
  const ticketSize = ticketSizeFor(locations)
  const localTime = countryClock(country)

  function toggleModule(mod: string) {
    setModules((prev) =>
      prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod],
    )
  }

  function save() {
    if (!name.trim()) { setError('Enter the client name.'); return }
    if (accountUrl.trim()) {
      try {
        if (!['http:', 'https:'].includes(new URL(accountUrl).protocol)) throw new Error()
      } catch { setError('Enter a valid account URL starting with https:// or http://.'); return }
    }
    start(async () => {
      await updateClientMetaAction(client.id, {
        name: name.trim() || client.name,
        industry: industry || null,
        company_size: size || null,
        owner_id: ownerId || null,
        ...(signedScope ? {} : { kickoff_date: kickoff || null }),
        notes: notes || null,
        sales_spoc: spoc || null,
        country: country || null,
        ...(signedScope ? {} : { modules }),
        account_url: accountUrl.trim() || null,
        billing_type: billingType || null,
        operations_group: opsGroup || null,
      })
      setOpen(false)
    })
  }

  if (!canEdit) return null

  return (
    <>
      <button
        ref={triggerRef}
        onClick={openEditor}
        className={compact
          ? 'inline-grid w-7 h-7 place-items-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-md transition-colors'
          : 'flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-500 border border-gray-200 rounded-lg hover:bg-gray-50 hover:text-gray-700 transition-colors'
        }
        title="Edit details"
        aria-label="Edit client details"
      >
        <SquarePen className="w-3.5 h-3.5" />
        {!compact && 'Edit details'}
      </button>

      {open && (
        <dialog ref={dialogRef} aria-labelledby="edit-client-title" onCancel={(event) => { if (isPending) event.preventDefault(); else setOpen(false) }} style={{ width: 'calc(100% - 2rem)' }} className="bg-white rounded-2xl shadow-2xl max-w-xl max-h-[90vh] p-0 backdrop:bg-black/30 backdrop:backdrop-blur-sm">
          <div>
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <h2 id="edit-client-title" className="font-semibold text-gray-900 flex items-center gap-2"><SquarePen className="w-4 h-4 text-gray-500" />Edit client details</h2>
              <button disabled={isPending} aria-label="Close client details" onClick={() => setOpen(false)} className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100 transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            <fieldset disabled={isPending} className="px-6 py-5 space-y-4 min-w-0">
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              {/* Name */}
              <Field label="Client name">
                <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
              </Field>

              {/* Account URL */}
              <Field label={<span className="flex items-center gap-1.5">Account URL <ExternalLink className="w-3 h-3 text-gray-400" /></span>}>
                <input
                  value={accountUrl}
                  onChange={(e) => setAccountUrl(e.target.value)}
                  type="url"
                  placeholder="https://clientname.taqtics.co/"
                  className={`${inputCls} placeholder-gray-400`}
                />
              </Field>

              {/* Ticket Size (from the location count) */}
              <Field label="Ticket size">
                <div className={readOnlyCls} title={TICKET_SIZE_RULE}>
                  {ticketSize ? <TicketSizeBadge size={ticketSize} /> : <span className="text-gray-400">Not set</span>}
                  <span className="text-xs text-gray-500">{locations ? `${locations.toLocaleString('en-IN')} ${locations === 1 ? 'location' : 'locations'}${signedScope ? ' in the signed scope' : ' from Company size'}` : signedScope ? 'The signed scope has no Locations quantity.' : 'Enter the number of locations in Company size.'}</span>
                </div>
              </Field>

              {/* Sales SPOC + Country row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Sales SPOC">
                  <Select value={spoc} onChange={(e) => setSpoc(e.target.value)} className={inputCls}>
                    <option value="">None</option>
                    {spoc && !spocOptions.some((o) => o.label === spoc) && <option value={spoc}>{spoc}</option>}
                    {spocOptions.map((o) => <option key={o.id} value={o.label}>{o.label}</option>)}
                  </Select>
                </Field>
                <Field label="Country">
                  <Select value={country} onChange={(e) => setCountry(e.target.value)} className={inputCls}>
                    <option value="">None</option>
                    {country && !COUNTRIES.includes(country) && <option value={country}>{country}</option>}
                    {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </Select>
                  {localTime && <p className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-500"><Clock3 aria-hidden="true" className="w-3.5 h-3.5" />{localTime}</p>}
                </Field>
              </div>

              {/* Billing type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Billing type">
                  <Select value={billingType} onChange={(e) => setBillingType(e.target.value)} className={inputCls}>
                    <option value="">None</option>
                    {billingType && !['User-wise', 'Store-wise'].includes(billingType) && <option value={billingType}>{billingType}</option>}
                    <option value="User-wise">User-wise</option>
                    <option value="Store-wise">Store-wise</option>
                  </Select>
                </Field>
                <Field label="Operations group">
                  <Select value={opsGroup} onChange={(e) => setOpsGroup(e.target.value)} className={inputCls}>
                    <option value="">Not set</option>
                    {OPERATIONS_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                  </Select>
                  <p className="mt-1.5 text-xs text-gray-500">Used to read the account&apos;s store count on the 1st and 15th.</p>
                </Field>
              </div>

              {/* Modules */}
              <Field label="Modules">
                {signedScope && <p className="text-xs text-gray-500 mb-2">Set by the signed COF. Log additions as an extra scope request.</p>}
                <div className="flex gap-1.5 flex-wrap">
                  {moduleLabels.map((module) => (
                    <button
                      key={module}
                      type="button"
                      disabled={signedScope}
                      onClick={() => toggleModule(module)}
                      aria-pressed={modules.includes(module)}
                      className={`text-xs px-2.5 py-1 rounded-full border font-medium transition-all ${
                        modules.includes(module)
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-gray-50 text-gray-600 border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      {module}
                    </button>
                  ))}
                </div>
              </Field>

              <hr className="border-gray-100" />

              {/* Industry + Size */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Industry">
                  <Select value={industry} onChange={(e) => setIndustry(e.target.value)} className={inputCls}>
                    <option value="">Select…</option>
                    {industry && !INDUSTRIES.includes(industry) && <option value={industry}>{industry}</option>}
                    {INDUSTRIES.map((ind) => <option key={ind} value={ind}>{ind}</option>)}
                  </Select>
                </Field>
                <Field label="Company size">
                  <input value={size} onChange={(e) => setSize(e.target.value)} className={inputCls} placeholder="e.g. 12 stores" />
                </Field>
              </div>

              {/* Owner + Kickoff */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Implementation owner">
                  <Select disabled={!isAdmin} value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className={inputCls}>
                    <option value="">Unassigned</option>
                    {ownerId && !members.some((m) => m.id === ownerId) && <option value={ownerId}>{client.owner?.full_name ?? client.owner?.email ?? 'Current owner'}</option>}
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>{m.full_name ?? m.email}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Kickoff date">
                  {signedScope ? <p className="text-sm text-gray-600 py-2">{kickoff ? formatDate(kickoff) : 'Awaiting fee receipt'} · set from the recorded fee receipt.</p> : <DateInput value={kickoff} onChange={(e) => setKickoff(e.target.value)} className={inputCls} />}
                </Field>
              </div>

              {/* Notes */}
              <Field label="Notes">
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={`${inputCls} resize-none`} />
              </Field>

            </fieldset>

            <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-end gap-3">
              <button disabled={isPending} onClick={() => setOpen(false)} className="px-4 py-2 text-sm text-gray-500 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors">
                Cancel
              </button>
              <button
                onClick={save}
                disabled={isPending || !name.trim()}
                className="flex items-center gap-1.5 px-5 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {isPending ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  )
}

const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'
const readOnlyCls = 'flex items-center gap-2 min-h-[38px] px-3 py-2 rounded-lg border border-dashed border-gray-200 bg-gray-50 text-sm'

function Field({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  const labelId = useId()
  const isControl = isValidElement<{ 'aria-labelledby'?: string }>(children) && (children.type === Select || children.type === DateInput || (typeof children.type === 'string' && ['input', 'textarea'].includes(children.type)))
  return (
    <fieldset className="min-w-0">
      <legend id={labelId} className="block text-xs font-medium text-gray-500 mb-1">{label}</legend>
      {isControl ? cloneElement(children, { 'aria-labelledby': labelId }) : children}
    </fieldset>
  )
}
