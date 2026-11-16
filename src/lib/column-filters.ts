/** Excel-style column filters: each column lists the values its rows show, and ticking some keeps the rows that have any of them. */
export interface ColumnFilter<T> {
  label: string
  /** The values a row shows in this column; a row may have several (countries, ticked milestones). */
  values: (row: T) => string[]
  /** A fixed order for the options; otherwise they sort as dates ("Nov 2026") or text with numbers in order. */
  order?: string[]
}

export type ColumnSelection = Record<string, string[]>

export function filterOptions<T>(rows: T[], filter: ColumnFilter<T>): string[] {
  const seen = [...new Set(rows.flatMap(filter.values))]
  if (filter.order) return filter.order.filter(o => seen.includes(o)).concat(seen.filter(o => !filter.order!.includes(o)))
  const isMonth = (v: string) => /^[A-Z][a-z]{2} \d{4}$/.test(v)
  const month = (v: string) => isMonth(v) ? Date.parse(`1 ${v}`) : Infinity
  // Date columns: months in order, then "Not set" and the like.
  if (seen.some(isMonth)) return seen.sort((a, b) => (month(a) - month(b)) || a.localeCompare(b))
  return seen.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

export function matchesColumns<T>(row: T, filters: Record<string, ColumnFilter<T>>, selection: ColumnSelection): boolean {
  return Object.entries(selection).every(([key, picked]) => !picked.length || !filters[key] || filters[key].values(row).some(v => picked.includes(v)))
}

export const anySelected = (selection: ColumnSelection) => Object.values(selection).some(picked => picked.length > 0)

/** Header sorting: the column a list is sorted by and its direction (1 ascending, -1 descending). */
export type ColumnSort = { key: string; dir: 1 | -1 } | null
export type SortValue = number | string | null | undefined

/** First click ascending, second descending, third back to the list's own order. */
export const nextSort = (current: ColumnSort, key: string): ColumnSort =>
  current?.key !== key ? { key, dir: 1 } : current.dir === 1 ? { key, dir: -1 } : null

/** Compares two sort values; blanks always go last whichever way the column is sorted. */
export function compareSortValues(a: SortValue, b: SortValue, dir: 1 | -1): number {
  const blankA = a === null || a === undefined || a === '', blankB = b === null || b === undefined || b === ''
  if (blankA || blankB) return blankA === blankB ? 0 : blankA ? 1 : -1
  const order = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
  return order * dir
}
