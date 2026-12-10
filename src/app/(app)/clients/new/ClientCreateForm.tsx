'use client'

import { createContext, startTransition, useActionState, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, FileCheck2 } from 'lucide-react'
import { createClientAction } from './actions'
import { actionErrorMessage } from '@/lib/action-error'
import { buildScopePlan, planScopeProblem, scopeWarnings } from '@/lib/cof-plan'
import { validateAgreedScope } from '@/lib/cof-agreement'
import { COF_UPLOAD_SIZE_ERROR, validateCofUploadSize } from '@/lib/cof-upload'
import type { CofImportResult, CofPlanStep, CofScope } from '@/lib/cof-types'
import type { ConfigOption, Profile } from '@/lib/types'
import { dayRange as parsePlanDayRange } from '@/lib/validation'
import ClientDetailsFields, { type ClientDetails } from './ClientDetailsFields'
import { scopeLocationCount } from '@/lib/ticket-size'
import { canonicalCountry, countryList, joinCountries } from '@/lib/countries'
import CofImportPanel, { type CofImportOrigin } from './CofImportPanel'
import CofScopeEditor from './CofScopeEditor'
import CofPlanReview from './CofPlanReview'
import SubmitButton from './SubmitButton'
import SignedCofConfirmation from './SignedCofConfirmation'
import AddAccountPanel from '../../dashboard/AddAccountPanel'
import { TICKET_SIZES } from '@/lib/ticket-size'

export const ClientCreatePending = createContext(false)

// A COF or trial may say "UAE"; the selector lists "United Arab Emirates". Each of several countries is matched.
function listedCountry(value: string) {
  return joinCountries(countryList(value).map(country => canonicalCountry(country) ?? country)) ?? ''
}

function locationsQuantity(scope: CofScope) {
  return scope.items.find((item) => item.included && /^locations?$/i.test(item.label.trim()))?.quantity.trim() ?? ''
}

function locationsLabel(scope: CofScope) {
  const quantity = locationsQuantity(scope)
  if (!quantity) return ''
  return /^\d[\d,]*(?:\.\d+)?$/.test(quantity) ? `${quantity} locations` : quantity
}

function moduleLabels(scope: CofScope) {
  return scope.items.filter((item) => item.group === 'modules' && item.included).map((item) => item.label)
}

export default function ClientCreateForm({ userId, isAdmin, members, configOptions, prefill, fromTrial, proposalUrl }: {
  userId: string
  isAdmin: boolean
  members: Profile[]
  configOptions: ConfigOption[]
  prefill: (Omit<ClientDetails, 'accountUrl'> & { mrrUsd?: number | null; ownerId?: string | null }) | null
  fromTrial?: string
  proposalUrl: string
}) {
  const router = useRouter()
  const [stage, setStage] = useState(1)
  const [imported, setImported] = useState<CofImportResult | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [origin, setOrigin] = useState<CofImportOrigin>('upload')
  const [scope, setScope] = useState<CofScope | null>(null)
  const [plan, setPlan] = useState<CofPlanStep[]>([])
  const [planEdited, setPlanEdited] = useState(false)
  const [reviewed, setReviewed] = useState(false)
  const [signedConfirmed, setSignedConfirmed] = useState(false)
  const [importBusy, setImportBusy] = useState(false)
  const [validationError, setValidationError] = useState('')
  // A COF never blocks creating an account: "Create without COF" opens the plain account form instead.
  const [noCof, setNoCof] = useState(false)
  const [details, setDetails] = useState<ClientDetails>({ name: prefill?.name ?? '', country: listedCountry(prefill?.country ?? ''), industry: prefill?.industry ?? '', salesSpoc: prefill?.salesSpoc ?? '', companySize: prefill?.companySize ?? '', modules: prefill?.modules ?? [], accountUrl: '' })
  const headingRef = useRef<HTMLHeadingElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const [error, submit, pending] = useActionState(async (_previous: string | null, data: FormData) => {
    try {
      const result = await createClientAction(data)
      if (result.error) { requestAnimationFrame(() => errorRef.current?.focus()); return result.error }
      if (result.id) router.push(`/clients/${result.id}`)
      return null
    } catch (cause) {
      requestAnimationFrame(() => errorRef.current?.focus())
      return actionErrorMessage(cause, 'Could not create the client. Your details are still here. Try again.')
    }
  }, null)

  function goTo(next: number) {
    setStage(next)
    setValidationError('')
    requestAnimationFrame(() => { headingRef.current?.focus({ preventScroll: true }); formRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' }) })
  }

  function importCof(result: CofImportResult, sourceFile: File, sourceOrigin: CofImportOrigin) {
    const nextScope: CofScope = { ...result.scope, client: {
      ...result.scope.client,
      name: result.scope.client.name || prefill?.name || '',
      country: listedCountry(result.scope.client.country || prefill?.country || ''),
      salesSpoc: result.scope.client.salesSpoc || prefill?.salesSpoc || '',
    } }
    setImported(result)
    setSignedConfirmed(false)
    setFile(sourceFile)
    setOrigin(sourceOrigin)
    setScope(nextScope)
    setPlan(buildScopePlan(nextScope))
    setPlanEdited(false)
    setReviewed(false)
    setDetails({ ...nextScope.client, companySize: locationsLabel(nextScope) || prefill?.companySize || '', modules: moduleLabels(nextScope) })
    goTo(2)
  }

  function changeScope(next: CofScope) {
    if (planEdited && !window.confirm('Changing the scope will rebuild the plan and replace your task edits. Continue?')) return
    const locationsChanged = !scope || locationsQuantity(scope) !== locationsQuantity(next)
    setScope(next)
    setPlan(buildScopePlan(next))
    setPlanEdited(false)
    setReviewed(false)
    setDetails((current) => ({ ...current, ...next.client, companySize: locationsChanged ? locationsLabel(next) : current.companySize, modules: moduleLabels(next) }))
  }

  function changeDetails(patch: Partial<ClientDetails>) {
    setDetails((current) => ({ ...current, ...patch }))
    setReviewed(false)
    setScope((current) => current ? { ...current, client: {
      name: patch.name ?? current.client.name,
      country: patch.country ?? current.client.country,
      accountUrl: patch.accountUrl ?? current.client.accountUrl,
      salesSpoc: patch.salesSpoc ?? current.client.salesSpoc,
    } } : current)
  }

  function showValidationError(message: string) {
    setValidationError(message)
    requestAnimationFrame(() => { errorRef.current?.focus({ preventScroll: true }); errorRef.current?.scrollIntoView({ block: 'nearest' }) })
  }

  function continueToDetails() {
    if (scope?.implementationDays !== null && (!Number.isInteger(scope?.implementationDays) || (scope?.implementationDays ?? 0) < 1 || (scope?.implementationDays ?? 0) > 366)) {
      showValidationError('The onboarding period must be a whole number of days between 1 and 366.')
      return
    }
    try { if (scope) validateAgreedScope(scope) } catch (cause) { showValidationError(cause instanceof Error ? cause.message : 'Confirm the agreed scope before continuing.'); return }
    goTo(3)
  }

  if (noCof) return (
    <AddAccountPanel standalone open onOpenChange={() => setNoCof(false)} configOptions={configOptions} members={members} currentUserId={userId} fromTrial={fromTrial}
      prefill={{
        name: prefill?.name, industry: prefill?.industry, country: listedCountry(prefill?.country ?? ''), salesSpoc: prefill?.salesSpoc,
        ownerId: prefill?.ownerId && members.some(m => m.id === prefill.ownerId) ? prefill.ownerId : undefined,
        mrr: prefill?.mrrUsd != null ? String(prefill.mrrUsd) : undefined,
        ticketSize: prefill?.companySize && (TICKET_SIZES as readonly string[]).includes(prefill.companySize) ? prefill.companySize : undefined,
      }} />
  )

  const warnings = scope ? scopeWarnings(scope) : []
  const stageLabel = stage === 1 ? 'Import COF' : stage === 2 ? 'Review scope' : 'Client details and plan'

  return (
    <form ref={formRef} style={{ scrollMarginTop: 80 }} className="client-create-form" onChange={(event) => { const name = event.target.getAttribute('name'); if (name && name !== 'cof-review-confirmation') setReviewed(false) }} onSubmit={(event) => {
      event.preventDefault()
      if (pending || importBusy || stage !== 3) return
      if (!scope || !file || !reviewed) { showValidationError('Import the COF and confirm the reviewed scope and plan before creating the client.'); return }
      try { validateCofUploadSize(file) } catch { showValidationError(COF_UPLOAD_SIZE_ERROR); return }
      if (origin !== 'upload' || !signedConfirmed) { showValidationError('Upload the client-signed COF and confirm its signing details before creating the client.'); return }
      if (!scope.items.some((item) => item.included)) { showValidationError('Mark at least one row In scope before creating the client.'); return }
      if (!plan.length || plan.length > 100 || plan.some((step) => !step.step_name.trim() || (parsePlanDayRange(step.ideated_day_range)?.endDay ?? Infinity) > (scope.implementationDays || 30))) { showValidationError('Check the plan: every task needs a name and days within the onboarding period.'); return }
      const planProblem = planScopeProblem(plan, scope)
      if (planProblem) { showValidationError(planProblem); return }
      const data = new FormData(event.currentTarget)
      data.set('cof_file', file)
      data.set('cof_origin', origin)
      startTransition(() => submit(data))
    }}>
      <ClientCreatePending.Provider value={pending}>
        <fieldset disabled={pending} className="min-w-0 space-y-6">
          <ol aria-label="Client creation steps" className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {['Import COF', 'Review scope', 'Details & plan'].map((label, index) => <li key={label}><button type="button" disabled={importBusy || (index > 0 && !scope)} onClick={() => index === 2 ? continueToDetails() : goTo(index + 1)} aria-current={stage === index + 1 ? 'step' : undefined} className={`w-full flex items-center gap-2.5 rounded-lg border px-3 py-3 text-sm font-medium text-left ${stage === index + 1 ? 'border-blue-200 bg-blue-50 text-blue-800' : 'border-gray-200 bg-white text-gray-600'} disabled:opacity-40`}><span className={`flex w-6 h-6 shrink-0 items-center justify-center rounded-full text-xs ${stage === index + 1 ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'}`}>{index + 1}</span>{label}</button></li>)}
          </ol>
          <h2 ref={headingRef} tabIndex={-1} className="sr-only focus:outline-none">{stageLabel}</h2>
          {(error || validationError) && <p ref={errorRef} tabIndex={-1} role="alert" style={{ scrollMarginTop: 80 }} className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{validationError || error}</p>}
          {imported && file && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3"><div className="flex min-w-0 items-center gap-2"><FileCheck2 className="w-5 h-5 shrink-0 text-blue-600" /><div className="min-w-0"><p className="text-sm font-medium text-gray-800 break-all">{file.name}</p><p className="text-xs text-gray-500">{origin === 'proposal' ? 'Imported from Proposal' : 'Uploaded COF'} · {(file.size / 1024).toFixed(0)} KB</p></div></div>{stage !== 1 && <button type="button" onClick={() => goTo(1)} className="text-sm text-blue-600 font-medium">Replace COF</button>}</div>}

          <div hidden={stage !== 1}>
            <CofImportPanel proposalUrl={proposalUrl} onImported={importCof} onBusyChange={setImportBusy} />
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-gray-300 bg-white px-4 py-3">
              <p className="text-sm text-gray-600">No signed COF yet? Create the account now and add the COF later under Signed documents.</p>
              <button type="button" disabled={importBusy} onClick={() => setNoCof(true)} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50">Create without COF<ArrowRight className="w-4 h-4" aria-hidden="true" /></button>
            </div>
            {scope && <button type="button" disabled={importBusy} onClick={() => goTo(2)} className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-blue-600">Continue with this COF<ArrowRight className="w-4 h-4" /></button>}
          </div>

          {scope && imported && <fieldset hidden={stage !== 2} disabled={stage !== 2} className="space-y-5 min-w-0">
            <CofScopeEditor scope={scope} onChange={changeScope} warnings={warnings} importWarnings={imported.warnings} excerpt={imported.source.excerpt} />
            <div className="flex flex-wrap items-center gap-3"><button type="button" onClick={() => goTo(1)} className="inline-flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-600"><ArrowLeft className="w-4 h-4" />Back</button><button type="button" onClick={continueToDetails} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-sm font-medium text-white">Review client details & plan<ArrowRight className="w-4 h-4" /></button></div>
          </fieldset>}

          <fieldset hidden={stage !== 3} disabled={stage !== 3} className="min-w-0 space-y-6">
            {fromTrial && <input type="hidden" name="from_trial" value={fromTrial} />}
            <input type="hidden" name="cof_scope" value={scope ? JSON.stringify(scope) : ''} />
            <input type="hidden" name="cof_plan" value={JSON.stringify(plan)} />
            <input type="hidden" name="cof_reviewed" value={reviewed ? 'true' : 'false'} />
            {imported && <SignedCofConfirmation key={imported.source.sha256} origin={origin} confirmed={signedConfirmed} onConfirm={(value) => { setSignedConfirmed(value); setReviewed(false) }} onReplace={() => goTo(1)} />}
            <ClientDetailsFields cofBased contact={imported?.contact} locations={scope ? scopeLocationCount(scope) : null} details={details} onDetailsChange={changeDetails} userId={userId} isAdmin={isAdmin} members={members} configOptions={configOptions} />
            {scope && <CofPlanReview steps={plan} scope={scope} edited={planEdited} onChange={(steps) => { setPlan(steps.map((step, index) => ({ ...step, step_order: index + 1 }))); setPlanEdited(true); setReviewed(false) }} onRegenerate={() => { if (scope && window.confirm('Replace your task edits with a fresh plan from the reviewed scope?')) { setPlan(buildScopePlan(scope)); setPlanEdited(false); setReviewed(false) } }} />}
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-3">
              {warnings.length > 0 && <details><summary className="cursor-pointer text-sm font-medium text-amber-800">{warnings.length} scope {warnings.length === 1 ? 'item needs' : 'items need'} confirmation</summary><ul className="mt-2 list-disc pl-5 space-y-1 text-sm text-gray-600">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
              <label className="flex items-start gap-3 text-sm text-gray-800 cursor-pointer"><input type="checkbox" name="cof-review-confirmation" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} className="mt-0.5 w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 shrink-0" /><span>Scope, client details and plan match the signed COF.</span></label>
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-6"><button type="button" onClick={() => goTo(2)} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-gray-600"><ArrowLeft className="w-4 h-4" />Back to scope</button><fieldset disabled={!reviewed || !file || !scope || origin !== 'upload' || !signedConfirmed} className="min-w-0 flex flex-wrap items-center gap-3"><SubmitButton /></fieldset></div>
          </fieldset>
        </fieldset>
      </ClientCreatePending.Provider>
    </form>
  )
}
