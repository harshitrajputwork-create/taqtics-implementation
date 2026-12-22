'use client'

import { useState } from 'react'
import type { CsmAccount } from '@/lib/csm'
import { portalLineOf } from '@/lib/csm-billing'
import type { CsmActions } from './types'
import { SaveRow, day, input, label, useSave } from './ui'

/** A portal URL the store-count job has counted: its latest count, and the accounts in the book linked to it. */
export type PortalOption = { key: string; cluster: string; tenant: string; functional: number; date: string; accounts: { id: string; name: string }[] }

/** Why the portal does or does not fill this account's monthly counts (the rule in portalLineOf). */
function fillNote(a: CsmAccount): string {
  if (!a.portals.length) return 'Link the account to its portal URL so its 1st and 15th counts fill themselves.'
  if (portalLineOf(a)) return 'The portal fills this account’s 1st and 15th counts. Typing your own number in Monthly counts overrides it.'
  if (a.status !== 'active') return 'Not filled from the portal while the account is not active.'
  if (a.portals.some(p => p.sharedWith.length)) return 'Not filled from the portal: the URL is shared with other accounts, so its number cannot be split. Monthly counts shows it next to each line.'
  const store = a.lines.filter(l => (l.billing_type ?? 'store') === 'store' && l.status !== 'churned')
  if (!store.length) return 'Not filled from the portal: the account has no per-store billing line.'
  if (store.length > 1) return 'Not filled from the portal: the account has several store lines (or lines with no billing type) and the portal gives one number. Monthly counts shows it next to each line.'
  if (store[0].billing_type !== 'store') return 'Not filled from the portal: set the billing line’s type to per store first.'
  return 'Not filled from the portal while its store line is on hold.'
}

export default function PortalLinks({ a, options, savePortalLinks, disabled }: { a: CsmAccount; options: PortalOption[]; savePortalLinks: CsmActions['savePortalLinks']; disabled: boolean }) {
  const [editing, setEditing] = useState(false)
  const current = a.portals.map(p => `${p.cluster}/${p.tenant}`)
  const [picked, setPicked] = useState<string[]>(current)
  const [query, setQuery] = useState('')
  const s = useSave()
  const byKey = new Map(options.map(o => [o.key, o]))
  const q = query.trim().toLowerCase()
  const shown = options.filter(o => !q || o.tenant.includes(q) || o.accounts.some(x => x.name.toLowerCase().includes(q)))
  const toggle = (key: string) => { setPicked(p => p.includes(key) ? p.filter(k => k !== key) : [...p, key]); s.setError('') }

  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-baseline gap-2">
        <p className={label}>Portal URLs</p>
        {!editing && <button type="button" onClick={() => { setPicked(current); setQuery(''); setEditing(true) }} disabled={disabled} className="ml-auto text-[11px] font-medium text-blue-700 hover:underline disabled:text-gray-400">{a.portals.length ? 'Change' : 'Link'}</button>}
      </div>
      {!editing ? <>
        {a.portals.length ? a.portals.map(p => {
          const o = byKey.get(`${p.cluster}/${p.tenant}`)
          return (
            <p key={`${p.cluster}/${p.tenant}`} className="text-gray-700">
              <b className="font-medium text-gray-900">{p.tenant}.taqtics.co</b> <span className="text-gray-500">{p.cluster}</span>
              {o && <span className="text-gray-600"> · {o.functional.toLocaleString('en-IN')} working stores on {day(o.date)}</span>}
              {p.sharedWith.length > 0 && <span className="block text-[11px] text-indigo-700">Also linked to {p.sharedWith.join(', ')}</span>}
            </p>
          )
        }) : <p className="text-gray-500">Not linked to a portal URL.</p>}
        <p className="text-[11px] text-gray-500">{fillNote(a)}</p>
      </> : (
        <form className="space-y-2 rounded-lg border border-gray-200 bg-white p-2.5" onSubmit={e => { e.preventDefault(); s.run(() => savePortalLinks({ accountId: a.id, keys: picked }), () => setEditing(false)) }}>
          {options.length ? <>
            <input aria-label="Search portal URLs" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search a URL or account" className={input} />
            <div className="max-h-56 overflow-y-auto space-y-0.5">
              {shown.map(o => {
                const others = o.accounts.filter(x => x.id !== a.id)
                return (
                  <label key={o.key} className="flex items-start gap-2 rounded-md px-1 py-1 hover:bg-gray-50">
                    <input type="checkbox" className="mt-0.5" checked={picked.includes(o.key)} disabled={disabled} onChange={() => toggle(o.key)} />
                    <span><b className="font-medium text-gray-900">{o.tenant}</b> <span className="text-gray-500">{o.cluster} · {o.functional.toLocaleString('en-IN')} stores</span>
                      {others.length > 0 && <span className="block text-[10px] text-indigo-700">Linked to {others.map(x => x.name).join(', ')}</span>}
                    </span>
                  </label>
                )
              })}
              {!shown.length && <p className="px-1 py-2 text-gray-400">No URL matches.</p>}
            </div>
          </> : <p className="text-gray-500">Portal URLs appear here after the first fetch from the operations portal (Fetch now, or the 1st or 15th).</p>}
          <p className="text-[11px] text-gray-500">An account can have more than one URL (their counts are added up). A URL linked to several accounts is shown on each, but not split.</p>
          <SaveRow s={s} disabled={disabled} text="Save portal URLs" onCancel={() => setEditing(false)} />
        </form>
      )}
    </div>
  )
}
