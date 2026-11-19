import { NextResponse, type NextRequest } from 'next/server'
import { requireMutation } from '@/lib/mutations'
import { GmailNoReadScope, GmailNoSendScope, connectionMatches, exchangeCode, gmailConfigured, unpackState } from '@/lib/gmail'
import { createAdminClient } from '@/lib/supabase/admin'
import { seal } from '@/lib/secret-box'
import { APP_URL } from '@/lib/email'

export async function GET(req: NextRequest) {
  const { state, ret } = unpackState(req.cookies.get('gmail_oauth_state')?.value)
  const done = (outcome: string) => {
    const u = new URL(ret, APP_URL)
    if (outcome === 'connected') u.searchParams.set('gmail', 'connected')
    else { u.searchParams.set('gmail', 'error'); u.searchParams.set('reason', outcome) }
    const res = NextResponse.redirect(u)
    res.cookies.delete({ name: 'gmail_oauth_state', path: '/api/gmail' })
    return res
  }

  if (!gmailConfigured()) return done('not_configured')
  if (!state || state !== req.nextUrl.searchParams.get('state')) return done('state')
  let user
  try { user = (await requireMutation('member')).user } catch { return done('forbidden') }
  const code = req.nextUrl.searchParams.get('code')
  if (req.nextUrl.searchParams.get('error') || !code) return done('denied')

  let google
  try { google = await exchangeCode(code) } catch (e) { return done(e instanceof GmailNoSendScope ? 'no_send_scope' : e instanceof GmailNoReadScope ? 'no_read_scope' : 'failed') }
  if (!connectionMatches(google.email, user.email ?? '')) return done('mismatch')

  const { error } = await createAdminClient().from('gmail_connections').upsert({
    user_id: user.id, google_email: google.email.toLowerCase(), refresh_token_sealed: seal(google.refreshToken, process.env.GMAIL_TOKEN_KEY!), scopes: google.scopes, connected_at: new Date().toISOString(),
  })
  return done(error ? 'failed' : 'connected')
}
