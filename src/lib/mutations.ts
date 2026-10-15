import { getSessionUser } from '@/lib/supabase/server'
import type { Role } from '@/lib/types'

export type MutationSession = Awaited<ReturnType<typeof requireMutation>>

/** Every write authenticates on the server and fails closed when access is missing. */
export async function requireMutation(access: 'member' | 'admin' | 'personal' = 'member') {
  if (process.env.DEV_BYPASS === 'true' && process.env.NODE_ENV !== 'production') {
    throw new Error('This preview uses sample data. Connect the database to save changes.')
  }
  const { supabase, user } = await getSessionUser()
  if (!user) throw new Error('Your session has ended. Sign in again to save changes.')
  const { data, error } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (error || !data || !['admin', 'member', 'visitor'].includes(data.role)) {
    throw new Error('Your account does not have workspace access.')
  }
  const role = data.role as Role
  if (access === 'admin' && role !== 'admin') throw new Error('Only admins can make this change.')
  if (access === 'member' && role === 'visitor') throw new Error('Visitors have read-only access.')
  return { supabase, user, role }
}

export async function requireClientOwner(session: MutationSession, clientId: string) {
  const { data, error } = await session.supabase.from('clients').select('id, owner_id').eq('id', clientId).single()
  if (error || !data) throw new Error('This client could not be found. Refresh and try again.')
  if (session.role !== 'admin' && data.owner_id !== session.user.id) {
    throw new Error('Only the client owner or an admin can make this change.')
  }
}

export async function requireEligibleOwner(session: MutationSession, ownerId: string) {
  const { data, error } = await session.supabase.from('profiles').select('role').eq('id', ownerId).single()
  if (error || !data || !['admin', 'member'].includes(data.role)) throw new Error('Choose a member or admin as the owner.')
}

/** Our SQL functions raise P0001 with messages written for users; other database text stays in the server log. */
export function databaseErrorDetail(error: { code?: string; message: string }): string {
  if (error.code === 'P0001') return error.message
  console.error(error.message)
  return error.code === '23505' ? 'That already exists.' : 'Try again.'
}

/** PostgREST can successfully update zero rows when RLS prevents a write. */
export function requireSaved<T = Record<string, unknown>>(result: { data: unknown; error: { code?: string; message: string } | null }, label: string): T {
  if (result.error) throw new Error(`Could not ${label}. ${databaseErrorDetail(result.error)}`)
  if (result.data == null || (Array.isArray(result.data) && result.data.length === 0)) {
    throw new Error(`Could not ${label}. The record is unavailable or you no longer have access.`)
  }
  return result.data as T
}

/** Records a client Activity entry. A failed insert is logged and does not fail the change. */
/** Runs after the change has saved, so it never fails the action. */
export async function logAction(session: MutationSession, clientId: string, action: string, detail?: string) {
  try {
    const { data: p } = await session.supabase.from('profiles').select('full_name').eq('id', session.user.id).single()
    const { error } = await session.supabase.from('activity_log').insert({
      client_id: clientId, user_id: session.user.id, user_name: p?.full_name ?? 'Unknown', action, detail: detail ?? null,
    })
    if (error) console.error('Activity log could not be saved:', error.message)
  } catch (error) {
    console.error('Activity log could not be saved:', error instanceof Error ? error.message : error)
  }
}

export function actionError(error: unknown): { error: string } {
  return { error: error instanceof Error ? error.message : 'The change could not be saved. Try again.' }
}
