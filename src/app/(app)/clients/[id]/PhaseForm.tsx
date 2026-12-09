'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, Save } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { ONBOARDING_PERIOD_OPTIONS, PHASE_ADDS, formatShort } from '@/lib/implementations'
import { actionErrorMessage } from '@/lib/action-error'
import { removePhaseAction, setPhaseGoLiveAction, updatePhaseAction } from '../account-actions'
import { Section, inputCls } from './AccountDetailsForm'
import type { ClientDocument, ClientPhase, Profile } from '@/lib/types'
import { documentHref } from '@/lib/client-documents'

const usd = (n: number) => `USD ${Math.round(n).toLocaleString('en-US')}`
const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v))

/** One phase: what it adds, its MRR, SPOC, dates and go-live, and its signed Phase Activation Order. */
export default function PhaseForm({ phase, clientId, account, otherPhases, members, pao, onDone, onAddPao }: {
  phase: ClientPhase
  clientId: string
  /** The account's totals across all phases; each phase takes a share. */
  account: { stores_subscribed?: number | null; mrr_usd?: number | null; modules: string[] | null }
  otherPhases: ClientPhase[]
  members: Profile[]
  pao?: ClientDocument
  onDone: () => void
  onAddPao: () => void
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const initial = {
    name: phase.name, adds: phase.adds, scopeLabel: phase.scope_label ?? '', stores: str(phase.additional_stores), mrr: str(phase.mrr_usd),
    ownerId: phase.owner_id ?? '', tentativeStart: phase.tentative_start ?? '', actualStart: phase.actual_start ?? '', period: String(phase.onboarding_period_days),
    goLive: phase.go_live_date ?? '',
  }
  const [f, setF] = useState(initial)
  const [modules, setModules] = useState<string[]>(phase.modules)
  const [reason, setReason] = useState('')
  const set = (key: keyof typeof initial) => (value: string) => setF(prev => ({ ...prev, [key]: value }))
  // A phase takes its modules from the account's full set.
  const accountModules = account.modules ?? []
  const moduleLabels = [...new Set([...accountModules, ...modules])]
  const usedElsewhere = (m: string) => otherPhases.filter(p => p.modules.includes(m)).map(p => p.name)
  const totalStores = account.stores_subscribed ?? null
  const totalMrr = account.mrr_usd != null ? Number(account.mrr_usd) : null
  const otherStores = otherPhases.reduce((s, p) => s + (p.additional_stores ?? 0), 0)
  const otherMrr = otherPhases.reduce((s, p) => s + Number(p.mrr_usd ?? 0), 0)
  const storesLeft = totalStores === null ? null : totalStores - otherStores - (Number(f.stores) || 0)
  const mrrLeft = totalMrr === null ? null : totalMrr - otherMrr - (Number(f.mrr) || 0)
  const periods = [...new Set([...ONBOARDING_PERIOD_OPTIONS, Number(f.period)])].sort((a, b) => a - b)
  const changed = [
    initial.actualStart && f.actualStart !== initial.actualStart && 'actual start',
    initial.tentativeStart && f.tentativeStart !== initial.tentativeStart && 'tentative start',
    f.period !== initial.period && 'onboarding period',
    initial.goLive && f.goLive !== initial.goLive && 'go-live date',
  ].filter(Boolean) as string[]

  function save() {
    setError(null)
    start(async () => {
      try {
        const result = await updatePhaseAction(phase.id, clientId, {
          name: f.name, adds: f.adds, scopeLabel: f.scopeLabel, additionalStores: f.stores, modules, mrrUsd: f.mrr, ownerId: f.ownerId || null,
          tentativeStart: f.tentativeStart || null, actualStart: f.actualStart || null, onboardingPeriodDays: f.period,
        }, reason)
        if (result.error) throw new Error(result.error)
        if (f.goLive !== initial.goLive) {
          const goLive = await setPhaseGoLiveAction(phase.id, clientId, f.goLive || null, reason)
          if (goLive.error) throw new Error(goLive.error)
        }
        onDone()
        router.refresh()
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not save the phase.')) }
    })
  }
  function remove() {
    if (!window.confirm(`Remove ${phase.name}? Its markers go with it; its documents stay on the account.`)) return
    start(async () => {
      const result = await removePhaseAction(phase.id, clientId)
      if (result.error) setError(result.error)
      else { onDone(); router.refresh() }
    })
  }

  return (
    <fieldset disabled={pending} className="min-w-0">
      <Section title="Phase">
        <label className="tracker-field"><span>Phase name</span><input value={f.name} onChange={e => set('name')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>This phase adds</span><Select value={f.adds} onChange={e => set('adds')(e.target.value)} className={inputCls}>{PHASE_ADDS.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}</Select></label>
        <label className="tracker-field"><span>Scope (region / store group)</span><input value={f.scopeLabel} onChange={e => set('scopeLabel')(e.target.value)} placeholder="e.g. Dubai flagships" className={inputCls} /></label>
        <label className="tracker-field"><span>Implementation SPOC</span><Select value={f.ownerId} onChange={e => set('ownerId')(e.target.value)} className={inputCls}><option value="">Account SPOC</option>{members.map(m => <option key={m.id} value={m.id}>{m.full_name ?? m.email}</option>)}</Select></label>
      </Section>
      <Section title="Stores, MRR & modules">
        <label className="tracker-field"><span>Stores in this phase</span><input type="number" min={0} value={f.stores} onChange={e => set('stores')(e.target.value)} className={inputCls} />
          {totalStores !== null && <small className={`text-[11px] ${storesLeft !== null && storesLeft < 0 ? 'text-red-600' : 'text-gray-500'}`}>of {totalStores} on the account · {storesLeft !== null && storesLeft < 0 ? `${-storesLeft} more than the total` : `${storesLeft} not yet in a phase`}</small>}</label>
        <label className="tracker-field"><span>MRR in this phase (USD / month)</span><input type="number" min={0} value={f.mrr} onChange={e => set('mrr')(e.target.value)} className={inputCls} />
          {totalMrr !== null && <small className={`text-[11px] ${mrrLeft !== null && mrrLeft < 0 ? 'text-red-600' : 'text-gray-500'}`}>of {usd(totalMrr)} · {mrrLeft !== null && mrrLeft < 0 ? `${usd(-mrrLeft)} over` : `${usd(mrrLeft ?? 0)} left`}</small>}</label>
      </Section>
      {moduleLabels.length === 0 && <p className="mt-2 text-xs text-amber-700">Pick the account's modules on the Account tab first; each phase then takes some of them.</p>}
      {moduleLabels.length > 0 && (
        <div className="mt-2.5">
          <p className="text-xs text-gray-500 mb-1">Modules going live in this phase <span className="text-gray-400">(from the account's {accountModules.length})</span></p>
          <div className="flex flex-wrap gap-1.5">
            {moduleLabels.map(m => { const on = modules.includes(m); const elsewhere = usedElsewhere(m); const offAccount = !accountModules.includes(m); return <button key={m} type="button" aria-pressed={on} title={offAccount ? 'Not in the account\'s modules' : elsewhere.length ? `Also in ${elsewhere.join(', ')}` : undefined} onClick={() => setModules(prev => on ? prev.filter(x => x !== m) : [...prev, m])} className={`text-xs font-medium px-2.5 py-0.5 lg:!min-h-[26px] rounded-full border ${on ? 'bg-blue-50 text-blue-700 border-blue-300' : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300'} ${offAccount ? 'border-dashed' : ''}`}>{on ? '✓ ' : ''}{m}{elsewhere.length > 0 && <span className="ml-1 text-[10px] text-gray-400">· {elsewhere.join(', ')}</span>}</button> })}
          </div>
        </div>
      )}
      <Section title="Timeline">
        <label className="tracker-field"><span>Tentative start</span><DateInput value={f.tentativeStart} onChange={e => set('tentativeStart')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>Actual start (Day 1)</span><DateInput value={f.actualStart} onChange={e => set('actualStart')(e.target.value)} className={inputCls} /></label>
        <label className="tracker-field"><span>Onboarding period</span><Select value={f.period} onChange={e => set('period')(e.target.value)} className={inputCls}>{periods.map(d => <option key={d} value={d}>{d} days</option>)}</Select></label>
        <label className="tracker-field"><span>Go-live confirmed</span><DateInput value={f.goLive} onChange={e => set('goLive')(e.target.value)} className={inputCls} /></label>
        {changed.length > 0 && (
          <label className="tracker-field sm:col-span-2"><span>Why is the {changed.join(' and ')} changing? *</span>
            <input value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} placeholder="Who asked for it and why; this goes in the change log" className={`${inputCls} border-amber-300`} />
          </label>
        )}
      </Section>
      <section className="mt-3 pt-2.5 border-t border-gray-200/70">
        <h4 className="text-[13px] font-semibold text-gray-900 mb-1.5">Paperwork</h4>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-gray-500">Phase Activation Order (signed)</span>
          {pao
            ? <><span className="px-1.5 py-0.5 rounded bg-green-50 text-green-700 font-medium">Signed {formatShort(pao.signed_on)}</span><a href={documentHref(pao)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">{pao.reference}<ExternalLink className="w-3 h-3" aria-hidden="true" /></a></>
            : <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-medium">Not uploaded</span>}
          <button type="button" onClick={onAddPao} className="px-2 py-0.5 lg:!min-h-[26px] rounded-md border border-gray-200 hover:bg-white">{pao ? 'Replace' : 'Add PAO'}</button>
        </div>
      </section>
      {error && <p role="alert" className="text-sm text-red-600 mt-3">{error}</p>}
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <button type="button" onClick={save} disabled={pending || !f.name.trim() || (changed.length > 0 && !reason.trim())} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-40 lg:!min-h-[32px]"><Save aria-hidden="true" className="w-3.5 h-3.5" />{pending ? 'Saving…' : 'Save phase'}</button>
        <button type="button" onClick={onDone} className="px-3 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-lg hover:bg-white lg:!min-h-[32px]">Cancel</button>
        <button type="button" onClick={remove} className="ml-auto text-xs font-medium text-red-600 hover:text-red-700">Remove phase</button>
      </div>
    </fieldset>
  )
}
