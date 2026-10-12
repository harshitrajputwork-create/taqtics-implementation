'use client'

import type { CofScope, ScopeSelection } from '@/lib/cof-types'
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
  return (
    <div className="space-y-5">
      <section className="form-section space-y-4" aria-labelledby="cof-scope-title">
        <div className="form-section-heading"><h2 id="cof-scope-title">Review the agreed scope</h2><p>Copy the terms from the signed COF exactly. Correct extraction errors here; resolve uncertain quantities and products before creating the client.</p></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block"><span className={labelCls}>COF reference</span><input value={scope.reference} onChange={(e) => onChange({ ...scope, reference: e.target.value })} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Implementation days</span><input type="number" min={1} max={366} step={1} value={scope.implementationDays ?? ''} placeholder="Not specified" onChange={(e) => onChange({ ...scope, implementationDays: e.target.value === '' ? null : Number(e.target.value) })} className={inputCls} /><span className="block text-xs text-gray-500 mt-1">Leave blank if the COF does not state a duration.</span></label>
        </div>
        {warnings.length > 0 ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="flex items-center gap-2 font-medium text-sm text-amber-800"><AlertTriangle className="w-4 h-4 shrink-0" />Items to confirm</p><ul className="mt-2 pl-5 list-disc space-y-1 text-sm text-amber-800">{warnings.map((warning, i) => <li key={`${i}-${warning}`}>{warning}</li>)}</ul></div> : <p className="flex items-center gap-2 text-sm text-green-700"><CheckCircle2 className="w-4 h-4" />No missing scope fields flagged.</p>}
      </section>

      <section className="form-section" aria-labelledby="cof-modules-title">
        <h3 id="cof-modules-title" className="text-sm font-semibold text-gray-900 mb-4">Modules</h3>
        <div className="space-y-4">
          {scope.modules.map((module, index) => <div key={`${module.id}-${index}`} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_150px] gap-2 pb-4 border-b border-gray-100 last:border-0 last:pb-0">
            <label htmlFor={`cof-module-${index}`} className="text-sm font-medium text-gray-800 self-center break-words">{module.label}</label>
            <select id={`cof-module-${index}`} value={module.inScope} onChange={(e) => onChange({ ...scope, modules: scope.modules.map((item, i) => i === index ? { ...item, inScope: e.target.value as ScopeSelection } : item) })} className={inputCls}>
              <option value="yes">In scope</option><option value="no">Out of scope</option><option value="confirm">Confirm</option>
            </select>
            <label className="block sm:col-span-2"><span className={labelCls}>Notes for {module.label}</span><input value={module.notes} onChange={(e) => onChange({ ...scope, modules: scope.modules.map((item, i) => i === index ? { ...item, notes: e.target.value } : item) })} placeholder="Scope limits or points to confirm" className={inputCls} /></label>
          </div>)}
          {scope.modules.length === 0 && <p className="text-sm text-amber-800">No modules were identified. Check the COF and add the required modules under Client details.</p>}
        </div>
      </section>

      <details className="form-section" open>
        <summary className="cursor-pointer text-sm font-semibold text-gray-900">Volumes and quantities <span className="font-normal text-gray-500">({scope.volumes.length})</span></summary>
        <div className="mt-4 space-y-4">
          {scope.volumes.map((volume, index) => <div key={`${volume.key}-${index}`} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block"><span className={labelCls}>{volume.label}</span><input value={volume.quantity} onChange={(e) => onChange({ ...scope, volumes: scope.volumes.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item) })} placeholder="Not specified" className={inputCls} /></label>
            <label className="block"><span className={labelCls}>Notes for {volume.label}</span><input value={volume.notes} onChange={(e) => onChange({ ...scope, volumes: scope.volumes.map((item, i) => i === index ? { ...item, notes: e.target.value } : item) })} className={inputCls} /></label>
          </div>)}
          {scope.volumes.length === 0 && <p className="text-sm text-gray-500">No volume rows were identified in the COF.</p>}
        </div>
      </details>

      <details className="form-section">
        <summary className="cursor-pointer text-sm font-semibold text-gray-900">Training and contacts</summary>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block"><span className={labelCls}>Training audience</span><input value={scope.training.audience} onChange={(e) => onChange({ ...scope, training: { ...scope.training, audience: e.target.value } })} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Training batches</span><input value={scope.training.batches} onChange={(e) => onChange({ ...scope, training: { ...scope.training, batches: e.target.value } })} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Training languages</span><input value={scope.training.languages} onChange={(e) => onChange({ ...scope, training: { ...scope.training, languages: e.target.value } })} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Training notes</span><input value={scope.training.notes} onChange={(e) => onChange({ ...scope, training: { ...scope.training, notes: e.target.value } })} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Client SPOC</span><input value={scope.contacts.clientSpoc} onChange={(e) => onChange({ ...scope, contacts: { ...scope.contacts, clientSpoc: e.target.value } })} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Project manager</span><input value={scope.contacts.projectManager} onChange={(e) => onChange({ ...scope, contacts: { ...scope.contacts, projectManager: e.target.value } })} className={inputCls} /></label>
        </div>
      </details>

      <section className="form-section space-y-4" aria-labelledby="cof-conditions-title">
        <div className="form-section-heading"><h3 id="cof-conditions-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900"><ShieldCheck className="w-4 h-4 text-gray-500" />Delivery conditions</h3><p>These clauses come from the uploaded COF and stay with the saved scope.</p></div>
        {scope.conditions ? <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              ['Fee before kickoff', scope.conditions.feeBeforeKickoff && scope.conditions.startOnFeeReceipt, scope.conditions.clauses.fee],
              ['Client dependencies', scope.conditions.dependencies.length > 0, scope.conditions.clauses.dependencies],
              ['Late submissions', scope.conditions.lateSubmissionPolicy === 'professional_support_no_extension', scope.conditions.clauses.lateSubmissions],
              ['Exclusions', scope.conditions.exclusions.length > 0, scope.conditions.clauses.exclusions],
              ['Go-Live Report', scope.conditions.goLiveReportRequired, scope.conditions.clauses.goLiveReport],
              ['Changes to scope', Boolean(scope.conditions.clauses.changeControl), scope.conditions.clauses.changeControl],
            ].map(([title, recognized, clause]) => <div key={String(title)} className="rounded-lg border border-gray-200 p-3">
              <p className="flex items-center gap-2 text-sm font-medium text-gray-800">{recognized ? <CheckCircle2 className="w-4 h-4 shrink-0 text-green-600" /> : <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />}{title}</p>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-gray-600">{clause || 'Clause not identified. Check the signed COF before continuing.'}</p>
            </div>)}
          </div>
          <p className="text-xs text-gray-600">If a condition was not identified, upload a searchable copy with the complete scope sheet. The workflow cannot infer a missing contractual condition.</p>
        </> : <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Delivery conditions have not been identified. Upload the complete signed COF scope sheet to review the fee, client inputs, late submissions, exclusions and Go-Live Report clauses.</p>}
      </section>

      {(importWarnings.length > 0 || excerpt) && <details className="rounded-xl border border-gray-200 bg-white p-4">
        <summary className="cursor-pointer text-sm font-medium text-gray-700"><FileText className="inline-block w-4 h-4 mr-2" />Extraction notes and source text</summary>
        {importWarnings.length > 0 && <ul className="mt-3 pl-5 list-disc space-y-1 text-sm text-gray-600">{importWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
        {excerpt && <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-3 text-xs font-sans text-gray-600">{excerpt}</pre>}
      </details>}
    </div>
  )
}
