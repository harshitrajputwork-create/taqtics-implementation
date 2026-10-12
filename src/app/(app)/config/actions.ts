'use server'

import { revalidatePath } from 'next/cache'
import { requireMutation, requireSaved } from '@/lib/mutations'
import { requiredText, normalizedDayRange } from '@/lib/validation'

function refreshConfig() {
  revalidatePath('/settings')
  revalidatePath('/trial/settings')
  revalidatePath('/clients/new')
  revalidatePath('/clients/[id]', 'page')
  revalidatePath('/trial')
  revalidatePath('/trial/[id]', 'page')
}

export async function updateTemplateStepAction(id: string, stepName: string, dayRange: string, description: string) {
  const { supabase } = await requireMutation('admin')
  requireSaved(await supabase.from('step_templates').update({ step_name: requiredText(stepName, 'Step name', 200), ideated_day_range: normalizedDayRange(dayRange), description: description.trim(), updated_at: new Date().toISOString() }).eq('id', id).select('id').single(), 'save the plan step')
  refreshConfig()
}

export async function deleteTemplateStepAction(id: string) {
  const { supabase } = await requireMutation('admin')
  requireSaved(await supabase.from('step_templates').delete().eq('id', id).select('id').single(), 'delete the plan step')
  refreshConfig()
}

export async function addTemplateStepAction(stepName: string, dayRange: string, description: string) {
  const { supabase } = await requireMutation('admin')
  const { data: rows, error } = await supabase.from('step_templates').select('step_order').order('step_order', { ascending: false }).limit(1)
  if (error) throw new Error('Could not load the default plan. Refresh and try again.')
  requireSaved(await supabase.from('step_templates').insert({ step_name: requiredText(stepName, 'Step name', 200), ideated_day_range: normalizedDayRange(dayRange), description: description.trim(), step_order: (rows?.[0]?.step_order ?? 0) + 1 }).select('id').single(), 'add the plan step')
  refreshConfig()
}

export async function reorderTemplateStepsAction(ids: string[]) {
  const { supabase } = await requireMutation('admin')
  if (new Set(ids).size !== ids.length) throw new Error('Each plan step must appear once.')
  const { error } = await supabase.rpc('reorder_plan_templates', { ordered_ids: ids })
  if (error) throw new Error(error.code === 'PGRST202' ? 'Reordering needs the latest database migration. Ask an admin to update the database.' : `Could not reorder the plan. ${error.message}`)
  refreshConfig()
}

export async function addConfigOptionAction(configKey: string, label: string) {
  const { supabase } = await requireMutation('admin')
  if (!['sales_spoc', 'country', 'module', 'kam'].includes(configKey)) throw new Error('Choose a valid option group.')
  const { data: rows, error } = await supabase.from('config_options').select('sort_order').eq('config_key', configKey).order('sort_order', { ascending: false }).limit(1)
  if (error) throw new Error('Could not load the options. Refresh and try again.')
  requireSaved(await supabase.from('config_options').insert({ config_key: configKey, label: requiredText(label, 'Option label', 200), sort_order: (rows?.[0]?.sort_order ?? 0) + 1 }).select('id').single(), 'add the option')
  refreshConfig()
}

export async function updateConfigOptionAction(id: string, label: string) {
  const { supabase } = await requireMutation('admin')
  requireSaved(await supabase.from('config_options').update({ label: requiredText(label, 'Option label', 200) }).eq('id', id).select('id').single(), 'save the option')
  refreshConfig()
}

export async function deleteConfigOptionAction(id: string) {
  const { supabase } = await requireMutation('admin')
  requireSaved(await supabase.from('config_options').delete().eq('id', id).select('id').single(), 'delete the option')
  refreshConfig()
}
