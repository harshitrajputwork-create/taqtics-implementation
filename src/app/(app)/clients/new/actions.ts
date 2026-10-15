'use server'

import { revalidatePath } from 'next/cache'
import { requireMutation, requireSaved, actionError } from '@/lib/mutations'
import { requiredText, httpUrl, dayRange } from '@/lib/validation'
import { PLAN_TEMPLATE } from '@/lib/plan-template'
import { parseCofFile } from '@/lib/cof-parser'
import { validateCofUploadSize } from '@/lib/cof-upload'
import { validateScope, validateScopePlan } from '@/lib/cof-validation'
import { scopeWarnings, planScopeProblem } from '@/lib/cof-plan'
import { validateAgreedScope, validateSignedCofAgreement } from '@/lib/cof-agreement'
import { scopeLocationCount, ticketSizeFor } from '@/lib/ticket-size'
import { timezoneVsIst } from '@/lib/timezones'
import { storeSignedCof } from '@/lib/signed-cof'
import { contactFields } from '@/lib/contacts'

export async function createClientAction(formData: FormData): Promise<{ error?: string; id?: string }> {
  try {
    const { supabase, user, role } = await requireMutation()
    if (formData.get('cof_reviewed') !== 'true') throw new Error('Review the COF scope and proposed plan before creating the client.')
    const agreement = validateSignedCofAgreement(formData, user.id)
    const file = formData.get('cof_file')
    if (!(file instanceof File)) throw new Error('Upload or import the COF before creating the client.')
    validateCofUploadSize(file)
    const imported = await parseCofFile(file, 'upload')
    const reviewedScope = validateScope(JSON.parse(requiredText(formData.get('cof_scope'), 'Reviewed scope', 150_000)))
    // Conditions come from the uploaded agreement, never editable browser JSON.
    reviewedScope.conditions = imported.scope.conditions
    const plan = validateScopePlan(JSON.parse(requiredText(formData.get('cof_plan'), 'Implementation plan', 500_000)))
    validateAgreedScope(reviewedScope)
    const planProblem = planScopeProblem(plan, reviewedScope)
    if (planProblem) throw new Error(planProblem)
    if (plan.some(step => (dayRange(step.ideated_day_range)?.endDay || 0) > reviewedScope.implementationDays!)) throw new Error('Keep all tasks within the onboarding period.')
    const ownerId = String(formData.get('owner_id') || user.id)
    if (role !== 'admin' && ownerId !== user.id) throw new Error('Only admins can assign a client to another member.')
    const fields: Record<string, unknown> = {
      name: requiredText(formData.get('name'), 'Client name', 200),
      owner_id: ownerId,
      kickoff_date: null,
      account_url: httpUrl(formData.get('account_url'), 'Account URL'),
      modules: reviewedScope.items.filter(item => item.group === 'modules' && item.included).map(item => item.label),
    }
    for (const key of ['industry', 'company_size', 'notes', 'sales_spoc', 'country', 'billing_type']) {
      const value = formData.get(key)
      fields[key] = typeof value === 'string' ? value.trim() || null : null
    }
    // Both follow other fields; neither is picked by hand.
    fields.ticket_size = ticketSizeFor(scopeLocationCount(reviewedScope))
    fields.tz_offset = timezoneVsIst(fields.country as string | null)
    reviewedScope.client = { name: String(fields.name), accountUrl: String(fields.account_url || ''), country: String(fields.country || ''), salesSpoc: String(fields.sales_spoc || '') }
    const originalWarnings = scopeWarnings(imported.scope)
    fields.cof_scope = { source: { ...imported.source, agreement }, scope: reviewedScope, warnings: [...new Set([...imported.warnings.filter(w => !originalWarnings.includes(w)), ...scopeWarnings(reviewedScope)])] }
    fields.scoped_steps = plan
    // Checked before creating the client so a bad phone number is fixed first.
    const text = (key: string) => { const value = formData.get(key); return typeof value === 'string' ? value : '' }
    const contact = text('spoc_name').trim() ? contactFields({ name: text('spoc_name'), department: text('spoc_department'), email: text('spoc_email'), phone: text('spoc_phone') }) : null
    const fromTrial = String(formData.get('from_trial') || '') || null
    const result = await supabase.rpc('create_implementation_with_cof_workflow', { client_fields: fields, from_trial: fromTrial, fallback_steps: PLAN_TEMPLATE })
    if (result.error?.code === 'PGRST202') throw new Error('Client creation needs the latest database migration. The database is out of date. Apply the latest migration.')
    const id = requireSaved<string>(result, 'create the client')
    // The client exists either way; if this fails, the client page offers to attach the file.
    try { await storeSignedCof(supabase, id, imported.source, file) } catch (error) { console.error(error instanceof Error ? error.message : error) }
    if (contact) {
      const { error } = await supabase.from('client_spocs').insert({ client_id: id, ...contact, sort_order: 1 })
      if (error) console.error('Client contact could not be saved:', error.message)
    }
    revalidatePath('/dashboard')
    revalidatePath('/trial')
    if (fromTrial) revalidatePath(`/trial/${fromTrial}`)
    return { id }
  } catch (error) { return actionError(error) }
}
