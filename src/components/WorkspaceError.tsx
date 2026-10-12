'use client'

import Link from 'next/link'
import { CircleAlert, RotateCw } from 'lucide-react'

export default function WorkspaceError({ retry }: { retry: () => void }) {
  return <section className="p-8 sm:p-12 max-w-xl mx-auto" role="alert">
    <CircleAlert className="w-8 h-8 text-amber-600 mb-4" aria-hidden="true" />
    <h1 className="text-xl font-semibold text-slate-900">This page couldn’t load</h1>
    <p className="text-sm text-slate-600 mt-2">Try again. If it still won’t load, check your connection or contact your workspace admin.</p>
    <div className="flex flex-wrap gap-4 items-center mt-6">
      <button onClick={retry} className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 bg-blue-600 text-white text-sm font-medium"><RotateCw className="w-4 h-4" />Try again</button>
      <Link href="/dashboard" className="text-sm text-blue-700">Back to overview</Link>
    </div>
  </section>
}
