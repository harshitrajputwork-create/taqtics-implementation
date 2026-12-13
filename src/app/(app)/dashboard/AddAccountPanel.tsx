'use client'

import { forwardRef, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronDown, FileText, FileUp, Loader2, Plus, X } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import CountryMultiSelect from '@/components/ui/CountryMultiSelect'
import { INDUSTRIES } from '@/lib/industries'
import { TICKET_SIZES, TRIAL_TICKET_BANDS } from '@/lib/ticket-size'
import { ticketForMrr } from '@/lib/trials'
import { ONBOARDING_PERIOD_OPTIONS, ROLLOUTS } from '@/lib/implementations'
import { actionErrorMessage } from '@/lib/action-error'
import { addDocumentAction, createAccountAction, documentUploadUrlAction } from '../clients/account-actions'
import { createClient } from '@/lib/supabase/client'
import { DOCUMENT_BUCKET, DOCUMENT_MAX_BYTES, DOCUMENT_TOO_BIG } from '@/lib/client-documents'
import { MAX_COF_UPLOAD_BYTES } from '@/lib/cof-upload'
import { accountNameFor, type CofDetails } from '@/lib/cof-details'
import type { ConfigOption, Profile } from '@/lib/types'

const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'

function urlForSubdomain(value: string): string {
  const sub = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.taqtics\.co.*$/, '').replace(/\/.*$/, '')
  return sub ? `https://${sub}.taqtics.co/` : ''
}

export type AccountPrefill = Partial<Record<'name' | 'industry' | 'country' | 'salesSpoc' | 'ownerId' | 'mrr' | 'ticketSize', string>>

/** The COF chosen in the form: read to prefill it, then saved under Signed documents once the account exists. */
type AttachedCof = { file: File; reading: boolean; details: CofDetails | null; note: string | null }

/** The Sales SPOC option for the COF's sales executive: the same name, or the same first name. */
function matchSpoc(name: string, labels: string[]): string {
  const want = name.trim().toLowerCase()
  if (!want) return ''
  return labels.find(l => l.toLowerCase() === want) ?? labels.find(l => l.toLowerCase().split(/\s+/)[0] === want.split(/\s+/)[0]) ?? ''
}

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
  const blank = { name: '', businessName: '', contactName: '', contactRole: '', contactEmail: '', contactPhone: '', cofSignedOn: '', industry: '', country: '', salesSpoc: '', ownerId: currentUserId ?? '', stores: '', mrr: '', ticketSize: '', period: '30', tentativeStart: '', paidOn: '', rollout: 'single', cofNumber: '', paymentReference: '', subdomain: '', accountUrl: '', csmName: '', firstNote: '' }
  const [f, setF] = useState(() => ({ ...blank, ...Object.fromEntries(Object.entries(prefill ?? {}).filter(([, v]) => v)) }))
  const [urlEdited, setUrlEdited] = useState(false)
  const [cof, setCof] = useState<AttachedCof | null>(null)
  const [modules, setModules] = useState<string[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const set = (key: keyof typeof blank) => (value: string) => setF(prev => ({ ...prev, [key]: value }))
  const spocs = configOptions.filter(o => o.config_key === 'sales_spoc')
  const mrrSize = ticketForMrr(f.mrr === '' ? null : Number(f.mrr))
  const periods = [...new Set([...ONBOARDING_PERIOD_OPTIONS, Number(f.period)])].sort((a, b) => a - b)

  function clearCof() {
    setCof(null); setModules([])
    if (picker.current) picker.current.value = ''
  }

  /** Reads the COF and fills in what it says; whatever it does not say stays as typed. */
  async function chooseCof(file: File | undefined) {
    if (!file) return
    setError(null)
    if (!/\.(pdf|docx)$/i.test(file.name)) { setError('Choose the COF as a PDF or Word (.docx) file.'); return }
    if (file.size > DOCUMENT_MAX_BYTES) { setError(DOCUMENT_TOO_BIG); return }
    if (file.size > MAX_COF_UPLOAD_BYTES) { setCof({ file, reading: false, details: null, note: 'This file is too big to read here, so fill in the fields. It is still saved as the signed COF.' }); return }
    setCof({ file, reading: true, details: null, note: null })
    let details: CofDetails | null = null, note: string | null = null
    try {
      const body = new FormData()
      body.append('file', file)
      body.append('mode', 'details')
      const response = await fetch('/api/cof/parse', { method: 'POST', body })
      const result = await response.json() as { details?: CofDetails | null; unreadable?: string; error?: string }
      if (!response.ok || result.error) note = `${result.error ?? 'The COF could not be read.'} Fill in the fields; the file is still saved as the signed COF.`
      else if (!result.details) note = `${result.unreadable ?? 'The COF could not be read.'} Fill in the fields; the file is still saved as the signed COF.`
      else details = result.details
    } catch { note = 'The COF could not be read. Fill in the fields; the file is still saved as the signed COF.' }
    const spoc = matchSpoc(details?.salesExecutive ?? '', spocs.map(o => o.label))
    // A sales executive who is not in the Sales SPOC list is left for the person to pick.
    if (details?.salesExecutive && !spoc) details = { ...details, salesExecutive: '', missing: [...details.missing, `Sales SPOC (the COF says ${details.salesExecutive})`] }
    // The project manager becomes the Implementation SPOC when they are a member: by email, else by name.
    const pm = details?.projectManager
    const owner = pm ? members.find(m => pm.email && m.email.toLowerCase() === pm.email) ?? members.find(m => pm.name && (m.full_name ?? '').toLowerCase() === pm.name.toLowerCase()) : undefined
    if (pm && !owner) details = { ...details!, missing: [...details!.missing, `Implementation SPOC (the COF says ${pm.name || pm.email})`] }
    setCof(current => current?.file === file ? { file, reading: false, details, note } : current)
    if (!details) return
    const d = details
    setF(prev => ({
      ...prev,
      name: prev.name.trim() ? prev.name : accountNameFor(d),
      businessName: d.businessName || prev.businessName,
      country: d.country || prev.country,
      salesSpoc: spoc || prev.salesSpoc,
      ownerId: owner?.id ?? prev.ownerId,
      stores: d.stores !== null ? String(d.stores) : prev.stores,
      mrr: d.mrrUsd !== null ? String(d.mrrUsd) : prev.mrr,
      period: d.onboardingDays ? String(d.onboardingDays) : prev.period,
      rollout: d.phased ? 'phased' : prev.rollout,
      cofNumber: d.cofNumber || prev.cofNumber,
      subdomain: d.subdomain || prev.subdomain,
      accountUrl: d.subdomain && !urlEdited ? urlForSubdomain(d.subdomain) : prev.accountUrl,
      contactName: d.contact?.name || prev.contactName,
      contactRole: d.contact?.role || prev.contactRole,
      contactEmail: d.contact?.email || prev.contactEmail,
      contactPhone: d.contact?.phone || prev.contactPhone,
      cofSignedOn: d.signedOn || prev.cofSignedOn,
    }))
    setModules(d.modules)
  }

  /** Puts the COF under Signed documents. The account exists by now, so a failure only asks to attach it by hand. */
  async function attachCof(clientId: string, file: File): Promise<string | null> {
    try {
      const target = await documentUploadUrlAction(clientId, file.name, file.size)
      if ('error' in target) return target.error ?? 'Could not start the upload.'
      const { error: uploadError } = await createClient().storage.from(DOCUMENT_BUCKET).uploadToSignedUrl(target.path, target.token, file, { contentType: target.contentType })
      if (uploadError) return 'The file could not be uploaded.'
      const saved = await addDocumentAction(clientId, { docType: 'cof', reference: f.cofNumber.trim() || 'COF', signedOn: f.cofSignedOn, title: file.name, file: { path: target.path, name: file.name, size: file.size } })
      return saved.error ?? null
    } catch (reason) { return actionErrorMessage(reason, 'The COF could not be saved.') }
  }

  function submit() {
    if (!f.name.trim() || pending) return
    setError(null)
    if (cof && !f.cofSignedOn) { setError('Add the date the COF was signed, so it can be saved under Signed documents.'); return }
    if (cof?.reading) { setError('Wait a moment: the COF is still being read.'); return }
    start(async () => {
      try {
        const result = await createAccountAction({
          name: f.name, businessName: f.businessName, industry: f.industry, country: f.country, salesSpoc: f.salesSpoc, ownerId: f.ownerId,
          storesSubscribed: f.stores, mrrUsd: f.mrr, ticketSize: mrrSize ?? (f.ticketSize || null), onboardingPeriodDays: f.period,
          tentativeStart: f.tentativeStart || null, rollout: f.rollout as 'single' | 'phased', cofNumber: f.cofNumber, paymentReference: f.paymentReference,
          accountUrl: f.accountUrl || null, csmName: f.csmName, paidOn: f.paidOn || null, firstNote: f.firstNote, fromTrial: fromTrial || null,
          ...(modules.length ? { modules } : {}),
          contact: f.contactName.trim() ? { name: f.contactName, department: f.contactRole, email: f.contactEmail, phone: f.contactPhone } : null,
        })
        if (result.error) { setError(result.error); return }
        const attachError = cof && result.id ? await attachCof(result.id, cof.file) : null
        if (attachError) window.alert(`The account was created, but the COF was not saved: ${attachError} Add it under Signed documents on the account.`)
        setF(blank); setUrlEdited(false); clearCof(); onOpenChange(false)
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
          {!standalone && <CofStrip cof={cof} modules={modules} picker={picker} onChoose={chooseCof} onClear={clearCof} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            <label className="tracker-field sm:col-span-2"><span>Account name *</span><input value={f.name} onChange={e => set('name')(e.target.value)} placeholder="e.g. Acme Retail" className={inputCls} autoFocus /></label>
            <label className="tracker-field sm:col-span-2"><span>Business name (as on the COF)</span><input value={f.businessName} onChange={e => set('businessName')(e.target.value)} placeholder="Registered company name" title="What finance knows the client by" className={inputCls} /></label>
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
            <label className="tracker-field"><span>Onboarding period</span><Select value={f.period} onChange={e => set('period')(e.target.value)} className={inputCls}>{periods.map(d => <option key={d} value={d}>{d} days</option>)}</Select></label>
            <label className="tracker-field"><span>Tentative start</span><DateInput value={f.tentativeStart} onChange={e => set('tentativeStart')(e.target.value)} className={inputCls} /></label>
            <label className="tracker-field"><span>Paid on</span><DateInput value={f.paidOn} onChange={e => set('paidOn')(e.target.value)} className={inputCls} /></label>
            <label className="tracker-field"><span>Roll-out</span><Select value={f.rollout} onChange={e => set('rollout')(e.target.value)} className={inputCls}>{ROLLOUTS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></label>
            <label className="tracker-field"><span>COF number</span><input value={f.cofNumber} onChange={e => set('cofNumber')(e.target.value)} placeholder="TQ-COF-ACME-2026-001" className={inputCls} /></label>
            <label className="tracker-field"><span>Payment reference</span><input value={f.paymentReference} onChange={e => set('paymentReference')(e.target.value)} className={inputCls} /></label>
            <label className="tracker-field"><span>Subdomain</span><input value={f.subdomain} onChange={e => { set('subdomain')(e.target.value); if (!urlEdited) set('accountUrl')(urlForSubdomain(e.target.value)) }} placeholder="acme" className={inputCls} /></label>
            <label className="tracker-field sm:col-span-2"><span>Platform URL</span><input value={f.accountUrl} onChange={e => { setUrlEdited(true); set('accountUrl')(e.target.value) }} placeholder="https://acme.taqtics.co/" className={inputCls} /></label>
            <label className="tracker-field"><span>Customer Success Manager</span><input value={f.csmName} onChange={e => set('csmName')(e.target.value)} className={inputCls} /></label>
            {(cof || f.contactName) && <>
              <label className="tracker-field"><span>COF signed on *</span><DateInput value={f.cofSignedOn} onChange={e => set('cofSignedOn')(e.target.value)} className={inputCls} /></label>
              <label className="tracker-field"><span>Client contact</span><input value={f.contactName} onChange={e => set('contactName')(e.target.value)} placeholder="Name" className={inputCls} /></label>
              <label className="tracker-field"><span>Role</span><input value={f.contactRole} onChange={e => set('contactRole')(e.target.value)} className={inputCls} /></label>
              <label className="tracker-field sm:col-span-2"><span>Contact email</span><input type="email" value={f.contactEmail} onChange={e => set('contactEmail')(e.target.value)} className={inputCls} /></label>
              <label className="tracker-field"><span>Contact phone</span><input value={f.contactPhone} onChange={e => set('contactPhone')(e.target.value)} className={inputCls} /></label>
            </>}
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

/** Choose the COF here: it fills in the form and is saved under Signed documents with the new account. */
function CofStrip({ cof, modules, picker, onChoose, onClear }: { cof: AttachedCof | null; modules: string[]; picker: React.RefObject<HTMLInputElement | null>; onChoose: (file: File | undefined) => void; onClear: () => void }) {
  const d = cof?.details
  const filled = d ? [d.businessName && 'business name', d.country && 'country', d.salesExecutive && 'sales SPOC', d.projectManager && !d.missing.some(m => m.startsWith('Implementation SPOC')) && 'implementation SPOC', d.stores !== null && 'stores', d.mrrUsd !== null && 'MRR', d.onboardingDays && 'onboarding period', d.cofNumber && 'COF number', d.subdomain && 'subdomain and URL', d.contact && 'client contact', d.signedOn && 'signed date'].filter(Boolean) as string[] : []
  return (
    <div className="mb-3 rounded-lg border border-dashed border-blue-200 bg-blue-50/40 px-3 py-2 text-xs text-gray-600">
      <input ref={picker} type="file" accept=".pdf,.docx" className="sr-only" aria-label="Choose the signed COF" onChange={e => onChoose(e.target.files?.[0])} />
      {!cof ? (
        <div className="flex flex-wrap items-center gap-2">
          <FileUp className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
          <span>Have the signed COF?</span>
          <button type="button" onClick={() => picker.current?.click()} className="font-medium text-blue-600 hover:underline">Upload it to fill in this form</button>
          <span className="text-gray-400">· it is saved under Signed documents when you add the account.</span>
          <Link href="/clients/new" className="ml-auto text-gray-500 hover:text-blue-600 hover:underline">Import the scope sheet and plan too</Link>
        </div>
      ) : (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {cof.reading ? <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin" aria-hidden="true" /> : <FileText className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />}
            <span className="font-medium text-gray-800 truncate max-w-[24rem]" title={cof.file.name}>{cof.file.name}</span>
            <span className="text-gray-400">{cof.reading ? 'Reading the COF…' : 'Saved under Signed documents when you add the account'}</span>
            <button type="button" onClick={onClear} aria-label="Remove the COF" className="ml-auto p-0.5 text-gray-400 hover:text-red-600"><X className="w-3.5 h-3.5" /></button>
          </div>
          {cof.note && <p className="text-amber-700">{cof.note}</p>}
          {d && <p><span className="text-green-700">Filled from the COF: {filled.join(', ') || 'nothing'}.</span>{modules.length > 0 && <> Modules: {modules.join(', ')}.</>}</p>}
          {d && <p className="text-gray-500">Not in the COF, fill in: {[...d.missing, 'sector', 'tentative start', 'paid on', 'payment reference'].join(', ')}.</p>}
        </div>
      )}
    </div>
  )
}

export default AddAccountPanel
