// An account can't be handed over to Customer Success until its go-live date is logged: the
// account's own date, or every phase's date on a phased account. Billing starts from go-live, so a
// handover without one would close an account finance can't bill.
import type { SupabaseClient } from '@supabase/supabase-js'

/** Why the account can't be handed over yet, or null when its go-live date is logged. */
export async function handoverBlockedReason(db: SupabaseClient, clientId: string): Promise<string | null> {
  const { data: phases, error } = await db.from('client_phases').select('name, go_live_date').eq('client_id', clientId).order('position')
  if (error) throw new Error('Could not check the go-live date. Try again.')
  if (phases?.length) {
    const missing = phases.filter(p => !p.go_live_date).map(p => p.name || 'a phase')
    return missing.length ? `Log the go-live date of ${missing.join(', ')} before handing over.` : null
  }
  const { data: rollout, error: rolloutError } = await db.from('rollout_confirmations').select('confirmed_date').eq('client_id', clientId).maybeSingle()
  if (rolloutError) throw new Error('Could not check the go-live date. Try again.')
  return rollout?.confirmed_date ? null : 'Log the go-live date (Go-live card on the account) before handing over.'
}
