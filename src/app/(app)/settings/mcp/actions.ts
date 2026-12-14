'use server'

import { revalidatePath } from 'next/cache'
import { actionError, requireMutation } from '@/lib/mutations'
import { newMcpToken } from '@/lib/tracker-mcp'

/** Makes a personal MCP token. The token itself is returned once and never stored. */
export async function createMcpTokenAction(name: string): Promise<{ error?: string; token?: string }> {
  try {
    const { supabase } = await requireMutation('member')
    const label = name.trim().slice(0, 80) || 'Claude'
    const { token, hash, hint } = newMcpToken()
    const { error } = await supabase.from('mcp_tokens').insert({ name: label, token_hash: hash, token_hint: hint })
    if (error) throw new Error(error.code === '42P01' ? 'Run the MCP tokens SQL in Supabase first.' : 'Could not make the token. Try again.')
    revalidatePath('/settings/mcp')
    return { token }
  } catch (e) {
    return actionError(e)
  }
}

export async function revokeMcpTokenAction(id: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireMutation('member')
    const { error } = await supabase.from('mcp_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', id).is('revoked_at', null)
    if (error) throw new Error('Could not revoke the token. Try again.')
    revalidatePath('/settings/mcp')
    return {}
  } catch (e) {
    return actionError(e)
  }
}
