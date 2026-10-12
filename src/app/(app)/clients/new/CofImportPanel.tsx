'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, FileUp, Loader2, X } from 'lucide-react'
import type { CofImportResult } from '@/lib/cof-types'
import { COF_UPLOAD_SIZE_ERROR, MAX_COF_UPLOAD_BYTES, MAX_COF_UPLOAD_MB, validateCofUploadSize } from '@/lib/cof-upload'

export type CofImportOrigin = 'upload' | 'proposal'

export default function CofImportPanel({ proposalUrl, onImported, onBusyChange }: {
  proposalUrl: string
  onImported: (result: CofImportResult, file: File, origin: CofImportOrigin) => void
  onBusyChange: (busy: boolean) => void
}) {
  const [mode, setMode] = useState<CofImportOrigin>('upload')
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')
  const [fileName, setFileName] = useState('')
  const popup = useRef<Window | null>(null)
  const nonce = useRef('')
  const request = useRef<AbortController | null>(null)
  const onImportedRef = useRef(onImported)
  onImportedRef.current = onImported

  useEffect(() => { onBusyChange(busy || waiting) }, [busy, waiting, onBusyChange])

  const parseFile = useCallback(async (file: File, origin: CofImportOrigin) => {
    setError('')
    if (!/\.(pdf|docx)$/i.test(file.name)) { setError('Choose a PDF or DOCX COF.'); return }
    try { validateCofUploadSize(file) } catch { setError(COF_UPLOAD_SIZE_ERROR); return }
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setFileName(file.name)
    try {
      const form = new FormData()
      form.set('file', file)
      form.set('origin', origin)
      const response = await fetch('/api/cof/parse', { method: 'POST', body: form, signal: controller.signal })
      if (response.redirected || response.status === 401) throw new Error('Your session has expired. Sign in to the workspace, then upload the COF again.')
      if (response.status === 413) throw new Error(COF_UPLOAD_SIZE_ERROR)
      const result = await response.json() as CofImportResult & { error?: string }
      if (!response.ok || result.error) throw new Error(result.error || 'The COF could not be read. Try another file.')
      if (!result.scope || !result.source || !Array.isArray(result.plan)) throw new Error('The COF response was incomplete. Please try again.')
      if (!controller.signal.aborted) onImportedRef.current(result, file, origin)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not read the COF. Please try again.')
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false) }
    }
  }, [])

  useEffect(() => {
    let allowedOrigin = ''
    try { allowedOrigin = new URL(proposalUrl).origin } catch { /* The button shows the invalid URL error. */ }
    function receive(event: MessageEvent) {
      if (!popup.current || event.source !== popup.current || event.origin !== allowedOrigin) return
      const payload = event.data
      if (!payload || payload.type !== 'taqtics:cof-import' || !nonce.current || payload.nonce !== nonce.current) return
      if (!(payload.data instanceof ArrayBuffer) || payload.data.byteLength === 0 || payload.data.byteLength > MAX_COF_UPLOAD_BYTES || payload.mimeType !== 'application/pdf') {
        setError(`Proposal sent an unsupported file. Download the COF and upload a PDF or DOCX up to ${MAX_COF_UPLOAD_MB} MB.`)
        setWaiting(false)
        nonce.current = ''
        return
      }
      nonce.current = ''
      setWaiting(false)
      const suppliedName = typeof payload.fileName === 'string' ? payload.fileName.split(/[\\/]/).pop() || 'proposal-cof.pdf' : 'proposal-cof.pdf'
      const name = /\.pdf$/i.test(suppliedName) ? suppliedName : `${suppliedName}.pdf`
      void parseFile(new File([payload.data], name, { type: 'application/pdf' }), 'proposal')
    }
    window.addEventListener('message', receive)
    return () => { window.removeEventListener('message', receive); request.current?.abort(); nonce.current = '' }
  }, [proposalUrl, parseFile])

  useEffect(() => {
    if (!waiting) return
    const timer = window.setInterval(() => {
      if (popup.current?.closed) { setWaiting(false); nonce.current = ''; setError('The Proposal connection closed before a COF was imported. If you were signing in, finish signing in and open Proposal again here, or upload the file.') }
    }, 700)
    const expiry = window.setTimeout(() => {
      nonce.current = ''
      setWaiting(false)
      setError('This import connection expired after 10 minutes. Open Proposal again or upload the COF.')
    }, 10 * 60 * 1000)
    return () => { window.clearInterval(timer); window.clearTimeout(expiry) }
  }, [waiting])

  function openProposal() {
    setError('')
    try {
      const url = new URL(proposalUrl)
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error()
      nonce.current = crypto.randomUUID()
      url.searchParams.set('implementation_origin', window.location.origin)
      url.searchParams.set('implementation_nonce', nonce.current)
      popup.current = window.open(url.toString(), '_blank', 'popup,width=1200,height=850')
      if (!popup.current) { nonce.current = ''; setError('Allow pop-ups for this workspace, or download the COF and upload it here.'); return }
      setWaiting(true)
    } catch { setError('The Proposal address is not configured correctly. Upload the COF instead.') }
  }

  function cancel() {
    request.current?.abort()
    request.current = null
    nonce.current = ''
    setBusy(false)
    setWaiting(false)
  }

  return (
    <section className="form-section space-y-5" aria-labelledby="cof-import-title">
      <div className="form-section-heading"><h2 id="cof-import-title">Import the COF</h2><p>The client-signed COF sets the implementation scope. A quote-generator import lets you preview it before signing.</p></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="COF import method">
        {(['upload', 'proposal'] as const).map((option) => <button key={option} type="button" aria-pressed={mode === option} disabled={busy || waiting} onClick={() => { setMode(option); setError('') }} className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium ${mode === option ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-200 bg-white text-gray-600'} disabled:opacity-50`}>{option === 'upload' ? <FileUp className="w-4 h-4" /> : <ExternalLink className="w-4 h-4" />}{option === 'upload' ? 'Upload COF' : 'Import from Proposal'}</button>)}
      </div>
      {mode === 'upload' ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-5">
          <label htmlFor="cof-file-upload" className="block text-sm font-medium text-gray-800 mb-2">Client-signed COF file</label>
          <input id="cof-file-upload" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={busy} aria-describedby="cof-file-help" onChange={(event) => { const file = event.target.files?.[0]; if (file) void parseFile(file, 'upload'); event.target.value = '' }} className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-4 file:py-2 file:font-medium file:text-blue-700" />
          <p id="cof-file-help" className="mt-2 text-xs text-gray-500">PDF or DOCX with readable text, up to {MAX_COF_UPLOAD_MB} MB. Check the signature, then review the extracted scope against this document.</p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">Open the client’s quote in Proposal and choose <span className="font-medium text-gray-800">Generate COF</span>. Review its configuration scope, then choose <span className="font-medium text-gray-800">Import COF to Implementation</span>.</p>
          {!waiting && <button type="button" disabled={busy} onClick={openProposal} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium disabled:opacity-50"><ExternalLink className="w-4 h-4" />Open Proposal</button>}
          <p className="text-xs text-gray-500">Generating a COF does not confirm client acceptance. After signing, upload that version here to create the client.</p>
        </div>
      )}
      {(busy || waiting) && <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-gray-600"><Loader2 className="w-4 h-4 animate-spin" /><span className="break-words">{busy ? `Reading ${fileName}…` : 'Waiting for the COF from Proposal…'}</span><button type="button" onClick={cancel} className="inline-flex items-center gap-1 text-gray-700 underline"><X className="w-4 h-4" />Cancel</button></div>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </section>
  )
}
