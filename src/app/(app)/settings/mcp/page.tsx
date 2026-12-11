import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { getSessionUser } from '@/lib/supabase/server'
import { APP_URL } from '@/lib/email'
import McpTokens, { type TokenRow } from './McpTokens'

export const metadata = { title: 'Connect Claude' }

/** Personal tokens for the tracker's MCP server, so Claude can read the tracker and add notes as you. */
export default async function McpPage() {
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')
  const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (!me || !['admin', 'member'].includes(me.role)) redirect('/dashboard')
  const { data, error } = await supabase.from('mcp_tokens').select('id, name, token_hint, created_at, last_used_at, revoked_at').order('created_at', { ascending: false })

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        {me.role === 'admin' && <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700"><ArrowLeft className="w-4 h-4" aria-hidden="true" />Settings</Link>}
        <h1 className="mt-2 text-xl font-semibold text-gray-900">Connect Claude to the tracker</h1>
        <p className="mt-1 text-sm text-gray-600">Ask Claude about trials, accounts, live submissions and store counts, or have it add a note. It works as you, with your access. Treat a token like a password.</p>
      </div>
      {error && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">Tokens could not be loaded. If this is new, run the MCP tokens SQL in Supabase first.</p>}
      <McpTokens tokens={(data ?? []) as TokenRow[]} endpoint={`${APP_URL.replace(/\/$/, '')}/api/mcp`} />
    </div>
  )
}
