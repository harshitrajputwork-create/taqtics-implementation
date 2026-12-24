'use server'

import { revalidatePath } from 'next/cache'
import { actionError, requireMutation, requireSaved } from '@/lib/mutations'
import { newLinkToken, parseNewLink, type NewLinkForm } from '@/lib/onboarding'

const TAKEN = 'This company already has an open link. Refresh to see it.'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export async function createLinkAction(form: NewLinkForm): Promise<{ error: string } | { id: string }> {
  try {
    const { supabase } = await requireMutation()
    if (typeof form?.company !== 'string' || typeof form.sentTo !== 'string' || !Array.isArray(form.modules)) throw new Error('Fill in the form again.')
    for (const id of [form.clientId, form.trialId]) if (id !== null && !UUID.test(id)) throw new Error('Pick the company again.')
    const row = parseNewLink(form)
    if ('error' in row) return row
    const saved = await supabase.from('onboarding_links').insert({ ...row, token: newLinkToken() }).select('id').single()
    if (saved.error?.code === '23505') throw new Error(TAKEN)
    const { id } = requireSaved<{ id: string }>(saved, 'create the link')
    revalidatePath('/onboarding')
    return { id }
  } catch (error) { return actionError(error) }
}

export async function setLinkClosedAction(id: string, closed: boolean): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation()
    const saved = await supabase.from('onboarding_links').update({ closed_at: closed ? new Date().toISOString() : null }).eq('id', id).select('id').single()
    if (saved.error?.code === '23505') throw new Error('This company already has another open link. Close that one first.')
    requireSaved(saved, closed ? 'close the link' : 'open the link again')
    revalidatePath('/onboarding')
    return {}
  } catch (error) { return actionError(error) }
}
