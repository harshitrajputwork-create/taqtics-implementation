'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { Download, ExternalLink, FileText, Loader2, Paperclip, X } from 'lucide-react'
import { attachSignedCofAction } from './workflow-actions'

/** Opens the client's stored signed COF in the page, or lets an editor attach it. */
export default function SignedCofFile({ clientId, fileName, isPdf, stored, canEdit }: {
  clientId: string
  fileName: string
  isPdf: boolean
  stored: boolean
  canEdit: boolean
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const href = `/clients/${clientId}/signed-cof`
  const button = 'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50'

  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])

  function attach(file: File | undefined) {
    if (!file) return
    setError(null)
    const data = new FormData()
    data.set('signed_cof', file)
    start(async () => {
      const result = await attachSignedCofAction(clientId, data)
      if (result.error) setError(result.error)
    })
    if (picker.current) picker.current.value = ''
  }

  if (!stored) {
    if (!canEdit) return <p className="text-xs text-gray-500">The signed file has not been stored for this client.</p>
    return (
      <div className="space-y-1">
        <button type="button" disabled={pending} onClick={() => picker.current?.click()} className={button}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Paperclip className="h-4 w-4" aria-hidden="true" />}
          {pending ? 'Attaching…' : 'Attach signed COF'}
        </button>
        <input ref={picker} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => attach(event.target.files?.[0])} />
        <p className="text-xs text-gray-500">Choose {fileName}, the file this client was created from. Other files are refused.</p>
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      </div>
    )
  }

  if (!isPdf) {
    return <a href={`${href}?download=1`} className={button}><Download className="h-4 w-4" aria-hidden="true" />Download signed COF</a>
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setOpen(true)} className={button}><FileText className="h-4 w-4 text-blue-600" aria-hidden="true" />View signed COF</button>
        <a href={`${href}?download=1`} className={button}><Download className="h-4 w-4" aria-hidden="true" />Download</a>
      </div>
      {open && (
        <dialog ref={dialog} aria-labelledby="signed-cof-viewer-title" onClose={() => setOpen(false)} className="signed-cof-viewer workspace-dialog">
          <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-3">
            <FileText className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
            <h2 id="signed-cof-viewer-title" className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">{fileName}</h2>
            <a href={href} target="_blank" rel="noopener noreferrer" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" title="Open in a new tab" aria-label="Open in a new tab"><ExternalLink className="h-4 w-4" /></a>
            <a href={`${href}?download=1`} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" title="Download" aria-label="Download"><Download className="h-4 w-4" /></a>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
          <iframe src={href} title={`Signed COF: ${fileName}`} className="block h-full w-full flex-1 border-0 bg-gray-100" />
        </dialog>
      )}
    </>
  )
}
