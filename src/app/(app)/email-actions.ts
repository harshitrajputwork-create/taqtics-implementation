'use server'

import { getSessionUser } from '@/lib/supabase/server'
import { requireMutation } from '@/lib/mutations'
import { createAdminClient } from '@/lib/supabase/admin'
import { gmailConfigured } from '@/lib/gmail'
import { open } from '@/lib/secret-box'
import type { GmailStatus } from '@/lib/types'

export async function gmailStatusAction(): Promise<GmailStatus> {
  const configured = gmailConfigured()
  const { user } = await getSessionUser()
  if (!configured || !user) return { configured, connected: false, email: null }
  const { data } = await createAdminClient().from('gmail_connections').select('google_email').eq('user_id', user.id).maybeSingle()
  return { configured, connected: !!data, email: data?.google_email ?? null }
}

export async function disconnectGmailAction(): Promise<{ error?: string }> {
  try {
    const { user } = await requireMutation('member')
    const db = createAdminClient()
    const { data } = await db.from('gmail_connections').select('refresh_token_sealed').eq('user_id', user.id).maybeSingle()
    if (!data) return {}
    const { error } = await db.from('gmail_connections').delete().eq('user_id', user.id)
    if (error) return { error: 'Could not disconnect Gmail. Try again.' }
    // Revoking is best effort: the connection is already gone here either way.
    try {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: open(data.refresh_token_sealed, process.env.GMAIL_TOKEN_KEY!) }),
      })
    } catch { /* ignore */ }
    return {}
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not disconnect Gmail. Try again.' }
  }
}
