'use server'

import { revalidatePath } from 'next/cache'
import { requireMutation, requireSaved, actionError } from '@/lib/mutations'
import { requiredText, dateOnly } from '@/lib/validation'
import type { TaskPriority, PlannerTask } from '@/lib/types'

type TaskFields = { team?: string | null; person?: string | null; clientId?: string | null; trialAccountId?: string | null; accountName?: string | null; task?: string; priority?: TaskPriority; deadline?: string | null }

function taskPayload(fields: TaskFields) {
  if (fields.clientId && fields.trialAccountId) throw new Error('Link a task to one client or trial account.')
  const payload: Record<string, unknown> = {}
  if (fields.team !== undefined) payload.team = fields.team?.trim() || null
  if (fields.person !== undefined) payload.person = fields.person?.trim() || null
  if (fields.clientId !== undefined) payload.client_id = fields.clientId || null
  if (fields.trialAccountId !== undefined) payload.trial_account_id = fields.trialAccountId || null
  if (fields.accountName !== undefined) payload.account_name = fields.accountName?.trim() || null
  if (fields.task !== undefined) payload.task = requiredText(fields.task, 'Task')
  if (fields.priority !== undefined) {
    if (!['Low', 'Medium', 'High', 'Urgent'].includes(fields.priority)) throw new Error('Choose a valid priority.')
    payload.priority = fields.priority
  }
  if (fields.deadline !== undefined) payload.deadline = dateOnly(fields.deadline, 'Due date')
  return payload
}

export async function addPlannerTaskAction(fields: TaskFields & { task: string; priority: TaskPriority }): Promise<{ error?: string; task?: PlannerTask }> {
  try {
    const { supabase, user } = await requireMutation('personal')
    const task = requireSaved<PlannerTask>(await supabase.from('planner_tasks').insert({ ...taskPayload(fields), task: requiredText(fields.task, 'Task'), user_id: user.id }).select('*').single(), 'add the task')
    revalidatePath('/planner')
    return { task }
  } catch (error) { return actionError(error) }
}

export async function updatePlannerTaskAction(taskId: string, fields: TaskFields): Promise<{ error?: string }> {
  try {
    const { supabase, user } = await requireMutation('personal')
    requireSaved(await supabase.from('planner_tasks').update(taskPayload(fields)).eq('id', taskId).eq('user_id', user.id).select('id').single(), 'save the task')
    revalidatePath('/planner')
    return {}
  } catch (error) { return actionError(error) }
}

export async function togglePlannerTaskAction(taskId: string, done: boolean) {
  const { supabase, user } = await requireMutation('personal')
  requireSaved(await supabase.from('planner_tasks').update({ status: done ? 'done' : 'open' }).eq('id', taskId).eq('user_id', user.id).select('id').single(), 'update the task status')
  revalidatePath('/planner')
}

export async function deletePlannerTaskAction(taskId: string) {
  const { supabase, user } = await requireMutation('personal')
  requireSaved(await supabase.from('planner_tasks').delete().eq('id', taskId).eq('user_id', user.id).select('id').single(), 'delete the task')
  revalidatePath('/planner')
}
