'use server'

import { revalidatePath } from 'next/cache'
import { actionError, databaseErrorDetail, requireMutation } from '@/lib/mutations'
import { parseSlackThread } from '@/lib/slack-thread'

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

/** Links an account to its Slack thread (or unlinks it with an empty link). Mentions in its notes go there, and replies there come back as notes. */
export async function setSlackThreadAction(kind: 'client' | 'trial', id: string, link: string): Promise<{ error?: string; url?: string | null }> {
  try {
    const { supabase } = await requireMutation()
    if (kind !== 'client' && kind !== 'trial') throw new Error('Unknown account type.')
    const thread = link.trim() ? parseSlackThread(link) : null
    if (link.trim() && !thread) throw new Error("That isn't a Slack message link. In Slack, hover over the thread's first message → ⋯ → Copy link.")
    const { error } = await supabase.rpc('set_slack_thread', { p_kind: kind, p_id: id, p_url: thread?.url ?? null })
    if (error) throw new Error(`Could not save the Slack thread. ${databaseErrorDetail(error)}`)
    revalidatePath(kind === 'client' ? `/clients/${id}` : `/trial/${id}`)
    return { url: thread?.url ?? null }
  } catch (error) { return actionError(error) }
}
