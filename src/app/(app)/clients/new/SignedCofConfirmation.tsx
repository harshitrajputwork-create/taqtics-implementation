'use client'

import { FileSignature } from 'lucide-react'
import type { CofImportOrigin } from './CofImportPanel'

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
        <p>Create the client after signing. The uploaded file is the signed COF; its name and fingerprint are saved with the client.</p>
      </div>
      {origin === 'proposal' ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p>This COF came from the quote generator. Upload the client-signed version before creating the client; its scope will replace this preview.</p>
          <button type="button" onClick={onReplace} className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 font-medium">Upload signed COF</button>
        </div>
      ) : (
        <>
          <label className="flex cursor-pointer items-start gap-3 text-sm text-gray-800"><input type="checkbox" checked={confirmed} onChange={(event) => onConfirm(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500" /><span>The uploaded COF is the copy signed by the client.</span></label>
          <p className="text-xs text-gray-500">Your confirmation is recorded with the client. The app does not read signatures, so check the file before ticking.</p>
        </>
      )}
      <input type="hidden" name="cof_signed_confirmed" value={origin === 'upload' && confirmed ? 'true' : 'false'} />
    </section>
  )
}
