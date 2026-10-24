import { addMonths, format, parseISO } from 'date-fns'
import type { StoreCount } from '@/lib/types'

/** Taqtics operations groups; each shares one master password, kept only in the store-count job's secrets. */
export const OPERATIONS_GROUPS = ['Operation 1', 'Operation 2', 'Operation 5']

/** The next snapshot date after `today` (YYYY-MM-DD): the 15th of this month, or the 1st of next month. */
export function nextSnapshotDate(today: string): string {
  const d = parseISO(today)
  return d.getDate() < 15 ? format(d, 'yyyy-MM-15') : format(addMonths(d, 1), 'yyyy-MM-01')
}

/** The most recent count for each client, keyed by client id; rows may come in any order. */
export function latestStoreCounts(rows: StoreCount[]): Record<string, StoreCount> {
  const latest: Record<string, StoreCount> = {}
  for (const row of rows) {
    if (!latest[row.client_id] || row.snapshot_date > latest[row.client_id].snapshot_date) latest[row.client_id] = row
  }
  return latest
}

/** True when the account URL is a Taqtics account the job can read: https://{subdomain}.taqtics.co. */
export function isTaqticsAccount(url: string | null | undefined): boolean {
  try { return !!url && /^[a-z0-9-]{1,63}\.taqtics\.co$/i.test(new URL(url).hostname) } catch { return false }
}
