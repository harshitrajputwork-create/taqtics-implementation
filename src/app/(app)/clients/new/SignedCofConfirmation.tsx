'use client'

import DateInput from '@/components/ui/DateInput'
import { FileSignature } from 'lucide-react'
import type { CofImportOrigin } from './CofImportPanel'

const fieldClass = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500'

export default function SignedCofConfirmation({ origin, confirmed, onConfirm, onReplace }: {
  origin: CofImportOrigin
  confirmed: boolean
  onConfirm: (value: boolean) => void
  onReplace: () => void
}) {
  return (
    <section className="form-section space-y-4" aria-labelledby="signed-cof-title">
      <div className="form-section-heading">
        <h2 id="signed-cof-title" className="flex items-center gap-2"><FileSignature className="h-5 w-5 text-blue-600" aria-hidden="true" />Signed COF</h2>
        <p>Create the client after signing. Keep a link to the signed copy with this scope record.</p>
      </div>
      {origin === 'proposal' ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p>This COF came from the quote generator. Upload the client-signed version before creating the client; its scope will replace this preview.</p>
          <button type="button" onClick={onReplace} className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 font-medium">Upload signed COF</button>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-gray-700">Client signatory *</span><input name="cof_signer_name" required maxLength={200} autoComplete="off" className={fieldClass} /></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-gray-700">Signed on *</span><DateInput name="cof_signed_on" required max={new Date().toISOString().slice(0, 10)} className={fieldClass} /></label>
            <label className="block sm:col-span-2"><span className="mb-1.5 block text-sm font-medium text-gray-700">Signed COF link *</span><input type="url" name="cof_signed_document_url" required maxLength={2048} placeholder="https://" className={fieldClass} /><span className="mt-1.5 block text-xs text-gray-500">Use the retained copy in your document or signing system. Keep its access restricted to the team.</span></label>
          </div>
          <label className="flex cursor-pointer items-start gap-3 text-sm text-gray-800"><input type="checkbox" checked={confirmed} onChange={(event) => onConfirm(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500" /><span>I checked that the uploaded COF is signed by the client and the linked copy is the same document.</span></label>
          <p className="text-xs text-gray-500">This records your confirmation. The app does not verify signatures automatically.</p>
        </>
      )}
      <input type="hidden" name="cof_signed_confirmed" value={origin === 'upload' && confirmed ? 'true' : 'false'} />
    </section>
  )
}
