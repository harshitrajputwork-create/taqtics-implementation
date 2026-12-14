import type { StoreCount } from '@/lib/types'
import { formatDate } from '@/lib/utils'
import { isTaqticsAccount, nextSnapshotDate } from '@/lib/store-counts'
import { Store } from 'lucide-react'

/** Functional stores gained or lost since the previous snapshot. */
function Change({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined) return <span className="text-gray-400">—</span>
  const d = now - before
  if (!d) return <span className="text-gray-400">no change</span>
  return <span className={`font-medium ${d > 0 ? 'text-green-700' : 'text-red-600'}`}>{d > 0 ? `+${d}` : d}</span>
}

/** Store-count history for billing: one row per snapshot (the 1st and 15th of each month), newest first. */
export default function StoreCountsTab({ counts, accountUrl, today }: { counts: StoreCount[]; accountUrl: string | null; today: string }) {
  const latest = counts[0]
  return (
    <div className="space-y-4" data-tour="store-counts">
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2"><Store className="w-4 h-4 text-gray-500" />Store count</h2>
            <p className="text-xs text-gray-500 mt-1">Recorded automatically from the client&apos;s Taqtics account on the 1st and 15th of each month, leaving out the account&apos;s Head Office store. Next: {formatDate(nextSnapshotDate(today))}.</p>
          </div>
          {latest && (
            <div className="flex gap-6 text-right">
              <div><p className="text-xs text-gray-500">Functional</p><p className="text-2xl font-semibold text-green-700">{latest.functional}</p></div>
              <div><p className="text-xs text-gray-500">Non-functional</p><p className="text-2xl font-semibold text-gray-700">{latest.non_functional}</p></div>
              <div><p className="text-xs text-gray-500">As of</p><p className="text-sm font-medium text-gray-900 mt-2">{formatDate(latest.snapshot_date)}</p></div>
            </div>
          )}
        </div>
        {!isTaqticsAccount(accountUrl) && (
          <p role="status" className="text-sm text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mt-4">
            Add the client&apos;s Taqtics account URL (for example https://name.taqtics.co) in the client details to record store counts.
          </p>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {counts.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-10">No store counts recorded yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr><th className="text-left font-medium px-5 py-3">Date</th><th className="text-right font-medium px-5 py-3">Functional</th><th className="text-right font-medium px-5 py-3">Change</th><th className="text-right font-medium px-5 py-3">Non-functional</th><th className="text-right font-medium px-5 py-3">Total</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {counts.map((c, i) => (
                <tr key={c.snapshot_date}>
                  <td className="px-5 py-3 text-gray-900">{formatDate(c.snapshot_date)}</td>
                  <td className="px-5 py-3 text-right font-semibold text-green-700">{c.functional}</td>
                  <td className="px-5 py-3 text-right"><Change now={c.functional} before={counts[i + 1]?.functional} /></td>
                  <td className="px-5 py-3 text-right text-gray-700">{c.non_functional}</td>
                  <td className="px-5 py-3 text-right text-gray-500">{c.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
