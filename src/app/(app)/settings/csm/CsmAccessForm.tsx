'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveCsmAccessAction } from './actions'

type Person = { id: string; name: string; email: string; role: string }

export default function CsmAccessForm({ onlyListed, picked, people, me, updated }: { onlyListed: boolean; picked: string[]; people: Person[]; me: string; updated: { by: string; at: string } | null }) {
  const router = useRouter()
  const [only, setOnly] = useState(onlyListed)
  const [ids, setIds] = useState(() => new Set(picked))
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()
  const shown = useMemo(() => people.filter(p => !q.trim() || `${p.name} ${p.email}`.toLowerCase().includes(q.trim().toLowerCase())), [people, q])
  const changed = only !== onlyListed || ids.size !== picked.length || picked.some(id => !ids.has(id))
  const toggle = (id: string, on: boolean) => { setSaved(false); setIds(prev => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next }) }
  const save = () => {
    setError(''); setSaved(false)
    start(async () => {
      const res = await saveCsmAccessAction({ onlyListed: only, userIds: [...ids] })
      if (res.error) { setError(res.error); return }
      setSaved(true); router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      <fieldset className="bg-white border border-gray-200 rounded-xl p-4 space-y-2">
        <legend className="sr-only">Who can see the CSM workspace</legend>
        <label className="flex items-start gap-2 text-sm"><input type="radio" name="who" checked={!only} onChange={() => { setOnly(false); setSaved(false) }} className="mt-1" />
          <span><span className="font-medium text-gray-900">Everyone in the workspace</span><span className="block text-xs text-gray-500">Visitors can look but not change anything.</span></span></label>
        <label className="flex items-start gap-2 text-sm"><input type="radio" name="who" checked={only} onChange={() => { setOnly(true); setSaved(false) }} className="mt-1" />
          <span><span className="font-medium text-gray-900">Only the people picked below</span><span className="block text-xs text-gray-500">Everyone else won&apos;t see it in the menu or be able to open it, admins included.</span></span></label>
      </fieldset>

      <div className={`bg-white border border-gray-200 rounded-xl overflow-hidden ${only ? '' : 'opacity-60'}`}>
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-gray-100">
          <p className="text-sm font-semibold text-gray-900">People</p>
          <span className="text-xs text-gray-500">{ids.size} picked</span>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search people" className="ml-auto text-xs border border-gray-200 rounded-lg px-2 py-1.5 w-48" />
        </div>
        <ul className="max-h-[50vh] overflow-y-auto divide-y divide-gray-100">
          {shown.map(p => (
            <li key={p.id}><label className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-gray-50">
              <input type="checkbox" checked={ids.has(p.id)} onChange={e => toggle(p.id, e.target.checked)} disabled={!only} aria-label={`Let ${p.name} see the CSM workspace`} />
              <span className="font-medium text-gray-900">{p.name}{p.id === me ? ' (you)' : ''}</span>
              <span className="text-xs text-gray-500">{p.email}</span>
              <span className="ml-auto text-[11px] text-gray-500 capitalize">{p.role}</span>
            </label></li>
          ))}
          {!shown.length && <li className="px-4 py-3 text-xs text-gray-500">No one matches.</li>}
        </ul>
      </div>

      {only && !ids.has(me) && <p className="text-xs text-amber-800">You are not picked, so after saving you won&apos;t see the CSM workspace. You can still change this page.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={pending || !changed} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{pending ? 'Saving…' : 'Save'}</button>
        {saved && !error && <span className="text-xs text-emerald-700">Saved</span>}
        {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
        {updated && <span className="text-xs text-gray-500 ml-auto">Last changed by {updated.by} on {new Date(updated.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}</span>}
      </div>
    </div>
  )
}
