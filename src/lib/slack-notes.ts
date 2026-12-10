// Replies in an account's linked Slack thread become notes on that account. Kept apart from the
// route so the text handling can be tested without Slack.

/** Slack's message markup as plain note text: <@U1> → @Name, <url|label> → label (url), entities decoded. */
export function slackTextToNote(text: string, names: Map<string, string>): string {
  return text
    .replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id: string) => `@${names.get(id) ?? 'someone'}`)
    .replace(/<#[CG][A-Z0-9]+\|([^>]*)>/g, (_, name: string) => `#${name}`)
    .replace(/<!(here|channel|everyone)>/g, '@$1')
    .replace(/<!subteam\^[A-Z0-9]+\|([^>]*)>/g, '$1')
    .replace(/<(https?:\/\/[^|>]+)\|([^>]+)>/g, (_, url: string, label: string) => label === url ? url : `${label} (${url})`)
    .replace(/<(https?:\/\/[^>]+)>/g, '$1')
    .replace(/<mailto:[^|>]+\|([^>]+)>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .trim()
}

/** The Slack user ids a message mentions, so their names can be looked up. */
export const mentionedSlackIds = (text: string) => [...new Set([...text.matchAll(/<@([UW][A-Z0-9]+)/g)].map(m => m[1]))]

/** Slack's "1733312345.678900" as an ISO time. */
export const slackTsToIso = (ts: string) => new Date(Math.round(Number(ts) * 1000)).toISOString()

/** The end of an account's thread link for this message: …/archives/{channel}/p{ts digits}. */
export const threadLinkSuffix = (channel: string, threadTs: string) => `/archives/${channel}/p${threadTs.replace('.', '')}`

type SlackEvent = { type?: string; subtype?: string; channel?: string; user?: string; bot_id?: string; text?: string; ts?: string; thread_ts?: string; files?: unknown[]; deleted_ts?: string; message?: SlackEvent; previous_message?: SlackEvent }

export type SlackNoteAction =
  | { kind: 'add'; channel: string; threadTs: string; ts: string; user: string; text: string; hasFiles: boolean }
  | { kind: 'edit'; channel: string; ts: string; text: string }
  | { kind: 'delete'; channel: string; ts: string }
  | { kind: 'ignore' }

/** What a Slack message event means for notes. Only people's replies inside a thread count; the app's own posts are skipped. */
export function slackNoteAction(event: SlackEvent | undefined): SlackNoteAction {
  if (!event || event.type !== 'message' || !event.channel) return { kind: 'ignore' }
  if (event.subtype === 'message_changed') {
    const m = event.message
    if (!m?.ts || m.bot_id || !m.thread_ts || m.thread_ts === m.ts) return { kind: 'ignore' }
    return { kind: 'edit', channel: event.channel, ts: m.ts, text: m.text ?? '' }
  }
  if (event.subtype === 'message_deleted') {
    const ts = event.deleted_ts ?? event.previous_message?.ts
    return ts ? { kind: 'delete', channel: event.channel, ts } : { kind: 'ignore' }
  }
  if (event.subtype && event.subtype !== 'file_share' && event.subtype !== 'thread_broadcast') return { kind: 'ignore' }
  if (event.bot_id || !event.user || !event.ts || !event.thread_ts || event.thread_ts === event.ts) return { kind: 'ignore' }
  return { kind: 'add', channel: event.channel, threadTs: event.thread_ts, ts: event.ts, user: event.user, text: event.text ?? '', hasFiles: !!event.files?.length }
}
