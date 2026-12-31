import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { safeReturnPath } from '@/lib/validation'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = safeReturnPath(searchParams.get('next'))

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`)
    }
    // Any Google account may sign in (20261231120000_open_sign_in); a "domain" error only comes from an older database.
    // Only a fixed code goes in the URL; the login page maps it to its own text.
    const reason = /restricted to Taqtics/i.test(error.message) ? 'domain' : 'auth_failed'
    return NextResponse.redirect(`${origin}/login?error=${reason}`)
  }

  return NextResponse.redirect(`${origin}/login?error=auth_failed`)
}
