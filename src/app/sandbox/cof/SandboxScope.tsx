import { FileSearch, LockKeyhole } from 'lucide-react'
import type { CofScope, CofSource } from '@/lib/cof-types'
import { SCOPE_GROUPS, itemAgreed } from '@/lib/cof-plan'

export default function SandboxScope({ scope, source }: { scope: CofScope; source: CofSource }) {
  return <section className="form-section space-y-4" aria-labelledby="captured-scope-title">
    <div><h2 id="captured-scope-title" className="flex items-center gap-2 text-base font-semibold text-gray-900"><FileSearch className="h-5 w-5 text-blue-600" />Scope captured from the COF</h2><p className="mt-1 break-words text-sm text-gray-500">{source.fileName} · {source.annexure}</p></div>
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {[['Client', scope.client.name], ['COF reference', scope.reference], ['Onboarding period', `${scope.implementationDays ?? 'Unspecified'} days`]].map(([label, value]) => <div key={label} className="min-w-0 rounded-lg bg-gray-50 p-3"><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-1 break-words text-sm font-medium text-gray-900">{value}</dd></div>)}
    </dl>
    <div className="grid gap-4 sm:grid-cols-2">
      {SCOPE_GROUPS.map(group => {
        const rows = scope.items.filter(item => item.group === group.id)
        if (!rows.length) return null
        return <div key={group.id}><h3 className="text-sm font-semibold text-gray-900">{group.label}</h3><dl className="mt-2 divide-y divide-gray-100">{rows.map(item => <div key={item.id} className="flex justify-between gap-3 py-2 text-sm"><dt className="text-gray-600">{item.label}</dt><dd className={`text-right font-medium ${item.included ? 'text-gray-900' : 'text-gray-400'}`}>{item.included ? itemAgreed(item) : 'Not in scope'}</dd></div>)}</dl></div>
      })}
    </div>
    <details className="border-t border-gray-100 pt-3"><summary className="cursor-pointer py-1 text-sm font-medium text-blue-700">Client details and contacts</summary><dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">{[['Country', scope.client.country], ['Account URL', scope.client.accountUrl], ['Sales SPOC', scope.client.salesSpoc], ['Client SPOC', scope.contacts.clientSpoc], ['Taqtics project manager', scope.contacts.projectManager]].map(([label, value]) => <div key={label}><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-1 break-words text-gray-800">{value || 'Not specified'}</dd></div>)}</dl></details>
    <p className="flex items-start gap-2 rounded-lg bg-blue-50 p-3 text-sm text-blue-800"><LockKeyhole className="mt-0.5 h-4 w-4" />These rows stay fixed throughout the demo. Additional work needs a separate scope request.</p>
    <details className="border-t border-gray-100 pt-3"><summary className="cursor-pointer py-1 text-sm font-medium text-blue-700">Read captured conditions and source text</summary><div className="mt-4 space-y-4">{Object.entries(scope.conditions.clauses).map(([key, clause]) => <p key={key} className="text-sm leading-relaxed text-gray-700">{clause}</p>)}<details><summary className="cursor-pointer text-sm text-gray-600">Original scope excerpt</summary><pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-4 font-sans text-xs leading-6 text-gray-600">{source.excerpt}</pre><p className="mt-2 break-all font-mono text-xs text-gray-500">SHA-256: {source.sha256}</p></details></div></details>
  </section>
}
