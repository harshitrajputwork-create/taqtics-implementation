// Server-only: sends a Slack direct message when someone is @mentioned in the tracker.
// Needs SLACK_BOT_TOKEN (a Slack app's bot token with chat:write, users:read and users:read.email).
// Without it nothing is sent. Failures never surface to the person who wrote the note.
import 'server-only'

const API = 'https://slack.com/api/'

export const slackConfigured = () => Boolean(process.env.SLACK_BOT_TOKEN)

/** Slack mrkdwn treats &, < and > as markup, so user text is escaped. */
export const slackEscape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function call<T>(method: string, init: { query?: Record<string, string>; body?: unknown }): Promise<T> {
  const token = process.env.SLACK_BOT_TOKEN
  if (!token) throw new Error('Slack is not connected.')
  const url = API + method + (init.query ? `?${new URLSearchParams(init.query)}` : '')
  const res = await fetch(url, {
    method: init.body ? 'POST' : 'GET',
    signal: AbortSignal.timeout(8_000),
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}) },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  })
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T
  // Slack's error code only (e.g. users_not_found); never the token or the message text.
  if (!res.ok || !json.ok) throw new Error(`Slack ${method} failed (${json.error ?? res.status}).`)
  return json
}

// Slack user ids per email, kept per server instance; a missing person is not remembered, so they work once they join.
const ids = new Map<string, string>()
async function slackUserId(email: string): Promise<string> {
  const key = email.trim().toLowerCase()
  const known = ids.get(key)
  if (known) return known
  const r = await call<{ user: { id: string } }>('users.lookupByEmail', { query: { email: key } })
  ids.set(key, r.user.id)
  return r.user.id
}

export type SlackMention = { email: string; actorName: string; accountName: string; context: string; preview: string; url: string }

/** The direct message, in Slack's block format, with plain text for notifications. */
export function mentionMessage(m: Omit<SlackMention, 'email'>) {
  const preview = m.preview.replace(/\s+/g, ' ').trim().slice(0, 300)
  const head = `*${slackEscape(m.actorName)}* mentioned you in ${slackEscape(m.context.toLowerCase())} on *<${m.url}|${slackEscape(m.accountName)}>*`
  return {
    text: `${m.actorName} mentioned you on ${m.accountName}: ${preview}`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: preview ? `${head}\n>${slackEscape(preview)}` : head } },
      { type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open in tracker' }, url: m.url }] },
    ],
    unfurl_links: false,
    unfurl_media: false,
  }
}

/** Direct-messages one person from the Taqtics app in Slack. Returns false (and logs why) if it could not. */
export async function sendSlackMention(m: SlackMention): Promise<boolean> {
  if (!slackConfigured()) return false
  try {
    const user = await slackUserId(m.email)
    await call('chat.postMessage', { body: { channel: user, ...mentionMessage(m) } })
    return true
  } catch (e) {
    console.error('slack_mention_failed', e instanceof Error ? e.message : 'unknown')
    return false
  }
}
