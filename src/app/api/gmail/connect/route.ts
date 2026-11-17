import { NextResponse, type NextRequest } from 'next/server'
import { randomBytes } from 'node:crypto'
import { requireMutation } from '@/lib/mutations'
import { authUrl, gmailConfigured } from '@/lib/gmail'
import { APP_URL } from '@/lib/email'

const back = (path: string, reason: string) => {
  const u = new URL(path, APP_URL); u.searchParams.set('gmail', 'error'); u.searchParams.set('reason', reason)
  return NextResponse.redirect(u)
}

export async function GET(req: NextRequest) {
  // Only same-site paths: one leading slash, no backslash (browsers read "/\host" as "//host").
  const asked = req.nextUrl.searchParams.get('return') ?? ''
  const ret = asked.startsWith('/') && !asked.startsWith('//') && !asked.includes('\\') ? asked : '/settings'
  if (!gmailConfigured()) return back(ret, 'not_configured')
  let email: string
  try { email = (await requireMutation('member')).user.email ?? '' } catch { return back(ret, 'forbidden') }
  const state = randomBytes(24).toString('hex')
  const res = NextResponse.redirect(authUrl(state, email))
  res.cookies.set('gmail_oauth_state', `${state}.${encodeURIComponent(ret)}`, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/gmail', maxAge: 600,
  })
  return res
}
