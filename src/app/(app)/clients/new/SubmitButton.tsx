'use client'

import { useContext } from 'react'
import { ClientCreatePending } from './ClientCreateForm'
import { Loader2, Plus } from 'lucide-react'
import Link from 'next/link'
import DotLoader from '@/components/DotLoader'

export default function SubmitButton() {
  const pending = useContext(ClientCreatePending)

  return (
    <>
      <button
        type="submit"
        disabled={pending}
        className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors text-sm font-semibold disabled:opacity-70 disabled:cursor-not-allowed"
      >
        {pending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
        {pending ? 'Creating client…' : 'Create client & open plan'}
      </button>
      {!pending && (
        <Link
          href="/dashboard"
          className="px-6 py-2.5 border border-gray-300 text-gray-700 rounded-xl hover:bg-gray-50 transition-colors text-sm font-medium"
        >
          Cancel
        </Link>
      )}
      {pending && (
        <DotLoader size={36} layout="inline" label="Setting up the onboarding plan…" />
      )}
    </>
  )
}
