import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { isLocalCofSandboxRequest } from '@/lib/local-cof-sandbox-gate'

export async function proxy(request: NextRequest) {
  // The local COF walkthrough uses its own PGlite database, not workspace sign-in; its layout re-checks this gate.
  if (isLocalCofSandboxRequest(request.nextUrl.pathname, request.headers.get('host'), request.headers.get('x-forwarded-host'))) {
    return NextResponse.next({ request })
  }
  // Taqtics webhooks have no sign-in; the route checks each account's key itself.
  if (request.nextUrl.pathname.startsWith('/api/webhooks/')) return NextResponse.next({ request })
  // Slack's events and the scheduled digest have no sign-in either; each route checks its own signature or key.
  if (request.nextUrl.pathname === '/api/slack/events' || request.nextUrl.pathname === '/api/cron/slack-digest') return NextResponse.next({ request })
  // The MCP endpoint signs in with its own personal access tokens.
  if (request.nextUrl.pathname === '/api/mcp') return NextResponse.next({ request })

  // A client's onboarding link needs no sign-in: its long random token is checked by the routes under /start.
  if (/^\/start(-app)?\//.test(request.nextUrl.pathname)) return NextResponse.next({ request })

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: { secure: process.env.NODE_ENV === 'production' },
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet: { name: string; value: string; options?: Record<string, unknown> }[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            supabaseResponse.cookies.set(name, value, options as any)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const publicPaths = ['/login', '/auth']
  const isPublic = publicPaths.some((p) => request.nextUrl.pathname === p || request.nextUrl.pathname.startsWith(`${p}/`))

  function redirectWithCookies(path: string) {
    const response = NextResponse.redirect(new URL(path, request.url))
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie))
    return response
  }

  if (!user && !isPublic) {
    return redirectWithCookies('/login')
  }

  if (user && request.nextUrl.pathname === '/login') {
    return redirectWithCookies('/dashboard')
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|manifest.json|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
