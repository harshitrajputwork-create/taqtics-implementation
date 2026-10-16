import { createClient } from '@supabase/supabase-js'

/**
 * Service-role client for the few writes no signed-in user may make directly (storing
 * signed COF files). It bypasses row-level security, so callers check access first.
 * The key has no NEXT_PUBLIC_ prefix, so it never reaches the browser bundle.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) throw new Error('Signed COF storage is not configured. Set SUPABASE_SERVICE_ROLE_KEY on the server.')
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } })
}
