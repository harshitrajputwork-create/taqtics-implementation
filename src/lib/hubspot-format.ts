import { format, parseISO } from 'date-fns'

const SUFFIXES = new Set(['pvt', 'private', 'ltd', 'limited', 'llc', 'wll', 'inc', 'co', 'company'])

export function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\./g, '') // so "W.L.L" becomes "wll"
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(w => w && !SUFFIXES.has(w))
    .join(' ')
}

export function autoMatchDeal(accountName: string, deals: { id: string; name: string }[], takenDealIds: string[]): string | null {
  const target = normalizeCompanyName(accountName)
  if (!target) return null
  const hits = deals.filter(d => {
    if (takenDealIds.includes(d.id)) return false
    const n = normalizeCompanyName(d.name)
    return n === target || n.startsWith(target + ' ')
  })
  return hits.length === 1 ? hits[0].id : null
}

export type NoteForHubspot = {
  content: string
  note_team: 'sales' | 'impl' | null
  note_kind: 'note' | 'meeting' | 'call' | 'email' | null
  is_blocker: boolean
  spoke_with: string | null
  deadline: string | null
  author_name: string | null
  /** Screenshots stay in the tracker; HubSpot gets a line saying they are there. */
  image_paths?: string[] | null
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export function hubspotNoteBody(note: NoteForHubspot): string {
  const head = [
    note.note_team && (note.note_team === 'impl' ? 'IMPL' : 'Sales'),
    note.note_kind ? cap(note.note_kind) : !note.note_team ? 'Note' : null,
  ].filter(Boolean).join(' · ')
  const lines = [`${head} · by ${note.author_name || 'Someone'}`]
  if (note.is_blocker) lines.push('Blocker')
  if (note.content) lines.push(note.content.replace(/\r\n?/g, '\n'))
  const shots = note.image_paths?.length ?? 0
  if (shots) lines.push(`${shots === 1 ? '1 screenshot' : `${shots} screenshots`} on this note in the Implementation tracker`)
  if (note.spoke_with) lines.push(`Spoke with: ${note.spoke_with}`)
  if (note.deadline) lines.push(`Follow up: ${format(parseISO(note.deadline), 'd MMM yyyy')}`)
  return lines.map(esc).join('<br>').replace(/\n/g, '<br>')
}

/** The sync label on a note card. A note is sent after its page has already rendered, so a fresh unsent note is still on its way (matches the 2-minute claim in hubspot-sync). */
export function hubspotNoteLabel(note: { hubspot_note_id?: string | null; created_at: string }, now = new Date()): string {
  if (note.hubspot_note_id) return 'In HubSpot'
  return now.getTime() - new Date(note.created_at).getTime() < 2 * 60_000 ? 'Sending to HubSpot…' : 'Not sent to HubSpot'
}

// fromCodePoint throws above 0x10FFFF, so hostile entities fall back to a space
const cp = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ')

export function htmlToText(html: string | null | undefined, max = 300): string {
  const text = (html || '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => cp(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => cp(Number(d)))
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? text.slice(0, max) + '…' : text
}

export type HubspotActivity = {
  id: string
  type: 'note' | 'email' | 'call' | 'meeting' | 'task'
  at: string
  ownerId: string | null
  title: string
  preview: string
  full: string
}

export function mergeActivities(lists: HubspotActivity[][], ownNoteIds: string[], cap = 100): { items: HubspotActivity[]; more: boolean } {
  const own = new Set(ownNoteIds)
  const byId = new Map<string, HubspotActivity>()
  for (const a of lists.flat()) if (!own.has(a.id) && !byId.has(a.id)) byId.set(a.id, a)
  const all = [...byId.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  return { items: all.slice(0, cap), more: all.length > cap }
}
