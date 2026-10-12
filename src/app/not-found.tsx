import Link from 'next/link'
import { SearchX } from 'lucide-react'

export default function NotFound() {
  return <section className="p-8 sm:p-12 max-w-xl mx-auto">
    <SearchX className="w-8 h-8 text-slate-400 mb-4" aria-hidden="true" />
    <h1 className="text-xl font-semibold text-slate-900">Page not found</h1>
    <p className="mt-2 text-sm text-slate-600">This page may have moved, or the account may no longer be available.</p>
    <Link href="/dashboard" className="inline-flex mt-6 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white">Back to overview</Link>
  </section>
}
