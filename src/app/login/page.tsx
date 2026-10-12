'use client'

import { actionErrorMessage } from '@/lib/action-error'

export const dynamic = 'force-dynamic'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { LogIn } from 'lucide-react'
import { ImplementationIcon } from '@/components/icons'

const IS_DEV = process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_DEV_BYPASS === 'true'

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  )
}

function LoginForm() {
  const [loading, setLoading] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)
  const supabase = createClient()
  const searchParams = useSearchParams()
  const error = searchParams.get('error')
  const errorMessage = error === 'auth_failed'
    ? 'Sign-in failed — please try again.'
    : error

  async function signInWithGoogle() {
    if (loading) return
    setSignInError(null)
    setLoading(true)
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      })
      if (error) throw error
    } catch (error) {
      setSignInError(actionErrorMessage(error, 'Could not start sign-in. Try again.'))
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl p-10 w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="w-14 h-14 bg-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <ImplementationIcon className="w-8 h-8 text-white" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-semibold text-gray-900">Implementation Tracker</h1>
          <p className="text-gray-500 mt-1.5 text-sm">
            Taqtics internal tool · Sign in to continue
          </p>
        </div>

        {(signInError || errorMessage) && (
          <div role="alert" className="mb-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
            {signInError || errorMessage}
          </div>
        )}

        {/* Dev bypass button — only shown locally */}
        {IS_DEV && (
          <a
            href="/dashboard"
            className="w-full flex items-center justify-center gap-2 px-5 py-3.5 bg-gray-900 text-white rounded-xl hover:bg-gray-700 transition-all font-medium text-sm mb-3"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            Dev Login (Harshit Rajput · Admin)
          </a>
        )}

        {/* Sign in button */}
        <button
          onClick={signInWithGoogle}
          disabled={loading}
          className="w-full flex items-center justify-center gap-3 px-5 py-3.5 border border-gray-300 rounded-xl hover:bg-gray-50 hover:border-gray-400 transition-all disabled:opacity-50 disabled:cursor-not-allowed font-medium text-gray-700 text-sm"
        >
          <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          {loading ? 'Redirecting to Google…' : 'Continue with Google'}
        </button>

        <p className="text-center text-xs text-gray-400 mt-6">
          Access is restricted to Taqtics team members
        </p>
      </div>
    </div>
  )
}
