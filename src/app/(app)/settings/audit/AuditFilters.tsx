'use client'

import { useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Loader2, Search, X } from 'lucide-react'
import Select from '@/components/ui/Select'
import DateInput from '@/components/ui/DateInput'
import { AUDIT_ACTIONS, AUDIT_AREAS } from './audit-labels'

const field = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white'

/** Filters live in the URL so a filtered view can be shared or refreshed. */
export default function AuditFilters({ counts, people }: { counts: Record<string, number>; people: { id: string; name: string }[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [pending, start] = useTransition()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const action = params.get('action') ?? ''

  function apply(patch: Record<string, string>) {
    const next = new URLSearchParams(params.toString())
    for (const [key, value] of Object.entries(patch)) value ? next.set(key, value) : next.delete(key)
    next.delete('page')
    start(() => router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false }))
  }

  const hasFilters = ['action', 'area', 'who', 'from', 'to', 'q'].some(key => params.get(key))
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Activity type" className="flex flex-wrap gap-2">
        {[{ id: '', label: 'All activity' }, ...AUDIT_ACTIONS].map(option => {
          const selected = action === option.id
          return <button key={option.id || 'all'} type="button" aria-pressed={selected} onClick={() => apply({ action: option.id })}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${selected ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'}`}>
            {option.label}
            <span className={`rounded-full px-1.5 text-xs ${selected ? 'bg-white/20' : 'bg-gray-100 text-gray-500'}`}>{(option.id ? counts[option.id] : counts.all) ?? 0}</span>
          </button>
        })}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
        <form role="search" onSubmit={(event) => { event.preventDefault(); apply({ q: query.trim() }) }} className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} onBlur={() => { if (query.trim() !== (params.get('q') ?? '')) apply({ q: query.trim() }) }} placeholder="Search client or record…" aria-label="Search the audit log" className={`${field} pl-9`} />
        </form>
        <Select aria-label="Area" value={params.get('area') ?? ''} onChange={(event) => apply({ area: event.target.value })} className={field}>
          <option value="">All areas</option>
          {AUDIT_AREAS.map(area => <option key={area.id} value={area.id}>{area.label}</option>)}
        </Select>
        <Select aria-label="Person" value={params.get('who') ?? ''} onChange={(event) => apply({ who: event.target.value })} className={field}>
          <option value="">Everyone</option>
          {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </Select>
        <DateInput aria-label="From" placeholder="From date" value={params.get('from') ?? ''} max={params.get('to') ?? undefined} onChange={(event) => apply({ from: event.target.value })} className={field} />
        <DateInput aria-label="To" placeholder="To date" value={params.get('to') ?? ''} min={params.get('from') ?? undefined} onChange={(event) => apply({ to: event.target.value })} className={field} />
      </div>
      <div className="flex min-h-5 items-center gap-3 text-xs text-gray-500">
        {pending && <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Updating…</span>}
        {hasFilters && !pending && <button type="button" onClick={() => { setQuery(''); start(() => router.replace(pathname, { scroll: false })) }} className="inline-flex items-center gap-1 text-blue-600 hover:underline"><X className="h-3.5 w-3.5" aria-hidden="true" />Clear filters</button>}
      </div>
    </div>
  )
}
