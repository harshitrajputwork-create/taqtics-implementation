// The workspace search (Ctrl K): every implementation account and every free trial, at any stage.

/** An account the search can open: an implementation client or a free trial. */
export type SearchAccount = { id: string; name: string; kind: 'client' | 'trial'; label: string }

/** Lower case, letters and digits only, so "petromin-auto" finds "Petromin Auto Care". */
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Every word typed must appear in the name, in any order. An empty search lists everything. */
export function matchAccounts<T extends { name: string }>(items: T[], query: string): T[] {
  const words = plain(query).split(' ').filter(Boolean)
  return words.length ? items.filter(a => { const name = plain(a.name); return words.every(w => name.includes(w)) }) : items
}

export const accountHref = (a: SearchAccount) => a.kind === 'trial' ? `/trial/${a.id}` : `/clients/${a.id}`
