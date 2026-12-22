'use server'

import { revalidatePath } from 'next/cache'
import { requireMutation, requireSaved, actionError } from '@/lib/mutations'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Admins choose who sees the CSM workspace: everyone, or only the people picked. */
export async function saveCsmAccessAction(input: { onlyListed: boolean; userIds: string[] }): Promise<{ error?: string }> {
  try {
    const session = await requireMutation('admin')
    if (typeof input?.onlyListed !== 'boolean' || !Array.isArray(input.userIds) || input.userIds.length > 500 || !input.userIds.every(id => typeof id === 'string' && UUID.test(id))) {
      throw new Error('Choose who can see the workspace.')
    }
    const ids = [...new Set(input.userIds)]
    if (input.onlyListed && !ids.length) throw new Error('Pick at least one person, or choose Everyone.')
    const { supabase } = session
    const [{ data: me }, { data: people, error: peopleError }, { data: current, error: currentError }] = await Promise.all([
      supabase.from('profiles').select('full_name').eq('id', session.user.id).single(),
      ids.length ? supabase.from('profiles').select('id').in('id', ids) : Promise.resolve({ data: [] as { id: string }[], error: null }),
      supabase.from('csm_members').select('user_id'),
    ])
    if (peopleError || currentError) throw new Error('Could not read the team. Has the CSM workspace SQL been run?')
    if ((people ?? []).length !== ids.length) throw new Error('Someone picked is no longer in the workspace. Refresh and try again.')
    const by = me?.full_name?.trim() || 'Admin'
    // The list is kept even when Everyone is chosen, so switching back keeps the picks.
    const remove = (current ?? []).map(r => r.user_id).filter(id => !ids.includes(id))
    const add = ids.filter(id => !(current ?? []).some(r => r.user_id === id))
    if (add.length) {
      const { error } = await supabase.from('csm_members').insert(add.map(user_id => ({ user_id, added_by_name: by })))
      if (error) throw new Error('Could not save the people picked.')
    }
    if (remove.length) {
      const { error } = await supabase.from('csm_members').delete().in('user_id', remove)
      if (error) throw new Error('Could not save the people picked.')
    }
    requireSaved(await supabase.from('csm_settings').update({ only_listed: input.onlyListed, updated_by_name: by, updated_at: new Date().toISOString() }).eq('id', true).select('id'), 'save who can see the workspace')
    revalidatePath('/', 'layout')
    return {}
  } catch (error) {
    return actionError(error)
  }
}
