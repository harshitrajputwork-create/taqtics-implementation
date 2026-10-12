'use server'

import { revalidatePath } from 'next/cache'
import { parseCofFile } from '@/lib/cof-parser'
import { buildScopePlan } from '@/lib/cof-plan'
import { validateAgreedScope } from '@/lib/cof-agreement'
import { dateOnly, requiredText } from '@/lib/validation'
import { validateReportDeliveries } from '@/lib/cof-workflow'
import { requireLocalCofSandbox, sandboxTransaction, SANDBOX_USER_ID } from '@/lib/local-cof-sandbox'
import type { CofAgreement, CofScope } from '@/lib/cof-types'
import type { StepStatus } from '@/lib/types'

function refreshSandbox(id: string) {
  revalidatePath('/sandbox/cof')
  revalidatePath(`/sandbox/cof/${id}`)
  revalidatePath(`/sandbox/cof/${id}/go-live-report`)
  revalidatePath(`/sandbox/cof/${id}/report`)
}

function optionalText(value: FormDataEntryValue | null, label: string, max: number): string | null {
  return value === null || value === '' ? null : requiredText(value, label, max)
}

export async function sandboxCreateAction(formData: FormData): Promise<{ id?: string; error?: string }> {
  try {
    await requireLocalCofSandbox()
    if (formData.get('simulation_confirmed') !== 'true') throw new Error('Confirm that this is a local simulation using an unsigned COF.')
    const file = formData.get('cof_file')
    if (!(file instanceof File)) throw new Error('Upload the COF used for this walkthrough.')
    const imported = await parseCofFile(file, 'upload')
    validateAgreedScope(imported.scope)
    const scope = { ...imported.scope, client: { ...imported.scope.client, name: `${imported.scope.client.name} — LOCAL DEMO` } }
    const signedOn = dateOnly(formData.get('signed_on'), 'Simulated signing date', false)!
    if (signedOn > new Date().toISOString().slice(0, 10)) throw new Error('The simulated signing date cannot be in the future.')
    const signerName = requiredText(formData.get('signer_name'), 'Simulated signer', 180)
    const agreement: CofAgreement = {
      status: 'signed', signedOn, signerName: `DEMO SIMULATION — ${signerName}`,
      documentUrl: `https://local-simulation.invalid/unsigned-source/${imported.source.sha256}`,
      confirmedBy: SANDBOX_USER_ID, confirmedAt: new Date().toISOString(), method: 'internal_review',
    }
    const fields = {
      name: scope.client.name, owner_id: SANDBOX_USER_ID, kickoff_date: null,
      country: imported.scope.client.country || null, sales_spoc: imported.scope.client.salesSpoc || null,
      account_url: imported.scope.client.accountUrl || null,
      modules: imported.scope.modules.filter(module => module.inScope === 'yes').map(module => module.label),
      notes: 'LOCAL SIMULATION ONLY. Source COF is unsigned. Signing, fee receipts and delivery entries are illustrative and are stored only on this computer.',
      cof_scope: {
        scope,
        source: { ...imported.source, fileName: `${imported.source.fileName} [UNSIGNED — LOCAL SIMULATION]`, agreement },
        warnings: [...imported.warnings, 'Local simulation using an unsigned source. The signing confirmation is illustrative.'],
      },
      scoped_steps: buildScopePlan(imported.scope),
    }
    const id = await sandboxTransaction(async transaction => (await transaction.query<{ id: string }>(
      'SELECT public.create_implementation_with_cof_workflow($1::jsonb,NULL,$2::jsonb) AS id', [JSON.stringify(fields), '[]'],
    )).rows[0].id)
    refreshSandbox(id)
    return { id }
  } catch (error) { return { error: error instanceof Error ? error.message : 'The local client could not be created.' } }
}

export async function sandboxFeeAction(clientId: string, formData: FormData): Promise<void> {
  if (formData.get('fee_confirmed') !== 'true') throw new Error('Confirm the simulated fee receipt before recording it.')
  const receivedOn = dateOnly(formData.get('fee_received_on'), 'Fee receipt date', false)
  const reference = requiredText(formData.get('fee_reference'), 'Simulated payment reference', 1800)
  await sandboxTransaction(transaction => transaction.query('SELECT public.record_implementation_fee($1,$2,$3)', [clientId, receivedOn, `LOCAL DEMO — ${reference}`]))
  refreshSandbox(clientId)
}

export async function sandboxDependencyAction(clientId: string, formData: FormData): Promise<void> {
  const values = [
    clientId, requiredText(formData.get('dependency_id'), 'Dependency', 100),
    dateOnly(formData.get('requested_on'), 'Requested date'), dateOnly(formData.get('due_on'), 'Due date'),
    dateOnly(formData.get('received_on'), 'Received date'),
    optionalText(formData.get('reference'), 'Material reference', 2000),
    optionalText(formData.get('notes'), 'Dependency notes', 5000),
  ]
  await sandboxTransaction(transaction => transaction.query('SELECT public.save_client_dependency($1,$2,$3,$4,$5,$6,$7)', values))
  refreshSandbox(clientId)
}

export async function sandboxPublishAction(clientId: string, formData: FormData): Promise<void> {
  const rawDeliveries: unknown = JSON.parse(requiredText(formData.get('deliveries'), 'Delivery entries', 150_000))
  const summary = requiredText(formData.get('summary'), 'Configured work summary', 5000)
  const outstanding = optionalText(formData.get('outstanding'), 'Outstanding work', 5000) || ''
  await sandboxTransaction(async transaction => {
    const scope = (await transaction.query<{ scope: CofScope }>('SELECT scope FROM public.client_scope WHERE client_id=$1', [clientId])).rows[0]?.scope
    if (!scope) throw new Error('The local client could not be found.')
    const deliveries = validateReportDeliveries(rawDeliveries, scope)
    await transaction.query('SELECT public.publish_go_live_report($1,$2,$3::jsonb,$4)', [clientId, summary, JSON.stringify(deliveries), outstanding])
  })
  refreshSandbox(clientId)
}

export async function sandboxStepAction(clientId: string, stepId: string, status: StepStatus): Promise<void> {
  if (!['not_started', 'in_progress', 'done'].includes(status)) throw new Error('Choose a valid task status.')
  await sandboxTransaction(async transaction => {
    const result = await transaction.query<{ id: string }>(
      "UPDATE public.plan_steps SET status=$1,real_date_completed=CASE WHEN $1='done' THEN CURRENT_DATE ELSE NULL END WHERE id=$2 AND client_id=$3 RETURNING id",
      [status, stepId, clientId],
    )
    if (!result.rows.length) throw new Error('The local task could not be found.')
  })
  refreshSandbox(clientId)
}
