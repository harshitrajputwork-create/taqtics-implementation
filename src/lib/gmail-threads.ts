// Pure helpers for replying inside a Gmail thread. Browser-safe: no server-only imports.
export type ThreadMessage = {
  id: string; labelIds: string[]; from: string; to: string[]; cc: string[]
  subject: string; messageId: string; references: string; date: string; snippet: string
}

export type ThreadSummary = { id: string; subject: string; people: string[]; lastDate: string; snippet: string }

// Splits on commas outside "quotes" and <angle brackets>, so "Rao, Ananya" <a@x.com> stays one address.
export function parseAddressList(header: string): { name: string; email: string }[] {
  const parts: string[] = []
  let cur = '', quoted = false, angle = false
  for (const ch of header) {
    if (ch === '"') quoted = !quoted
    else if (!quoted && ch === '<') angle = true
    else if (!quoted && ch === '>') angle = false
    if (ch === ',' && !quoted && !angle) { parts.push(cur); cur = '' } else cur += ch
  }
  parts.push(cur)
  return parts.flatMap(p => {
    const m = p.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/)
    const email = (m ? m[2] : p).trim().toLowerCase()
    return email ? [{ name: m ? m[1].replace(/^"(.*)"$/, '$1') : '', email }] : []
  })
}

export function replyParent(messages: ThreadMessage[]): ThreadMessage | null {
  let best: ThreadMessage | null = null
  for (const m of messages) {
    if (['DRAFT', 'TRASH', 'SPAM'].some(l => m.labelIds.includes(l))) continue
    if (!best || Date.parse(m.date) >= Date.parse(best.date)) best = m
  }
  return best
}

export const replySubject = (subject: string) => (/^re:/i.test(subject.trim()) ? subject : `Re: ${subject}`)

export const replyHeaders = (parent: ThreadMessage) => ({
  inReplyTo: parent.messageId,
  references: [parent.references, parent.messageId].filter(Boolean).join(' '),
})

// Like Gmail's Reply all: the sender and the other To addresses go in To, Cc stays Cc, and you are never included.
export function replyAllRecipients(parent: Pick<ThreadMessage, 'from' | 'to' | 'cc'>, self: string): { to: string[]; cc: string[] } {
  const me = self.toLowerCase()
  const uniq = (xs: string[]) => [...new Set(xs.map(x => x.toLowerCase()))].filter(x => x !== me)
  const to = uniq([parent.from, ...parent.to])
  return { to, cc: uniq(parent.cc).filter(x => !to.includes(x)) }
}
