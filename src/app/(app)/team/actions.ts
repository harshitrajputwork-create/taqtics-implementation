'use server'

import { revalidatePath } from 'next/cache'
import { requireMutation, requireSaved, actionError } from '@/lib/mutations'
import type { Role } from '@/lib/types'

function validRole(role: Role) {
  if (!['admin', 'member', 'visitor'].includes(role)) throw new Error('Choose a valid role.')
}

export async function inviteUserAction(email: string, role: Role): Promise<{ error?: string; ok?: boolean }> {
  try {
    const { supabase, user } = await requireMutation('admin')
    validRole(role)
    const trimmed = email.trim().toLowerCase()
    if (!/^[^\s@]+@taqtics\.co$/.test(trimmed)) throw new Error('Enter a valid @taqtics.co email address.')
    const { data: existing, error } = await supabase.from('profiles').select('id').ilike('email', trimmed).maybeSingle()
    if (error) throw new Error('Could not check team membership. Try again.')
    if (existing) throw new Error('This person is already a member. Change their role in the members list.')
    requireSaved(await supabase.from('invitations').upsert({ email: trimmed, role, invited_by: user.id, accepted: false }, { onConflict: 'email' }).select('id').single(), 'pre-assign the role')
    revalidatePath('/settings')
    revalidatePath('/trial/settings')
    return { ok: true }
  } catch (error) { return actionError(error) }
}

export async function updateUserRoleAction(profileId: string, role: Role): Promise<{ error?: string; ok?: boolean }> {
  try {
    const { supabase, user } = await requireMutation('admin')
    validRole(role)
    if (profileId === user.id && role !== 'admin') throw new Error('Ask another admin to change your role.')
    requireSaved(await supabase.from('profiles').update({ role }).eq('id', profileId).select('id').single(), 'change the member role')
    revalidatePath('/settings')
    revalidatePath('/trial/settings')
    return { ok: true }
  } catch (error) { return actionError(error) }
}

export async function removeMemberAction(profileId: string): Promise<{ error?: string }> {
  try {
    const { supabase, user } = await requireMutation('admin')
    if (profileId === user.id) throw new Error("You can't remove yourself.")
    requireSaved(await supabase.from('profiles').delete().eq('id', profileId).select('id').single(), 'remove the member')
    revalidatePath('/settings')
    revalidatePath('/trial/settings')
    return {}
  } catch (error) { return actionError(error) }
}

export async function revokeInvitationAction(invitationId: string): Promise<{ error?: string; ok?: boolean }> {
  try {
    const { supabase } = await requireMutation('admin')
    requireSaved(await supabase.from('invitations').delete().eq('id', invitationId).select('id').single(), 'remove the pre-assigned role')
    revalidatePath('/settings')
    revalidatePath('/trial/settings')
    return { ok: true }
  } catch (error) { return actionError(error) }
}
