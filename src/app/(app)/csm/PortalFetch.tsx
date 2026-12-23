'use client'

import { useState, useTransition } from 'react'
import { RefreshCw } from 'lucide-react'
import type { CsmActions } from './types'
import { day, secondaryButton } from './ui'

/**
 * "Fetch now": starts the store-count job on any day, not only the 1st and 15th. It records today's portal
 * counts (they appear in Store counts to finance under today's date) and fills Monthly counts; it never
 * emails finance. The job takes a few minutes, so the page says when to refresh.
 */
export default function PortalFetch({ latest, canFetch, fetchNow, disabled }: { latest: string | null; canFetch: boolean; fetchNow: CsmActions['fetchPortalNow']; disabled: boolean }) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const run = () => start(async () => {
    const res = await fetchNow()
    setMessage(res.error ? { ok: false, text: res.error } : { ok: true, text: 'Fetching from the portal. It takes about 5 minutes; refresh this page after that.' })
  })
  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
      <span>Latest portal count: <span className="font-medium text-gray-900">{latest ? day(latest) : 'none yet'}</span></span>
      <button type="button" onClick={run} disabled={disabled || pending || !canFetch} title={canFetch ? 'Read every account’s store count from the operations portal now' : 'Not set up yet: the owner adds GITHUB_DISPATCH_TOKEN to the app settings once'}
        className={`${secondaryButton} inline-flex items-center gap-1.5`}>
        <RefreshCw className={`h-3.5 w-3.5 ${pending ? 'animate-spin' : ''}`} />{pending ? 'Starting…' : 'Fetch now'}
      </button>
      {!canFetch && <span className="text-gray-500">Fetch now is not set up yet. The automatic fetch still runs on the 1st and 15th.</span>}
      {message && <span role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-emerald-700' : 'text-red-700'}>{message.text}</span>}
    </div>
  )
}
