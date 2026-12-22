'use client'

// What the CSM team keeps in its Accounts Master sheet, per account: their health rating, the modules in use,
// client contacts by level, remarks, and the ICU log of steps taken on an account at risk. Shown as entered.
import { useState } from 'react'
import DateInput from '@/components/ui/DateInput'
import { HEALTH_LABEL, MODULES, type CsmAccount, type Health } from '@/lib/csm'
import type { CsmActions } from './types'
import { Field, SaveRow, day, input, label, useSave } from './ui'

const HEALTH_DOT: Record<Health, string> = { good: 'bg-emerald-600', fair: 'bg-amber-500', poor: 'bg-red-600' }

export function HealthBadge({ health }: { health: Health | null | undefined }) {
  if (!health) return <span className="text-[11px] text-gray-400">Not entered</span>
  return <span className="inline-flex items-center gap-1.5 text-[11px] text-gray-800 whitespace-nowrap"><span className={`w-2 h-2 rounded-full ${HEALTH_DOT[health]}`} />{HEALTH_LABEL[health]}</span>
}

export function AccountsMasterDetails({ a }: { a: CsmAccount }) {
  const r = a.row
  const modules = r.modules ?? {}
  const entered = MODULES.filter(m => modules[m.key] !== undefined)
  const fact = (name: string, value: React.ReactNode) => <p className="text-gray-700">{name} <b className="font-medium text-gray-900">{value}</b></p>
  const levels = [r.spoc_level1, r.spoc_level2, r.spoc_level3]
  return (
    <div className="space-y-2 text-xs">
      <p className={label}>From the CSM team</p>
      <div className="flex items-center gap-1.5 text-gray-700">Health <HealthBadge health={r.health} /></div>
      {fact('CSM', r.csm_name ?? 'Not entered')}
      <div className="space-y-1">
        <p className="text-gray-700">Modules in use</p>
        {entered.length ? (
          <div className="flex flex-wrap gap-1">
            {entered.map(m => modules[m.key]
              ? <span key={m.key} className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-800">✓ {m.label}</span>
              : <span key={m.key} className="rounded-md border border-dashed border-gray-300 px-1.5 py-0.5 text-[11px] text-gray-400">{m.label}</span>)}
          </div>
        ) : <p className="text-gray-400">Not entered</p>}
      </div>
      {fact('Checklists · audits', `${r.checklist_count ?? '—'} · ${r.audit_count ?? '—'}`)}
      <div className="space-y-0.5">
        <p className="text-gray-700">Client contacts</p>
        {levels.some(Boolean)
          ? levels.map((v, i) => <p key={i} className="text-gray-700"><span className="text-gray-500">Level {i + 1}: </span><span className="whitespace-pre-line">{v ?? '—'}</span></p>)
          : <p className="text-gray-400">Not entered</p>}
      </div>
      <div className="space-y-0.5">
        <p className="text-gray-700">Remarks</p>
        <p className={r.csm_remarks ? 'text-gray-900 whitespace-pre-line break-words' : 'text-gray-400'}>{r.csm_remarks ?? 'None'}</p>
      </div>
    </div>
  )
}

/** The ICU log: dated steps taken on an account at risk, newest first. Steps are kept as written. */
export function IcuLog({ a, actions, today, disabled }: { a: CsmAccount; actions: CsmActions; today: string; disabled: boolean }) {
  const [adding, setAdding] = useState(false)
  const [onDate, setOnDate] = useState(today)
  const [step, setStep] = useState('')
  const s = useSave()
  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-baseline gap-2">
        <p className={label}>ICU log</p>
        <span className="text-[11px] text-gray-500">Steps taken on an account at risk</span>
        {!adding && <button type="button" disabled={disabled} onClick={() => setAdding(true)} className="ml-auto text-[11px] font-medium text-blue-700 hover:underline disabled:text-gray-400">Add a step</button>}
      </div>
      {adding && (
        <form className="space-y-2 rounded-lg border border-gray-200 bg-white p-3" onSubmit={e => { e.preventDefault(); s.run(() => actions.saveIcuStep({ accountId: a.id, onDate, step }), () => { setAdding(false); setStep('') }) }}>
          <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-2">
            <Field text="Date"><DateInput value={onDate} max={today} disabled={disabled} onChange={e => { setOnDate(e.target.value); s.setError('') }} className={input} /></Field>
            <Field text="Step taken"><textarea aria-label="Step taken" value={step} rows={2} maxLength={2000} disabled={disabled} onChange={e => { setStep(e.target.value); s.setError('') }} className={input} /></Field>
          </div>
          <SaveRow s={s} disabled={disabled} text="Add step" onCancel={() => { setAdding(false); s.setError('') }} />
        </form>
      )}
      {a.icuSteps.length ? (
        <ul className="space-y-1.5">
          {a.icuSteps.map(p => (
            <li key={p.id}>
              <p className="text-[11px] text-gray-500">{p.on_date ? day(p.on_date) : 'No date'}{p.by_name ? ` · ${p.by_name}` : ''}</p>
              <p className="text-gray-800 whitespace-pre-line break-words">{p.step}</p>
            </li>
          ))}
        </ul>
      ) : !adding && <p className="text-gray-400">No steps logged.</p>}
    </div>
  )
}
