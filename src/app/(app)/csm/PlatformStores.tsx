'use client'

import { useState } from 'react'
import type { CsmAccount } from '@/lib/csm'
import { readStoreStatusCsv, tenantOfUrl, type ParsedStoreStatus } from '@/lib/csm-platform'
import type { CsmActions } from './types'
import { day, label, primaryButton, secondaryButton, useSave } from './ui'

/**
 * Stores on the live platform, from the operations portal: Tenant statistics → the download button on the
 * account's row. The file is read in this browser; only daily totals are saved (no store names).
 */
export function PlatformStores({ a, actions, disabled }: { a: CsmAccount; actions: CsmActions; disabled: boolean }) {
  const [file, setFile] = useState<{ name: string; parsed: ParsedStoreStatus } | null>(null)
  const [readError, setReadError] = useState('')
  const s = useSave()
  const days = a.platformDays
  const latest = days.at(-1)
  const since = latest ? days.filter(d => d.day > shift(latest.day, -30)) : []
  const tenant = tenantOfUrl(a.linked?.accountUrl)

  async function pick(f: File | undefined) {
    setFile(null); setReadError(''); s.setError('')
    if (!f) return
    if (f.size > 25 * 1024 * 1024) { setReadError('The file is larger than 25 MB.'); return }
    const parsed = readStoreStatusCsv(await f.text(), f.name)
    if ('error' in parsed) { setReadError(parsed.error); return }
    setFile({ name: f.name, parsed })
  }
  const p = file?.parsed
  const last = p?.days.at(-1)
  const mismatch = p?.tenant && tenant && p.tenant !== tenant

  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-baseline gap-2"><p className={label}>Stores on the platform</p><span className="text-[11px] text-gray-500">From the operations portal</span></div>
      {latest ? (
        <div className="space-y-0.5">
          <p className="text-gray-700">On {day(latest.day)}: <b className="font-medium text-gray-900">{latest.functional}</b> functional · <b className="font-medium text-gray-900">{latest.non_functional}</b> non-functional</p>
          <p className="text-gray-700">Last 30 days: <b className="font-medium text-gray-900">{since.reduce((n, d) => n + d.added, 0)}</b> added · <b className="font-medium text-gray-900">{since.reduce((n, d) => n + d.removed, 0)}</b> removed</p>
          <p className="text-[11px] text-gray-500">{days.length} days, {day(days[0].day)} to {day(latest.day)}{latest.file_name ? ` · from ${latest.file_name}` : ''}</p>
        </div>
      ) : <p className="text-gray-500">Not uploaded yet.</p>}
      <label className="block text-[11px] text-gray-600">Upload the store status file (Tenant statistics → download)
        <input type="file" accept=".csv,text/csv" disabled={disabled} onChange={e => pick(e.target.files?.[0])} className="mt-1 block w-full text-[11px]" />
      </label>
      {readError && <p role="alert" className="text-[11px] text-red-700">{readError}</p>}
      {p && last && (
        <div className="space-y-1.5 rounded-lg border border-gray-200 bg-gray-50 p-2">
          <p className="text-gray-800">{file.name}: {p.stores} stores, {p.days.length} days ({day(p.from)} to {day(p.to)}). On {day(last.day)}: {last.functional} functional, {last.non_functional} non-functional.</p>
          {mismatch && <p className="text-[11px] text-amber-800">This file is for &quot;{p.tenant}&quot;, but the account&apos;s Taqtics address is &quot;{tenant}&quot;. Check it is the right account before saving.</p>}
          <div className="flex items-center gap-2">
            <button type="button" disabled={disabled || s.pending} onClick={() => s.run(() => actions.savePlatformDays({ accountId: a.id, fileName: file.name, days: p.days }), () => setFile(null))} className={primaryButton}>{s.pending ? 'Saving…' : `Save ${p.days.length} days`}</button>
            <button type="button" onClick={() => setFile(null)} className={secondaryButton}>Cancel</button>
            {s.error && <span role="alert" className="text-[11px] text-red-700">{s.error}</span>}
          </div>
          <p className="text-[10px] text-gray-500">Days already saved are replaced. Only the totals for each day are saved, not store names.</p>
        </div>
      )}
      {s.saved && !file && <p className="text-[11px] text-emerald-700">Saved</p>}
    </div>
  )
}

function shift(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
