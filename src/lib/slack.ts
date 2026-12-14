// Server-only Slack calls for the "Taqtics Accounts Tracker" app:
// - an @mention in an account's notes is posted in the account's Slack thread (or DMed when it has none);
// - each client submission on an active free trial is posted in the trial's Slack thread;
// - the morning digest is a direct message to each person;
// - replies in a linked thread come back as notes (see /api/slack/events).
// Needs SLACK_BOT_TOKEN (bot scopes chat:write, users:read, users:read.email, channels:history,
// groups:history). Without it nothing is sent. Failures never surface to the person who wrote the note.
import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { SlackThread } from './slack-thread'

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
export async function slackUserId(email: string): Promise<string> {
  const key = email.trim().toLowerCase()
  const known = ids.get(key)
  if (known) return known
  let id: string | undefined
  for (const candidate of emailAlternatives(key)) {
    try { id = (await call<{ user: { id: string } }>('users.lookupByEmail', { query: { email: candidate } })).user.id; break }
    catch (error) { if (!(error instanceof Error && error.message.includes('users_not_found'))) throw error }
  }
  if (!id) throw new Error('Slack users.lookupByEmail failed (users_not_found).')
  ids.set(key, id)
  return id
}

/**
 * The same person's address on Taqtics' two domains: some people use name@taqtics.in in Slack and
 * name@taqtics.co in the tracker (or the other way round). The address as given is tried first.
 */
export function emailAlternatives(email: string): string[] {
  const key = email.trim().toLowerCase()
  const m = key.match(/^(.+)@taqtics\.(co|in)$/)
  return m ? [key, `${m[1]}@taqtics.${m[2] === 'co' ? 'in' : 'co'}`] : [key]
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

/** Slack user ids for these emails; anyone not in Slack is left out. */
export async function slackUserIds(emails: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  await Promise.all(emails.map(async email => {
    try { found.set(email.trim().toLowerCase(), await slackUserId(email)) } catch { /* not in Slack */ }
  }))
  return found
}

export type ThreadMention = { actorName: string; accountName: string; context: string; preview: string; url: string; people: { name: string; slackId: string | null }[] }

/** The reply in an account's thread: who mentioned whom, the note, and a link back. Mentioned people are tagged so Slack notifies them. */
export function threadMentionMessage(m: ThreadMention) {
  const preview = m.preview.replace(/\s+/g, ' ').trim().slice(0, 500)
  const tagged = m.people.map(p => p.slackId ? `<@${p.slackId}>` : `*${slackEscape(p.name)}*`).join(', ')
  const head = `*${slackEscape(m.actorName)}* mentioned ${tagged} in ${slackEscape(m.context.toLowerCase())} on *<${m.url}|${slackEscape(m.accountName)}>*`
  return {
    text: `${m.actorName} mentioned ${m.people.map(p => p.name).join(', ')} on ${m.accountName}: ${preview}`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: preview ? `${head}\n>${slackEscape(preview)}` : head } },
      { type: 'context', elements: [{ type: 'mrkdwn', text: `Reply here and it is added to the account's notes · <${m.url}|Open in tracker>` }] },
    ],
    unfurl_links: false,
    unfurl_media: false,
  }
}

/** Replies in the account's thread. Returns false (and logs why) if it could not, e.g. the app is not in the channel. */
export async function postThreadMention(thread: SlackThread, m: ThreadMention): Promise<boolean> {
  return postInThread(thread, threadMentionMessage(m), 'slack_thread_mention_failed')
}

export type ThreadSubmission = {
  trialName: string; url: string; number: number; processTitle: string | null; storeName: string | null; userName: string | null
  compliance: number | string | null; nonCompliances: number | string | null; actionPoints: number | string | null
}

const ordinal = (n: number) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
const count = (v: number | string | null) => { const n = Number(v); return v === null || v === '' || !Number.isFinite(n) ? null : n }

/** A client submission on a free trial, as a reply in the trial's thread: what, where, who, and how it scored. */
export function threadSubmissionMessage(s: ThreadSubmission) {
  const link = `<${s.url}|${slackEscape(s.trialName)}>`
  const head = s.number <= 1 ? `*First submission on ${link}*` : `*New submission on ${link}* · ${ordinal(s.number)} so far`
  const what = [s.processTitle ? `*${slackEscape(s.processTitle)}*` : 'A checklist', s.storeName && slackEscape(s.storeName), s.userName && `by ${slackEscape(s.userName)}`].filter(Boolean).join(' · ')
  const compliance = count(s.compliance), nc = count(s.nonCompliances), ap = count(s.actionPoints)
  const scores = [
    compliance !== null && `Compliance ${Math.round(compliance)}%`,
    nc ? `${nc} non-compliance${nc === 1 ? '' : 's'}` : null,
    ap ? `${ap} action point${ap === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' · ')
  return {
    text: `${s.number <= 1 ? 'First' : 'New'} submission on ${s.trialName}: ${s.processTitle ?? 'a checklist'}${s.storeName ? `, ${s.storeName}` : ''}`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: [head, what, scores].filter(Boolean).join('\n') } },
      { type: 'context', elements: [{ type: 'mrkdwn', text: `Submissions by @taqtics.co users aren't posted · <${s.url}|Open in tracker>` }] },
    ],
    unfurl_links: false,
    unfurl_media: false,
  }
}

/** Posts a submission in the trial's thread. Returns false (and logs why) if it could not. */
export async function postThreadSubmission(thread: SlackThread, s: ThreadSubmission): Promise<boolean> {
  return postInThread(thread, threadSubmissionMessage(s), 'slack_thread_submission_failed')
}

async function postInThread(thread: SlackThread, message: object, failure: string): Promise<boolean> {
  if (!slackConfigured()) return false
  try {
    await call('chat.postMessage', { body: { channel: thread.channel, thread_ts: thread.ts, ...message } })
    return true
  } catch (e) {
    console.error(failure, e instanceof Error ? e.message : 'unknown')
    return false
  }
}

/** A direct message from the app (the morning digest). */
export async function sendSlackDm(slackId: string, message: { text: string; blocks?: unknown[] }): Promise<boolean> {
  if (!slackConfigured()) return false
  try {
    await call('chat.postMessage', { body: { channel: slackId, unfurl_links: false, unfurl_media: false, ...message } })
    return true
  } catch (e) {
    console.error('slack_dm_failed', e instanceof Error ? e.message : 'unknown')
    return false
  }
}

export type SlackPerson = { name: string; email: string | null; bot: boolean }
const people = new Map<string, SlackPerson>()
/** Who a Slack user is: their display name and (with users:read.email) their email. */
export async function slackPerson(userId: string): Promise<SlackPerson> {
  const known = people.get(userId)
  if (known) return known
  const r = await call<{ user: { real_name?: string; name?: string; is_bot?: boolean; profile?: { display_name?: string; real_name?: string; email?: string } } }>('users.info', { query: { user: userId } })
  const u = r.user
  const person = { name: u.profile?.real_name || u.real_name || u.profile?.display_name || u.name || 'Someone in Slack', email: u.profile?.email?.toLowerCase() ?? null, bot: !!u.is_bot }
  people.set(userId, person)
  return person
}

/** A message's link, for "View in Slack" on the note. */
export async function slackPermalink(channel: string, ts: string): Promise<string | null> {
  try { return (await call<{ permalink: string }>('chat.getPermalink', { query: { channel, message_ts: ts } })).permalink } catch { return null }
}

/**
 * True when a request really came from Slack: signed with the app's signing secret over
 * "v0:{timestamp}:{body}", within five minutes (so an old request can't be replayed).
 */
export function verifySlackRequest(body: string, timestamp: string | null, signature: string | null, secret: string | undefined, now = Date.now()): boolean {
  if (!secret || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) return false
  const expected = 'v0=' + createHmac('sha256', secret).update(`v0:${timestamp}:${body}`).digest('hex')
  const a = Buffer.from(expected), b = Buffer.from(signature)
  return a.length === b.length && timingSafeEqual(a, b)
}
