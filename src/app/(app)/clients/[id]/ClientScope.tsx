import { ExternalLink, FileCheck2 } from 'lucide-react'
import type { ClientScopeRecord, ScopeSelection } from '@/lib/cof-types'
import { formatDate } from '@/lib/utils'

const selections: Record<ScopeSelection, { label: string; className: string }> = {
  yes: { label: 'Included', className: 'bg-emerald-50 text-emerald-700' },
  no: { label: 'Excluded', className: 'bg-gray-100 text-gray-600' },
  confirm: { label: 'To confirm', className: 'bg-amber-50 text-amber-800' },
}

export default function ClientScope({ record, canEdit = false }: { record: ClientScopeRecord; canEdit?: boolean }) {
  const { source, scope, warnings } = record
  const included = scope.modules.filter(module => module.inScope === 'yes')
  const agreement = source.agreement?.status === 'signed' ? source.agreement : undefined
  const summary = [
    ['Implementation period', scope.implementationDays ? `${scope.implementationDays} days` : 'Not specified'],
    ['Checklist templates', scope.volumes.find(volume => volume.key === 'checklistTemplates')?.quantity || 'Not specified'],
    ['Audit templates', scope.volumes.find(volume => volume.key === 'auditTemplates')?.quantity || 'Not specified'],
    ['Training batches', scope.training.batches || 'Not specified'],
  ]
  let signedDocumentUrl: string | undefined
  if (agreement?.documentUrl) {
    try {
      const url = new URL(agreement.documentUrl)
      if (url.protocol === 'https:' && !url.username && !url.password) signedDocumentUrl = url.href
    } catch { /* Older records may not contain a valid document link. */ }
  }
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5" aria-labelledby="cof-scope-heading">
      <div className="flex items-start gap-3">
        <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="cof-scope-heading" className="text-base font-semibold text-gray-900">Agreed COF scope</h2>
            <span className={`rounded-md px-2 py-1 text-xs font-medium ${agreement ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
              {agreement ? 'Signing internally confirmed' : 'Signing not recorded'}
            </span>
          </div>
          <p className="mt-1 break-words text-sm text-gray-500">
            {scope.reference || 'Reference not recorded'}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2" aria-label="Included products">
        {included.map(module => <span key={module.id} className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">{module.label}</span>)}
      </div>
      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Agreed implementation limits">
        {summary.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-lg border border-gray-100 bg-gray-50 p-3">
            <dt className="text-xs text-gray-500">{label}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-gray-900">{value}</dd>
          </div>
        ))}
      </dl>
      {agreement && (
        <div className="mt-4 space-y-1 text-sm text-gray-600">
          <p className="break-words">Client signatory: {agreement.signerName} · Signed {formatDate(agreement.signedOn)}</p>
          <p className="text-xs text-gray-500">Signing was confirmed internally on {formatDate(agreement.confirmedAt)}. Refer to the signed COF for the agreement.</p>
          {signedDocumentUrl && (
            <a href={signedDocumentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600">
              Open signed COF <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2">
        <p className="max-w-2xl text-sm text-gray-700">This saved scope is fixed. Editing the delivery plan does not change the agreed quantities or training.</p>
        <a href="#deviation-log" className="inline-flex min-h-11 items-center rounded text-sm font-medium text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600">
          {canEdit ? 'Record an extra request' : 'View scope requests'}
        </a>
      </div>

      <details className="mt-4 border-t border-gray-100 pt-3">
        <summary className="w-fit cursor-pointer rounded text-sm font-medium text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600">View full agreed scope</summary>
        <div className="mt-5 space-y-6 text-sm text-gray-700">
          {warnings.length > 0 && (
            <section className="rounded-lg border border-amber-200 bg-amber-50 p-3" aria-label="Scope items to confirm">
              <h3 className="font-semibold text-amber-900">Items to confirm</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-amber-900">
                {warnings.map((warning, index) => <li key={index} className="break-words">{warning}</li>)}
              </ul>
            </section>
          )}
          <section aria-label="Reviewed products">
            <h3 className="mb-3 font-semibold text-gray-900">Products</h3>
            <ul className="divide-y divide-gray-100">
              {scope.modules.map(module => {
                const selection = selections[module.inScope]
                return (
                  <li key={module.id} className="py-2 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{module.label}</span>
                      <span className={`rounded-md px-2 py-0.5 text-xs ${selection.className}`}>{selection.label}</span>
                    </div>
                    {module.notes && <p className="mt-1 whitespace-pre-wrap break-words text-gray-500">{module.notes}</p>}
                  </li>
                )
              })}
            </ul>
          </section>
          {scope.volumes.length > 0 && (
            <section aria-label="Agreed quantities">
              <h3 className="mb-3 font-semibold text-gray-900">Quantities and limits</h3>
              <dl className="divide-y divide-gray-100">
                {scope.volumes.map(volume => (
                  <div key={volume.key} className="grid gap-1 py-2 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-4">
                    <dt className="font-medium">{volume.label}</dt>
                    <dd className="whitespace-pre-wrap break-words">
                      {volume.quantity || 'Not specified'}
                      {volume.notes && <p className="mt-1 text-gray-500">{volume.notes}</p>}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          <section aria-label="Training scope">
            <h3 className="mb-3 font-semibold text-gray-900">Training</h3>
            <dl className="grid gap-3 sm:grid-cols-3">
              {[['Audience', scope.training.audience], ['Batches', scope.training.batches], ['Languages', scope.training.languages]].map(([label, value]) => (
                <div key={label}><dt className="text-gray-500">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words">{value || 'Not specified'}</dd></div>
              ))}
            </dl>
            {scope.training.notes && <p className="mt-3 whitespace-pre-wrap break-words text-gray-500">{scope.training.notes}</p>}
          </section>
          <section aria-label="Contacts recorded in COF">
            <h3 className="mb-3 font-semibold text-gray-900">Contacts in the COF</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div><dt className="text-gray-500">Client SPOC</dt><dd className="mt-1 whitespace-pre-wrap break-words">{scope.contacts.clientSpoc || 'Not specified'}</dd></div>
              <div><dt className="text-gray-500">Project manager</dt><dd className="mt-1 whitespace-pre-wrap break-words">{scope.contacts.projectManager || 'Not specified'}</dd></div>
            </dl>
          </section>
          <section className="border-t border-gray-100 pt-4" aria-label="COF source">
            <h3 className="mb-2 font-semibold text-gray-900">Source document</h3>
            <p className="break-words">{source.fileName} · {source.annexure}</p>
            <p className="mt-1 text-gray-500">{source.kind === 'proposal' ? 'Imported from Proposal' : 'Uploaded COF'} · Saved {formatDate(record.imported_at)}</p>
            {source.proposalId && <p className="mt-1 break-words text-gray-500">Proposal reference: {source.proposalId}</p>}
            <p className="mt-2 text-xs text-gray-500">The reviewed scope and document excerpt are retained. The original file is not stored.</p>
            <details className="mt-3">
              <summary className="w-fit cursor-pointer text-xs font-medium text-gray-600">View source excerpt and document fingerprint</summary>
              <p className="mt-3 break-all font-mono text-xs text-gray-500">SHA-256: {source.sha256}</p>
              <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-3 font-sans text-xs leading-5 text-gray-600">{source.excerpt || 'No excerpt was saved.'}</pre>
            </details>
          </section>
        </div>
      </details>
    </section>
  )
}
