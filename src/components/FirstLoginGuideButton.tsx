'use client'

import { useState } from 'react'
import { FileDown, Loader2 } from 'lucide-react'
import { buildFirstLoginGuide, guideWorkspace } from '@/lib/first-login-guide'
import { cn } from '@/lib/utils'

/** Downloads the client's first-login guide PDF, filled in from its Taqtics account URL. */
export default function FirstLoginGuideButton({ accountUrl, className }: { accountUrl: string | null | undefined; className?: string }) {
  const workspace = guideWorkspace(accountUrl)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function download() {
    if (!workspace || busy) return
    setBusy(true)
    setError('')
    try {
      const bytes = await buildFirstLoginGuide(workspace)
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
      const link = Object.assign(document.createElement('a'), { href: url, download: `First login guide (${workspace}).pdf` })
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch { setError('Could not create the guide. Try again.') }
    finally { setBusy(false) }
  }

  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        onClick={download}
        disabled={!workspace || busy}
        title={workspace ? `First login guide for ${workspace}.taqtics.co` : 'Add the Taqtics account URL (https://name.taqtics.co) to create the guide.'}
        className={cn('flex items-center justify-center gap-2 px-4 py-2.5 border border-gray-200 bg-white text-gray-700 rounded-lg hover:bg-gray-50 transition-colors text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed', className)}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
        First login guide
      </button>
      {error && <span role="alert" className="text-xs text-red-600 mt-1">{error}</span>}
    </span>
  )
}
