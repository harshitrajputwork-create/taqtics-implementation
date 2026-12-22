import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Who can see the CSM workspace. An admin chooses in Settings > CSM workspace: everyone in the workspace (the
 * default), or only the people picked. Matches private.can_see_csm() in the database. If the setting can't be
 * read (for example before its SQL is run) the workspace stays hidden.
 */
export function csmVisible(setting: { only_listed: boolean } | null, picked: boolean): boolean {
  if (!setting) return false
  return !setting.only_listed || picked
}

export async function canSeeCsmWorkspace(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const [setting, me] = await Promise.all([
    supabase.from('csm_settings').select('only_listed').eq('id', true).maybeSingle(),
    supabase.from('csm_members').select('user_id').eq('user_id', userId).maybeSingle(),
  ])
  if (setting.error || me.error) return false
  return csmVisible(setting.data, !!me.data)
}
