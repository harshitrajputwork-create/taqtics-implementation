'use client'

import { useEffect, useState } from 'react'

/** Estimated progress while one HubSpot request runs: eases toward 90% and never claims done before the data lands. */
export const estimate = (seconds: number) => 90 * (1 - Math.exp(-seconds / 2))

export default function HubspotProgress({ steps, accent }: { steps: string[]; accent: 'blue' | 'purple' }) {
  const [pct, setPct] = useState(0)
  useEffect(() => {
    // one update per screen frame, so the bar glides instead of stepping
    const start = performance.now()
    let frame = requestAnimationFrame(function tick(now) { setPct(estimate((now - start) / 1000)); frame = requestAnimationFrame(tick) })
    return () => cancelAnimationFrame(frame)
  }, [])
  const step = steps[Math.min(steps.length - 1, Math.floor(pct / (90 / steps.length)))]
  const shown = Math.round(pct)
  return (
    <div className="py-5 flex justify-center">
      <div role="progressbar" aria-label="Loading HubSpot" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown} aria-valuetext={`${shown}%, ${step}`} className="w-full max-w-sm">
        <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
          <div className={`h-full w-full rounded-full will-change-transform ${accent === 'purple' ? 'bg-purple-600' : 'bg-blue-600'}`} style={{ transform: `translateX(${pct - 100}%)` }} />
        </div>
        <div className="flex justify-between gap-3 mt-1.5 text-sm text-gray-500">
          <span className="truncate">{step}</span><span className="tabular-nums">{shown}%</span>
        </div>
      </div>
    </div>
  )
}
