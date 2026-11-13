'use server'

import { revalidatePath } from 'next/cache'
import { actionError, databaseErrorDetail, requireMutation } from '@/lib/mutations'

/** Raises or clears the red scrum flag on a client or trial. Any member or admin can, whoever owns the account. */
export async function setAccountFlagAction(kind: 'client' | 'trial', id: string, flagged: boolean, note: string | null): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation()
    if (kind !== 'client' && kind !== 'trial') throw new Error('Unknown account type.')
    const text = note?.trim() || null
    if (text && text.length > 1000) throw new Error('Keep the flag comment under 1,000 characters.')
    const { error } = await supabase.rpc('set_account_flag', { p_kind: kind, p_id: id, p_flagged: flagged, p_note: text })
    if (error) throw new Error(`Could not save the flag. ${databaseErrorDetail(error)}`)
    if (kind === 'client') { revalidatePath('/dashboard'); revalidatePath(`/clients/${id}`) }
    else { revalidatePath('/trial'); revalidatePath(`/trial/${id}`) }
    return {}
  } catch (error) { return actionError(error) }
}
