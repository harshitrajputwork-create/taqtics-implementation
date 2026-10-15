'use client'

import DateInput from '@/components/ui/DateInput'
import { useState, useTransition, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, FileUp, ListChecks, Loader2, PenLine } from 'lucide-react'
import type { CofImportResult } from '@/lib/cof-types'
import { sandboxCreateAction } from './actions'
import SandboxScope from './SandboxScope'

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 focus:ring-2 focus:ring-blue-500'

export default function SandboxCreate() {
  const router = useRouter()
  const [result, setResult] = useState<CofImportResult | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const today = new Date().toISOString().slice(0, 10)

  async function readFile(next: File) {
    setResult(null); setFile(null); setError('')
    if (!/\.(pdf|docx)$/i.test(next.name) || !next.size || next.size > 8 * 1024 * 1024) { setError('Choose a PDF or DOCX COF under 8 MB.'); return }
    setReading(true)
    try {
      const data = new FormData(); data.set('file', next); data.set('origin', 'upload')
      const response = await fetch('/api/cof/parse', { method: 'POST', body: data })
      const parsed = await response.json() as CofImportResult & { error?: string }
      if (!response.ok || parsed.error) throw new Error(parsed.error || 'The COF could not be read.')
      if (!parsed.scope || !parsed.source || !Array.isArray(parsed.plan)) throw new Error('The extracted scope was incomplete.')
      setResult(parsed); setFile(next)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not read the COF.') }
    finally { setReading(false) }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file || pending || reading) return
    const data = new FormData(event.currentTarget); data.set('cof_file', file)
    setError('')
    startTransition(async () => {
      try {
        const saved = await sandboxCreateAction(data)
        if (saved.error || !saved.id) throw new Error(saved.error || 'The sandbox client could not be created.')
        router.push(`/sandbox/cof/${saved.id}`)
      } catch (cause) { setError(cause instanceof Error ? cause.message : 'The sandbox client could not be created.') }
    })
  }

  return <div className="space-y-6">
    <section className="form-section space-y-4" aria-labelledby="upload-title"><div><h2 id="upload-title" className="flex items-center gap-2 text-base font-semibold text-gray-900"><FileUp className="h-5 w-5 text-blue-600" />1. Upload our COF</h2><p className="mt-1 text-sm text-gray-600">Use the DEMO Mock Retail COF to read its scope sheet and delivery conditions.</p></div><div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-5"><label htmlFor="sandbox-cof-file" className="mb-2 block text-sm font-medium text-gray-800">COF file</label><input id="sandbox-cof-file" type="file" accept=".pdf,.docx" disabled={reading || pending} onChange={event => { const next = event.target.files?.[0]; if (next) void readFile(next) }} className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-4 file:py-2.5 file:font-medium file:text-blue-700" /><p className="mt-2 text-xs text-gray-500">PDF or DOCX, up to 8 MB. The demo document is unsigned.</p></div>{reading && <p role="status" className="flex items-center gap-2 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" />Reading the scope sheet…</p>}</section>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    {result && <>
      <SandboxScope scope={result.scope} source={result.source} />
      {result.warnings.length > 0 && <section className="rounded-lg border border-amber-200 bg-amber-50 p-4"><h2 className="text-sm font-semibold text-amber-900">Extraction notes</h2><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">{result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></section>}
      <section className="form-section" aria-labelledby="generated-plan-title"><h2 id="generated-plan-title" className="flex items-center gap-2 text-base font-semibold text-gray-900"><ListChecks className="h-5 w-5 text-blue-600" />Plan generated from the scope</h2><p className="mt-1 text-sm text-gray-600">{result.plan.length} required steps. Day 1 starts when fee receipt is recorded.</p><ol className="mt-4 divide-y divide-gray-100">{result.plan.map((step, index) => <li key={index} className="flex items-start justify-between gap-4 py-3"><div><p className="text-sm font-medium text-gray-900">{index + 1}. {step.step_name}</p><p className="mt-1 text-xs leading-relaxed text-gray-500">{step.description}</p></div><span className="shrink-0 rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-600">{step.ideated_day_range}</span></li>)}</ol></section>
      <form onSubmit={create} className="form-section space-y-4" aria-labelledby="simulate-signing-title"><div><h2 id="simulate-signing-title" className="flex items-center gap-2 text-base font-semibold text-gray-900"><PenLine className="h-5 w-5 text-blue-600" />2. Simulate signing and create the client</h2><p className="mt-1 text-sm text-gray-600">This records a demo signing event. It does not sign or modify the uploaded document.</p></div><fieldset disabled={pending} className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><label className="block"><span className="mb-1.5 block text-sm text-gray-600">Simulated signatory</span><input name="signer_name" required defaultValue="Demo client signatory" maxLength={200} className={input} /></label><label className="block"><span className="mb-1.5 block text-sm text-gray-600">Simulated signing date</span><DateInput name="signed_on" required max={today} className={input} /><span className="mt-1.5 block text-xs text-gray-500">A past date lets us demonstrate the full period and late submissions.</span></label></div><label className="flex items-start gap-3 text-sm text-gray-700"><input type="checkbox" name="simulation_confirmed" value="true" required className="mt-1 h-4 w-4 shrink-0 accent-blue-600" /><span>I understand this is a simulated signing event for the isolated demo. The original COF remains unsigned.</span></label><button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}{pending ? 'Creating sandbox client…' : 'Create sandbox client'}</button></fieldset></form>
    </>}
  </div>
}
