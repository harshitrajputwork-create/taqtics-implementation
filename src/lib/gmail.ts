import 'server-only'
import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { open } from '@/lib/secret-box'
import { APP_URL } from '@/lib/email'
import { parseAddressList, replyParent, type ThreadMessage, type ThreadSummary } from '@/lib/gmail-threads'

/** Thrown when Google no longer honours the stored token, or none is stored. The member must connect again. */
export class GmailReconnect extends Error {
  constructor() { super('Reconnect Gmail to send email.') }
}

/** Thrown when the member unticked "send email" on Google's consent screen. Nothing is stored. */
export class GmailNoSendScope extends Error {
  constructor() { super('Google did not grant gmail.send') }
}

/** Thrown when the member unticked "read email" on Google's consent screen. Nothing is stored. */
export class GmailNoReadScope extends Error {
  constructor() { super('Google did not grant gmail.readonly') }
}

const SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send'
const READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
const SCOPES = `openid email ${SEND_SCOPE} ${READ_SCOPE}`
const redirectUri = () => `${APP_URL}/api/gmail/callback`

export const gmailConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GMAIL_TOKEN_KEY)

export function authUrl(state: string, loginHint: string): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(), response_type: 'code', scope: SCOPES,
    access_type: 'offline', prompt: 'consent', state, login_hint: loginHint,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...body }),
  })
  return { ok: res.ok, json: (await res.json().catch(() => ({}))) as Record<string, string> }
}

/** Google lets the member untick a permission, so the granted scope list is checked. */
export const grantsSend = (scope: string | undefined) => (scope ?? '').split(' ').includes(SEND_SCOPE)
export const grantsRead = (scope: string | null | undefined) => (scope ?? '').split(' ').includes(READ_SCOPE)
/** Connections stored before read access was asked for have no scopes, so they count as send-only. */
export const readScopeGranted = (scopes: string | null): boolean => grantsRead(scopes)

export async function exchangeCode(code: string): Promise<{ refreshToken: string; email: string; scopes: string }> {
  const { ok, json } = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() })
  if (!ok || !json.refresh_token || !json.id_token) throw new Error(`Google token exchange failed (${json.error ?? 'no refresh token'})`)
  if (!grantsSend(json.scope)) throw new GmailNoSendScope()
  if (!grantsRead(json.scope)) throw new GmailNoReadScope()
  // The id_token came straight from Google's token endpoint over TLS, so its payload is read without checking the signature.
  const email = JSON.parse(Buffer.from(json.id_token.split('.')[1], 'base64url').toString('utf8')).email
  if (typeof email !== 'string' || !email) throw new Error('Google did not return an email address')
  return { refreshToken: json.refresh_token, email, scopes: json.scope }
}

export async function accessToken(userId: string): Promise<string> {
  const { data } = await createAdminClient().from('gmail_connections').select('refresh_token_sealed').eq('user_id', userId).maybeSingle()
  if (!data) throw new GmailReconnect()
  let refreshToken
  // A changed GMAIL_TOKEN_KEY can't open the stored token; connecting again stores one under the new key.
  try { refreshToken = open(data.refresh_token_sealed, process.env.GMAIL_TOKEN_KEY!) } catch { throw new GmailReconnect() }
  const { ok, json } = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken })
  if (json.error === 'invalid_grant') throw new GmailReconnect()
  if (!ok || !json.access_token) throw new Error(`Google token refresh failed (${json.error ?? 'unknown'})`)
  return json.access_token
}

export async function sendRaw(token: string, raw: string, threadId?: string): Promise<{ id: string }> {
  const b = randomUUID()
  // A media upload can't carry a thread id, so a reply goes as multipart: { threadId } first, then the message.
  const [type, body] = threadId
    ? [`multipart/related; boundary=${b}`, [`--${b}`, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify({ threadId }), `--${b}`, 'Content-Type: message/rfc822', '', raw, `--${b}--`].join('\r\n')]
    : ['message/rfc822', raw]
  const res = await fetch(`https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=${threadId ? 'multipart' : 'media'}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': type }, body,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json.id) throw new Error(`Gmail send failed (${res.status})`)
  return { id: json.id }
}

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me'
const METADATA = 'format=metadata' + ['From', 'To', 'Cc', 'Subject', 'Message-ID', 'References', 'Date'].map(h => `&metadataHeaders=${h}`).join('')

async function gmailGet(token: string, path: string) {
  const res = await fetch(`${GMAIL}/${path}`, { headers: { Authorization: `Bearer ${token}` } })
  // The stored grant no longer covers reading (revoked, or a send-only token), so the member connects again.
  if (res.status === 401 || res.status === 403) throw new GmailReconnect()
  if (!res.ok) throw new Error(`Gmail read failed (${res.status})`)
  return res.json()
}

type GmailMessage = { id: string; labelIds?: string[]; snippet?: string; internalDate: string; payload?: { headers?: { name: string; value: string }[] } }
const ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>' }
// Gmail returns snippets HTML-escaped ("It&#39;s").
const unescapeSnippet = (s: string) => s.replace(/&(#\d+|quot|amp|lt|gt);/g, (_, e: string) => e[0] === '#' ? String.fromCharCode(Number(e.slice(1))) : ENTITIES[e])

export async function getThread(token: string, threadId: string): Promise<ThreadMessage[]> {
  const thread = await gmailGet(token, `threads/${encodeURIComponent(threadId)}?${METADATA}`)
  return (thread.messages ?? []).map((m: GmailMessage) => {
    // Header names vary in case (Gmail sends Message-Id for some senders).
    const header = (name: string) => m.payload?.headers?.find(h => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''
    const emails = (name: string) => parseAddressList(header(name)).map(a => a.email)
    return {
      id: m.id, labelIds: m.labelIds ?? [], from: emails('From')[0] ?? '', to: emails('To'), cc: emails('Cc'),
      subject: header('Subject'), messageId: header('Message-ID'), references: header('References'),
      // internalDate always parses; the Date header is whatever the sender's mail app wrote.
      date: new Date(Number(m.internalDate)).toISOString(), snippet: unescapeSnippet(m.snippet ?? ''),
    }
  })
}

export async function listThreads(token: string, query: string, max = 10): Promise<ThreadSummary[]> {
  const list = await gmailGet(token, `threads?${new URLSearchParams({ q: query, maxResults: String(max) })}`)
  return Promise.all((list.threads ?? []).map(async ({ id }: { id: string }) => {
    const messages = await getThread(token, id)
    const last = replyParent(messages) ?? messages[messages.length - 1]
    return {
      id, subject: messages[0]?.subject ?? '', people: [...new Set(messages.flatMap(m => [m.from, ...m.to, ...m.cc]).filter(Boolean))],
      lastDate: last?.date ?? '', snippet: last?.snippet ?? '',
    }
  }))
}

const DEFAULT_RETURN = '/templates'

/** Resolves like a browser would (tabs and newlines stripped) and keeps the result only if it stays on this site. */
export function safeReturnPath(asked: string | null | undefined): string {
  if (!asked) return DEFAULT_RETURN
  try {
    const u = new URL(asked, APP_URL)
    // A pathname that normalises to "//host" would be scheme-relative when resolved again, so it is refused.
    return u.origin === new URL(APP_URL).origin && !u.pathname.startsWith('//') && !/%2f|%5c/i.test(u.pathname) ? u.pathname + u.search : DEFAULT_RETURN
  } catch { return DEFAULT_RETURN }
}

/** The state cookie holds `state.return`; state is hex, so the first dot is the separator. */
export const packState = (state: string, ret: string) => `${state}.${encodeURIComponent(ret)}`
export function unpackState(cookie: string | undefined): { state: string; ret: string } {
  const [state = '', ...rest] = (cookie ?? '').split('.')
  let asked = ''
  try { asked = decodeURIComponent(rest.join('.')) } catch { /* default */ }
  return { state, ret: safeReturnPath(asked) }
}

/** The Gmail callback returns with ?gmail=connected or ?gmail=error&reason=<code>; Templates and account pages show this. */
export function gmailNotice(gmail: string | undefined, reason: string | undefined, email: string) {
  if (gmail === 'connected') return { ok: true, text: 'Gmail connected.' }
  if (gmail !== 'error') return null
  if (reason === 'mismatch') return { ok: false, text: `Connect the Google account you sign in with (${email}).` }
  if (reason === 'not_configured') return { ok: false, text: "Gmail sending isn't set up yet." }
  if (reason === 'no_send_scope') return { ok: false, text: 'Allow Gmail to send email for you to connect it.' }
  if (reason === 'no_read_scope') return { ok: false, text: 'Allow Gmail to read your mail so you can reply in threads.' }
  return { ok: false, text: 'Could not connect Gmail. Try again.' }
}

export const connectionMatches = (googleEmail: string, userEmail: string) =>
  googleEmail.trim().toLowerCase() === userEmail.trim().toLowerCase()
