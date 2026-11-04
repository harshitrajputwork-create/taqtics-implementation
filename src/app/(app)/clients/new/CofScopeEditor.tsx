'use client'

import Select from '@/components/ui/Select'
import type { CofScope, ScopeItem } from '@/lib/cof-types'
import { SCOPE_GROUPS } from '@/lib/cof-plan'
import { AlertTriangle, CheckCircle2, FileText, ShieldCheck } from 'lucide-react'

const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm bg-white'
const labelCls = 'block text-xs font-medium text-gray-600 mb-1.5'

export default function CofScopeEditor({ scope, onChange, warnings, importWarnings, excerpt }: {
  scope: CofScope
  onChange: (scope: CofScope) => void
  warnings: string[]
  importWarnings: string[]
  excerpt: string
}) {
  const updateItem = (id: string, patch: Partial<ScopeItem>) => onChange({ ...scope, items: scope.items.map(item => item.id === id ? { ...item, ...patch } : item) })
  const conditions = scope.conditions
  return (
    <div className="space-y-5">
      <section className="form-section space-y-4" aria-labelledby="cof-scope-title">
        <div className="form-section-heading"><h2 id="cof-scope-title">Review the agreed scope</h2><p>Correct any row that was read wrongly.</p></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block"><span className={labelCls}>COF reference</span><input value={scope.reference} onChange={(e) => onChange({ ...scope, reference: e.target.value })} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Onboarding period (days)</span><input type="number" min={1} max={366} step={1} value={scope.implementationDays ?? ''} placeholder="Not specified" onChange={(e) => onChange({ ...scope, implementationDays: e.target.value === '' ? null : Number(e.target.value) })} className={inputCls} /></label>
        </div>
        {warnings.length > 0 ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="flex items-center gap-2 font-medium text-sm text-amber-800"><AlertTriangle className="w-4 h-4 shrink-0" />Items to confirm</p><ul className="mt-2 pl-5 list-disc space-y-1 text-sm text-amber-800">{warnings.map((warning, i) => <li key={`${i}-${warning}`}>{warning}</li>)}</ul></div> : <p className="flex items-center gap-2 text-sm text-green-700"><CheckCircle2 className="w-4 h-4" />Nothing flagged.</p>}
      </section>

      <section className="form-section" aria-labelledby="cof-items-title">
        <h3 id="cof-items-title" className="text-sm font-semibold text-gray-900">Modules, features & add-ons in scope</h3>
        <div className="mt-4 space-y-6">
          {SCOPE_GROUPS.map(group => {
            const rows = scope.items.filter(item => item.group === group.id)
            if (!rows.length) return null
            return <div key={group.id}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{group.label}</h4>
              <ul className="mt-2 divide-y divide-gray-100">
                {rows.map(item => <li key={item.id} className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_140px_160px] sm:items-center">
                  <span className="text-sm font-medium text-gray-800 break-words">{item.label}</span>
                  <label className="block"><span className="sr-only">{item.label}: in scope</span><Select value={item.included ? 'yes' : 'no'} onChange={(e) => updateItem(item.id, { included: e.target.value === 'yes' })} className={inputCls}><option value="yes">In scope</option><option value="no">Not in scope</option></Select></label>
                  <label className="block"><span className="sr-only">{item.label}: quantity</span><input value={item.quantity} onChange={(e) => updateItem(item.id, { quantity: e.target.value })} placeholder="—" maxLength={100} className={inputCls} /></label>
                </li>)}
              </ul>
            </div>
          })}
        </div>
      </section>

      <section className="form-section" aria-labelledby="cof-contacts-title">
        <h3 id="cof-contacts-title" className="text-sm font-semibold text-gray-900 mb-4">Contacts</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block"><span className={labelCls}>Client SPOC</span><input value={scope.contacts.clientSpoc} onChange={(e) => onChange({ ...scope, contacts: { ...scope.contacts, clientSpoc: e.target.value } })} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Taqtics project manager</span><input value={scope.contacts.projectManager} onChange={(e) => onChange({ ...scope, contacts: { ...scope.contacts, projectManager: e.target.value } })} className={inputCls} /></label>
        </div>
      </section>

      <section className="form-section space-y-4" aria-labelledby="cof-conditions-title">
        <div className="form-section-heading"><h3 id="cof-conditions-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><ShieldCheck className="w-4 h-4 text-gray-500" />COF terms</h3><p>Read-only.</p></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            ['Starts on fee receipt', conditions.feeBeforeKickoff && conditions.startOnFeeReceipt, conditions.clauses.fee],
            ['Client inputs', conditions.dependencies.length > 0, conditions.clauses.dependencies],
            ['Late inputs', conditions.lateSubmissionPolicy !== 'review_required', conditions.lateSubmissionPolicy === 'not_in_cof' ? 'Not in this COF. Missing inputs are followed up during onboarding; nothing moves to Professional Support.' : conditions.clauses.lateSubmissions],
            ['Not included', conditions.exclusions.length > 0, conditions.clauses.exclusions],
            [conditions.lateSubmissionPolicy === 'not_in_cof' ? 'Configuration validation (Go-Live Report)' : 'Go-Live Report', conditions.goLiveReportRequired, conditions.clauses.goLiveReport],
            [conditions.lateSubmissionPolicy === 'not_in_cof' ? 'Configuration activities' : 'Changes to scope', Boolean(conditions.clauses.changeControl), conditions.clauses.changeControl],
          ].map(([title, recognized, clause]) => <div key={String(title)} className="rounded-lg border border-gray-200 p-3">
            <p className="flex items-center gap-2 text-sm font-medium text-gray-800">{recognized ? <CheckCircle2 className="w-4 h-4 shrink-0 text-green-600" /> : <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />}{title}</p>
            <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-gray-600">{clause || 'Clause not found. Check the signed COF before continuing.'}</p>
          </div>)}
        </div>
      </section>

      {(importWarnings.length > 0 || excerpt) && <details className="rounded-xl border border-gray-200 bg-white p-4">
        <summary className="cursor-pointer text-sm font-medium text-gray-700"><FileText className="inline-block w-4 h-4 mr-2" />Extraction notes and source text</summary>
        {importWarnings.length > 0 && <ul className="mt-3 pl-5 list-disc space-y-1 text-sm text-gray-600">{importWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
        {excerpt && <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-3 text-xs font-sans text-gray-600">{excerpt}</pre>}
      </details>}
    </div>
  )
}
