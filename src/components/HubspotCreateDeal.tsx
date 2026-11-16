'use client'

import { useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import Select from '@/components/ui/Select'
import HubspotProgress from './HubspotProgress'
import { companyContactsAction, createHubspotDealAction, hubspotCreateOptionsAction, type CreateProgress } from '@/app/(app)/hubspot-actions'

type Options = Exclude<Awaited<ReturnType<typeof hubspotCreateOptionsAction>>, { error: string }>
type Person = { name: string; email: string | null; phone: string | null }
type Existing = { id: string; name: string; email: string | null }
const NEW = 'new'
const NONE = ''
const input = 'w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-gray-400 bg-white'
const ghost = 'px-2.5 py-1 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-40'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-xs text-gray-600">{label}<span className="mt-1 block">{children}</span></label>
}
const progressText = (p: CreateProgress) => [p.companyId && 'company', p.contactIds?.length && `${p.contactIds.length} ${p.contactIds.length === 1 ? 'contact' : 'contacts'}`, p.dealId && 'deal'].filter(Boolean).join(', ')

export default function HubspotCreateDeal({ kind, accountId, accent, onDone, onCancel }: {
  kind: 'client' | 'trial'; accountId: string; accent: 'blue' | 'purple'; onDone: () => void | Promise<void>; onCancel: () => void
}) {
  const [opts, setOpts] = useState<Options | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [companyId, setCompanyId] = useState(NONE)
  const [companyName, setCompanyName] = useState('')
  const [country, setCountry] = useState('')
  const [existing, setExisting] = useState<Existing[]>([])
  const [existingOn, setExistingOn] = useState<Set<string>>(new Set())
  const [people, setPeople] = useState<(Person & { on: boolean })[]>([])
  const [extra, setExtra] = useState<{ name: string; email: string; phone: string }[]>([])
  const [dealName, setDealName] = useState('')
  const [pipelineId, setPipelineId] = useState('')
  const [stageId, setStageId] = useState('')
  const [amount, setAmount] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<CreateProgress>({})
  const pickSeq = useRef(0)

  useEffect(() => {
    hubspotCreateOptionsAction(kind, accountId).then(r => {
      if ('error' in r) { setLoadError(r.error); return }
      setOpts(r)
      setCompanyName(r.dealName); setCountry(r.country ?? ''); setDealName(r.dealName)
      setPeople(r.prospects.map(p => ({ ...p, on: true })))
      setPipelineId(r.pipelines[0]?.id ?? ''); setStageId(r.pipelines[0]?.stages[0]?.id ?? '')
      setAmount(r.amount === null ? '' : String(r.amount)); setOwnerId(r.ownerId ?? '')
      if (!r.companies.length) setCompanyId(NEW)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, accountId])

  async function pickCompany(id: string) {
    const mine = ++pickSeq.current
    setCompanyId(id); setExisting([]); setExistingOn(new Set())
    if (id === NEW) return
    const r = await companyContactsAction(id)
    if (mine !== pickSeq.current) return
    if ('error' in r) { setError(r.error); return }
    setExisting(r); setExistingOn(new Set(r.map(c => c.id)))
  }
  const stages = opts?.pipelines.find(p => p.id === pipelineId)?.stages ?? []
  const pickPipeline = (id: string) => { setPipelineId(id); setStageId(opts?.pipelines.find(p => p.id === id)?.stages[0]?.id ?? '') }
  const toggle = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n }
  const setExtraAt = (i: number, patch: Partial<(typeof extra)[number]>) => setExtra(extra.map((e, j) => j === i ? { ...e, ...patch } : e))

  async function submit() {
    if (!opts || busy || !companyId) return
    const n = amount.trim() === '' ? null : Number(amount)
    if (n !== null && !(Number.isFinite(n) && n >= 0)) { setError('Amount must be a number of 0 or more.'); return }
    const prospects = [
      ...people.filter(p => p.on).map(({ name, email, phone }) => ({ name, email, phone })),
      ...extra.filter(e => e.name.trim()).map(e => ({ name: e.name.trim(), email: e.email.trim() || null, phone: e.phone.trim() || null })),
    ]
    setBusy(true); setError(null)
    const r = await createHubspotDealAction(kind, accountId, {
      companyId: companyId === NEW ? null : companyId, companyName, country: country.trim() || null, prospects,
      existingContactIds: [...existingOn], dealName, pipelineId, stageId, amount: n, ownerId: ownerId || null,
    }, progress)
    if ('error' in r) { setBusy(false); setError(r.error); setProgress(r.progress); return }
    await onDone() // stays disabled: the form is replaced once the tab reloads, so a second press cannot create twice
  }

  if (loadError) return <div role="alert" className="py-4 text-center space-y-2"><p className="text-sm text-gray-700">{loadError}</p><button type="button" onClick={onCancel} className={ghost}>Back</button></div>
  if (!opts) return <HubspotProgress accent={accent} steps={['Finding the company…', 'Reading pipelines and owners…']} />
  const created = progressText(progress)
  const hasRadio = opts.companies.length > 0
  const locked = Boolean(progress.companyId || progress.contactIds?.length)

  return (
    <form onSubmit={e => { e.preventDefault(); submit() }} className="space-y-4">
      <fieldset disabled={busy} className="space-y-4 min-w-0">
        {locked && <p className="text-xs text-gray-600">Company and prospects are locked because they were already created in HubSpot.</p>}
        <fieldset disabled={locked} className="space-y-4 min-w-0">
        <section className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Company</h4>
          {hasRadio && (
            <div role="radiogroup" aria-label="Company" className="space-y-1">
              {opts.companies.map(c => (
                <label key={c.id} className="flex items-center gap-2 text-sm text-gray-800"><input type="radio" name="company" checked={companyId === c.id} onChange={() => pickCompany(c.id)} />{c.name}{c.country && <span className="text-xs text-gray-500">{c.country}</span>}</label>
              ))}
              <label className="flex items-center gap-2 text-sm text-gray-800"><input type="radio" name="company" checked={companyId === NEW} onChange={() => pickCompany(NEW)} />Create new company</label>
            </div>
          )}
          {companyId === NEW && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Field label="Company name"><input value={companyName} onChange={e => setCompanyName(e.target.value)} className={input} required /></Field>
              <Field label="Country"><input value={country} onChange={e => setCountry(e.target.value)} className={input} /></Field>
            </div>
          )}
          {existing.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs text-gray-500">Contacts already at this company</p>
              {existing.map(c => <label key={c.id} className="flex items-center gap-2 text-sm text-gray-800"><input type="checkbox" checked={existingOn.has(c.id)} onChange={() => setExistingOn(toggle(existingOn, c.id))} />{c.name}{c.email && <span className="text-xs text-gray-500">{c.email}</span>}</label>)}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Prospects</h4>
          {people.map((p, i) => <label key={i} className="flex items-center gap-2 text-sm text-gray-800"><input type="checkbox" checked={p.on} onChange={() => setPeople(people.map((q, j) => j === i ? { ...q, on: !q.on } : q))} />{p.name}{p.email && <span className="text-xs text-gray-500">{p.email}</span>}</label>)}
          {extra.map((e, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
                <Field label="Prospect name"><input value={e.name} onChange={ev => setExtraAt(i, { name: ev.target.value })} className={input} /></Field>
                <Field label="Prospect email"><input type="email" value={e.email} onChange={ev => setExtraAt(i, { email: ev.target.value })} className={input} /></Field>
                <Field label="Prospect phone"><input value={e.phone} onChange={ev => setExtraAt(i, { phone: ev.target.value })} className={input} /></Field>
              </div>
              <button type="button" aria-label="Remove prospect" onClick={() => setExtra(extra.filter((_, j) => j !== i))} className="p-2 text-gray-400 hover:text-red-600"><X className="w-4 h-4" aria-hidden="true" /></button>
            </div>
          ))}
          <button type="button" onClick={() => setExtra([...extra, { name: '', email: '', phone: '' }])} className={`${ghost} inline-flex items-center gap-1`}><Plus className="w-3 h-3" aria-hidden="true" />Add a prospect</button>
        </section>
        </fieldset>

        <section className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Deal</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="Deal name"><input value={dealName} onChange={e => setDealName(e.target.value)} className={input} required /></Field>
            <Field label="Amount"><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className={input} /></Field>
            <Field label="Pipeline"><Select aria-label="Pipeline" value={pipelineId} onChange={e => pickPipeline(e.target.value)} className={input}>{opts.pipelines.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></Field>
            <Field label="Stage"><Select aria-label="Stage" value={stageId} onChange={e => setStageId(e.target.value)} className={input}>{stages.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
            <Field label="Owner"><Select aria-label="Owner" value={ownerId} onChange={e => setOwnerId(e.target.value)} className={input}><option value="">No owner</option>{opts.owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
          </div>
        </section>
      </fieldset>

      {created && <p className="text-xs text-gray-600">Created so far: {created}. Fix the problem and press Create in HubSpot again to finish.</p>}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy || !companyId} className={`px-3 py-1.5 text-xs font-semibold text-white rounded-lg disabled:opacity-40 ${accent === 'blue' ? 'bg-blue-600 hover:bg-blue-700' : 'bg-purple-600 hover:bg-purple-700'}`}>{busy ? 'Creating…' : 'Create in HubSpot'}</button>
        <button type="button" onClick={onCancel} disabled={busy} className={ghost}>Cancel</button>
      </div>
    </form>
  )
}
