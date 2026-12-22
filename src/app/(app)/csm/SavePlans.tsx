'use client'

import { useState } from 'react'
import DateInput from '@/components/ui/DateInput'
import Select from '@/components/ui/Select'
import type { CsmAccount, CsmSavePlan, SavePlanForm } from '@/lib/csm'
import type { CsmActions } from './types'
import { Field, SaveRow, day, input, useSave } from './ui'

export const OUTCOME_LABEL = { open: 'In progress', saved: 'Saved', lost: 'Lost' } as const
const OUTCOME_STYLE = { open: 'border-amber-200 bg-amber-50 text-amber-800', saved: 'border-emerald-200 bg-emerald-50 text-emerald-800', lost: 'border-red-200 bg-red-50 text-red-800' } as const

export function OutcomeBadge({ outcome }: { outcome: CsmSavePlan['outcome'] }) {
  return <span className={`inline-flex rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${OUTCOME_STYLE[outcome]}`}>{OUTCOME_LABEL[outcome]}</span>
}

const formOf = (p: CsmSavePlan): SavePlanForm => ({ id: p.id, accountId: p.account_id, risk: p.risk ?? '', plan: p.plan, dueOn: p.due_on ?? '', outcome: p.outcome, outcomeNote: p.outcome_note ?? '' })

function SavePlanFormPanel({ initial, risks, saveSavePlan, disabled, onDone }: { initial: SavePlanForm; risks: string[]; saveSavePlan: CsmActions['saveSavePlan']; disabled: boolean; onDone: () => void }) {
  const [f, setF] = useState(initial)
  const s = useSave()
  const set = (key: keyof SavePlanForm) => (e: { target: { value: string } }) => { setF(prev => ({ ...prev, [key]: e.target.value })); s.setError('') }
  const riskOptions = [...new Set([...risks, ...(f.risk ? [f.risk] : [])])]
  return (
    <form className="space-y-2 rounded-lg border border-gray-200 bg-white p-3" onSubmit={e => { e.preventDefault(); s.run(() => saveSavePlan(f), onDone) }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Field text="Why it is at risk"><Select aria-label="Why it is at risk" value={f.risk} disabled={disabled} onChange={set('risk')} className={input}>
          <option value="">Not set</option>{riskOptions.map(r => <option key={r} value={r}>{r}</option>)}
        </Select></Field>
        <Field text="Due by"><DateInput value={f.dueOn} disabled={disabled} onChange={set('dueOn')} className={input} /></Field>
        <Field text="What you will do" wide><textarea value={f.plan} disabled={disabled} maxLength={2000} rows={2} placeholder="e.g. QBR with the ops head, fix the 3 stores not syncing, offer training" onChange={set('plan')} className={input} /></Field>
        {initial.id && <>
          <Field text="Outcome"><Select aria-label="Outcome" value={f.outcome} disabled={disabled} onChange={set('outcome')} className={input}>
            <option value="open">In progress</option><option value="saved">Saved</option><option value="lost">Lost</option>
          </Select></Field>
          {f.outcome !== 'open' && <Field text="What happened"><input value={f.outcomeNote} disabled={disabled} maxLength={1000} onChange={set('outcomeNote')} className={input} /></Field>}
        </>}
      </div>
      <SaveRow s={s} disabled={disabled} text={initial.id ? 'Save plan' : 'Start save plan'} onCancel={onDone} />
    </form>
  )
}

/** An account's save plans inside its details: the open one first, then what happened before. */
export function AccountSavePlans({ a, actions, disabled }: { a: CsmAccount; actions: CsmActions; disabled: boolean }) {
  const [editing, setEditing] = useState<string | null>(null)
  const risks = a.risks.map(r => r.label)
  const open = a.savePlans.find(p => p.outcome === 'open')
  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-baseline gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Save plan</p>
        {!open && a.status !== 'churned' && <button type="button" disabled={disabled} onClick={() => setEditing('new')} className="ml-auto text-[11px] font-medium text-blue-700 hover:underline disabled:text-gray-400">Start a save plan</button>}
      </div>
      {editing === 'new' && <SavePlanFormPanel initial={{ accountId: a.id, risk: risks[0] ?? '', plan: '', dueOn: '', outcome: 'open', outcomeNote: '' }} risks={risks} saveSavePlan={actions.saveSavePlan} disabled={disabled} onDone={() => setEditing(null)} />}
      {!a.savePlans.length && editing !== 'new' && <p className="text-gray-400">{a.status === 'churned' ? 'No save plan was logged.' : 'None. Start one when the account is at risk.'}</p>}
      {a.savePlans.map(p => editing === p.id
        ? <SavePlanFormPanel key={p.id} initial={formOf(p)} risks={risks} saveSavePlan={actions.saveSavePlan} disabled={disabled} onDone={() => setEditing(null)} />
        : (
          <button key={p.id} type="button" onClick={() => setEditing(p.id)} className="block w-full rounded-md px-1 py-0.5 text-left hover:bg-white">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><OutcomeBadge outcome={p.outcome} /><span className="text-gray-500">Opened {day(p.opened_on)}{p.by_name ? ` by ${p.by_name}` : ''}{p.due_on && p.outcome === 'open' ? ` · due ${day(p.due_on)}` : ''}{p.closed_on ? ` · closed ${day(p.closed_on)}` : ''}</span></span>
            {p.risk && <span className="block text-[11px] text-gray-500">{p.risk}</span>}
            <span className="block text-gray-800">{p.plan}</span>
            {p.outcome_note && <span className="block text-[11px] text-gray-600">{p.outcome_note}</span>}
          </button>
        ))}
    </div>
  )
}
