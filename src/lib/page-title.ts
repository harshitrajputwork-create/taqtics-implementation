import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'

/** Tab title from a client's or trial's name. Row-level security decides what the viewer can read. */
export async function recordTitle(table: 'clients' | 'trial_accounts', id: string, suffix?: string): Promise<Metadata> {
  const supabase = await createClient()
  const { data } = await supabase.from(table).select('name').eq('id', id).maybeSingle()
  const name = (data as { name?: string } | null)?.name ?? (table === 'clients' ? 'Client' : 'Trial')
  return { title: suffix ? `${name} · ${suffix}` : name }
}
