import 'server-only'
// Server-only: copies team notes to the linked HubSpot deal and removes the copy when a note is deleted.
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { createNote, deleteNote, getDeal, hubspotConfigured } from '@/lib/hubspot'
import { hubspotNoteBody, type NoteForHubspot } from '@/lib/hubspot-format'

export type AccountRef = { kind: 'client' | 'trial'; id: string }
type NoteRow = NoteForHubspot & { id: string; created_at: string }

const CLAIM_MS = 2 * 60_000
const BATCH = 20 // one run stays inside the function time limit; the next page open continues

export async function pushPendingNotes(account: AccountRef): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 }
  if (!hubspotConfigured()) return result
  const admin = createAdminClient()
  const table = account.kind === 'client' ? 'clients' : 'trial_accounts'
  const column = account.kind === 'client' ? 'client_id' : 'trial_account_id'
  const { data: acct } = await admin.from(table).select('hubspot_deal_id').eq('id', account.id).maybeSingle()
  const dealId = (acct as { hubspot_deal_id: string | null } | null)?.hubspot_deal_id
  if (!dealId) return result

  const stale = () => `hubspot_sending_at.is.null,hubspot_sending_at.lt.${new Date(Date.now() - CLAIM_MS).toISOString()}`
  const { data: notes, error } = await admin.from('client_notes')
    .select('id, content, note_team, note_kind, is_blocker, spoke_with, deadline, author_name, image_paths, created_at')
    .eq(column, account.id).eq('is_personal', false).is('hubspot_note_id', null).or(stale()).order('created_at', { ascending: true }).limit(BATCH)
  if (error || !notes?.length) return result

  let companyIds: string[]
  try { companyIds = (await getDeal(dealId)).companyIds } catch { return { sent: 0, failed: notes.length } }

  for (const note of notes as NoteRow[]) {
    try {
      // The claim is what stops two concurrent pushes from sending the same note twice.
      const { data: claimed } = await admin.from('client_notes').update({ hubspot_sending_at: new Date().toISOString() })
        .eq('id', note.id).is('hubspot_note_id', null).or(stale()).select('id')
      if (!claimed?.length) continue
      const hubspotId = await createNote({ dealId, companyIds, body: hubspotNoteBody(note), at: new Date(note.created_at).toISOString() })
      const { data: saved, error: saveError } = await admin.from('client_notes').update({ hubspot_note_id: hubspotId, hubspot_sending_at: null }).eq('id', note.id).select('id')
      if (saveError) throw saveError
      if (!saved?.length) { await deleteNote(hubspotId).catch(() => {}); continue } // note was deleted mid-push: remove the copy we just made
      result.sent++
    } catch { result.failed++ } // the claim expires and a later page view or note retries it
  }
  return result
}

/** True when nothing is left in HubSpot for this note. */
export async function deleteHubspotNoteCopy(hubspotNoteId: string | null): Promise<boolean> {
  if (!hubspotNoteId) return true
  if (!hubspotConfigured()) return false
  try { await deleteNote(hubspotNoteId); return true } catch { return false }
}

/** A converted client takes its trial's HubSpot deal. Returns the trial (for sibling checks) and the deal id when one was inherited. */
export async function inheritTrialDeal(supabase: Pick<SupabaseClient, 'from' | 'rpc'>, clientId: string): Promise<{ trialId: string | null; dealId: string | null }> {
  const { data } = await supabase.from('trial_accounts').select('id, hubspot_deal_id').eq('converted_client_id', clientId)
  const trials = (data ?? []) as { id: string; hubspot_deal_id: string | null }[]
  const dealId = trials.find(t => t.hubspot_deal_id)?.hubspot_deal_id ?? null
  if (dealId) {
    const { error } = await supabase.rpc('set_hubspot_deal', { p_kind: 'client', p_id: clientId, p_deal_id: dealId })
    if (error) throw new Error(`Could not save the HubSpot link. ${error.message}`)
  }
  return { trialId: trials[0]?.id ?? null, dealId }
}
