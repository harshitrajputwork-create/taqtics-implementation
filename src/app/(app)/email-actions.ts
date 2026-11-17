'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { getSessionUser } from '@/lib/supabase/server'
import { actionError, logAction, requireClientOwner, requireMutation, type MutationSession } from '@/lib/mutations'
import { createAdminClient } from '@/lib/supabase/admin'
import { GmailReconnect, accessToken, getThread, gmailConfigured, listThreads, readScopeGranted, sendRaw } from '@/lib/gmail'
import { replyAllRecipients, replyHeaders, replyParent, replySubject, type ThreadMessage, type ThreadSummary } from '@/lib/gmail-threads'
import { open } from '@/lib/secret-box'
import { extractInlineImages, htmlToPlainText, sanitizeEmailHtml } from '@/lib/email-html'
import { buildMime } from '@/lib/email-mime'
import { fillHtml, fillInValues, fillSubject, hasFillIns, type FillSource } from '@/lib/email-fillins'
import { accountStatus, startOf, withPhases } from '@/lib/implementations'
import { createEmail, findContactIdByEmail, getDeal } from '@/lib/hubspot'
import { requiredText } from '@/lib/validation'
import { singleEmail } from '@/lib/contacts'
import type { Client, EmailTemplate, EmailTemplateFile, GmailStatus } from '@/lib/types'

export async function gmailStatusAction(): Promise<GmailStatus> {
  const configured = gmailConfigured()
  const { user } = await getSessionUser()
  if (!configured || !user) return { configured, connected: false, email: null, canReadThreads: false }
  const { data } = await createAdminClient().from('gmail_connections').select('google_email, scopes').eq('user_id', user.id).maybeSingle()
  return { configured, connected: !!data, email: data?.google_email ?? null, canReadThreads: !!data && readScopeGranted(data.scopes) }
}

export async function disconnectGmailAction(): Promise<{ error?: string }> {
  try {
    const { user } = await requireMutation('member')
    const db = createAdminClient()
    const { data } = await db.from('gmail_connections').select('refresh_token_sealed').eq('user_id', user.id).maybeSingle()
    if (!data) return {}
    const { error } = await db.from('gmail_connections').delete().eq('user_id', user.id)
    if (error) return { error: 'Could not disconnect Gmail. Try again.' }
    // Revoking is best effort: the connection is already gone here either way.
    try {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: open(data.refresh_token_sealed, process.env.GMAIL_TOKEN_KEY!) }),
      })
    } catch { /* ignore */ }
    return {}
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not disconnect Gmail. Try again.' }
  }
}

const BUCKET = 'email-files'
const ATTACHMENTS_MAX = 25 * 1024 * 1024
const TOO_BIG = "Attachments are over Gmail's 25 MB limit."
const NOT_ON_ACCOUNT = "That contact isn't on this account."
const UNFILLED = 'Fill in or remove the highlighted fields first.'
type Kind = 'client' | 'trial'
type Supabase = MutationSession['supabase']
type Person = { full_name: string | null; email: string } | null | undefined
const nameOf = (p: Person) => p?.full_name || p?.email || null
// Inline images are data: URLs (up to 7 MB), so the stored record and the HubSpot copy leave them out.
const withoutImages = (html: string) => html.replace(/<img\b[^>]*>/gi, '[image]')

const contactsOf = (supabase: Supabase, kind: Kind, accountId: string) => kind === 'client'
  ? supabase.from('client_spocs').select('id, name, email').eq('client_id', accountId)
  : supabase.from('trial_contacts').select('id, name, email').eq('trial_account_id', accountId)

/** Upload paths come from the browser, so each must be a file this user uploaded under a name we gave it. */
const ownUpload = (userId: string, path: unknown) =>
  typeof path === 'string' && path.startsWith(`uploads/${userId}/`) && /^[0-9a-f-]{36}-[\w.-]+$/i.test(path.slice(`uploads/${userId}/`.length))

/** Members send from trials; on clients only the owner or an admin can. */
async function requireSender(kind: Kind, accountId: string) {
  const session = await requireMutation('member')
  if (kind === 'client') await requireClientOwner(session, accountId)
  else if (kind === 'trial') {
    const { data } = await session.supabase.from('trial_accounts').select('id').eq('id', accountId).maybeSingle()
    if (!data) throw new Error('This trial could not be found. Refresh and try again.')
  } else throw new Error('Choose an account to send from.')
  return session
}

/** Who may send, plus the account values fill-ins come from (spec table). The compose box and sending share these. */
async function loadAccount(kind: Kind, accountId: string) {
  const session = await requireSender(kind, accountId)
  const { supabase, user } = session
  const { data: me } = await supabase.from('profiles').select('full_name, email').eq('id', user.id).single()
  const senderName = nameOf(me) ?? user.email ?? ''
  if (kind === 'client') {
    const [{ data: client }, { data: rollout }] = await Promise.all([
      supabase.from('clients').select('*, owner:profiles!owner_id(full_name, email), markers:client_markers(client_id, phase_id, marker, done_on, done_by, done_by_name), phases:client_phases(*, owner:profiles!owner_id(full_name, email))').eq('id', accountId).maybeSingle(),
      supabase.from('rollout_confirmations').select('confirmed_date').eq('client_id', accountId).maybeSingle(),
    ])
    if (!client) throw new Error('This client could not be found. Refresh and try again.')
    // A phased account is measured on its current phase: its start, its go-live and its owner.
    const status = accountStatus(withPhases(client as Client))
    const base: Omit<FillSource, 'contactName' | 'senderName'> = {
      kind, accountName: client.name, salesSpoc: client.sales_spoc,
      implSpoc: nameOf(status.phase?.owner) ?? nameOf(client.owner),
      start: startOf(status.plan),
      goLive: status.phase ? status.phase.go_live_date : rollout?.confirmed_date ?? null,
      platformUrl: client.account_url,
    }
    return { session, senderName, base, dealId: (client.hubspot_deal_id as string | null) ?? null }
  }
  const { data: trial } = await supabase.from('trial_accounts').select('name, sales_spoc, trial_start_date, trial_url, hubspot_deal_id, owner:profiles!owner_id(full_name, email)').eq('id', accountId).maybeSingle()
  if (!trial) throw new Error('This trial could not be found. Refresh and try again.')
  const base: Omit<FillSource, 'contactName' | 'senderName'> = {
    kind, accountName: trial.name, salesSpoc: trial.sales_spoc, implSpoc: nameOf(trial.owner as unknown as Person),
    start: trial.trial_start_date, goLive: null, platformUrl: trial.trial_url,
  }
  return { session, senderName, base, dealId: (trial.hubspot_deal_id as string | null) ?? null }
}

export async function composeContextAction(kind: Kind, accountId: string): Promise<{
  base: Omit<FillSource, 'contactName' | 'senderName'>
  senderName: string
  contacts: { id: string; name: string; email: string | null }[]
  templates: (EmailTemplate & { files: EmailTemplateFile[] })[]
  gmail: GmailStatus
} | { error: string }> {
  try {
    const { session, senderName, base } = await loadAccount(kind, accountId)
    const [contacts, templates, gmail] = await Promise.all([
      contactsOf(session.supabase, kind, accountId).order('sort_order'),
      session.supabase.from('email_templates').select('*, files:email_template_files(*)').order('name'),
      gmailStatusAction(),
    ])
    if (contacts.error || templates.error) throw new Error('Could not load the contacts and templates. Try again.')
    return { base, senderName, contacts: contacts.data ?? [], templates: templates.data ?? [], gmail }
  } catch (e) { return actionError(e) }
}

const RECONNECT_TO_READ = 'Reconnect Gmail to reply in threads.'

/** The sender's Gmail threads: a search in Gmail's own syntax, or (null) recent threads with this account's contacts. */
export async function searchThreadsAction(kind: Kind, accountId: string, query: string | null): Promise<{ threads: ThreadSummary[] } | { error: string; reconnect?: boolean }> {
  try {
    const { supabase, user } = await requireSender(kind, accountId)
    if (!gmailConfigured()) throw new Error("Gmail sending isn't set up yet.")
    const { data: connection } = await createAdminClient().from('gmail_connections').select('scopes').eq('user_id', user.id).maybeSingle()
    if (!connection || !readScopeGranted(connection.scopes)) return { error: RECONNECT_TO_READ, reconnect: true }
    let q: string
    if (query === null) {
      const { data: contacts, error } = await contactsOf(supabase, kind, accountId)
      if (error) throw new Error('Could not load the contacts. Try again.')
      const emails = [...new Set((contacts ?? []).map(c => (c.email ?? '').trim().toLowerCase()).filter(singleEmail))]
      if (!emails.length) return { threads: [] }
      q = `{${emails.map(e => `from:${e} to:${e}`).join(' ')}} newer_than:1y`
    } else q = requiredText(query, 'Search', 500)
    return { threads: await listThreads(await accessToken(user.id), q) }
  } catch (e) {
    if (e instanceof GmailReconnect) return { error: RECONNECT_TO_READ, reconnect: true }
    return actionError(e)
  }
}

export async function composeUploadUrlAction(kind: Kind, accountId: string, name: string, size: number, contentType: string): Promise<{ path: string; token: string } | { error: string }> {
  try {
    const { user } = await requireSender(kind, accountId)
    requiredText(name, 'File name', 255)
    if (!Number.isInteger(size) || size <= 0) throw new Error('That file is empty.')
    if (size > ATTACHMENTS_MAX) throw new Error(TOO_BIG)
    if (typeof contentType !== 'string' || contentType.length > 255) throw new Error('That file type is not supported.')
    const safe = name.trim().replace(/[^\w.-]+/g, '_').slice(-100)
    const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUploadUrl(`uploads/${user.id}/${randomUUID()}-${safe}`)
    if (error || !data) throw new Error('Could not start the upload. Try again.')
    return { path: data.path, token: data.token }
  } catch (e) { return actionError(e) }
}

/** The Emails tab lists rows without bodies; one body loads when its row is opened. Reading is RLS-limited to members and admins. */
export async function sentEmailBodyAction(id: string): Promise<{ html: string } | { error: string }> {
  try {
    const { supabase } = await requireMutation('member')
    const { data } = await supabase.from('sent_emails').select('body_html').eq('id', id).maybeSingle()
    if (!data) throw new Error('This email could not be found. Refresh and try again.')
    return { html: data.body_html }
  } catch (e) { return actionError(e) }
}

type SendResult ={ contactId: string; status: 'sent' | 'failed'; error?: string; hubspot: 'logged' | 'failed' | 'not_linked' }
const NO_THREAD = "That thread isn't in your Gmail."
const NO_ONE_TO_REPLY_TO = 'This thread has no one to reply to.'

export async function sendEmailAction(input: {
  kind: Kind
  accountId: string
  contactIds: string[]
  templateId: string | null
  subject: string
  bodyHtml: string
  templateFileIds: string[]
  uploads: { path: string; name: string; size: number; contentType: string }[]
  thread?: { id: string; mode: 'reply_all' | 'ticked' }
}): Promise<{ results: SendResult[]; error?: string; reconnect?: boolean }> {
  try {
    // 1. A member allowed to send from this account.
    const { session, senderName, base, dealId } = await loadAccount(input.kind, input.accountId)
    const { supabase, user } = session
    const thread = input.thread ?? null
    if (thread && (typeof thread.id !== 'string' || !thread.id || (thread.mode !== 'reply_all' && thread.mode !== 'ticked'))) throw new Error('Choose a thread to reply in.')
    const replyAll = thread?.mode === 'reply_all'

    // 2. Recipients are read from the account by id; an address never comes from the browser. Reply all takes them from the thread (7).
    const ids = replyAll ? [] : [...new Set(Array.isArray(input.contactIds) ? input.contactIds : [])]
    if (!replyAll && !ids.length) throw new Error('Tick at least one contact.')
    const { data: contacts, error: contactsError } = await (replyAll ? contactsOf(supabase, input.kind, input.accountId) : contactsOf(supabase, input.kind, input.accountId).in('id', ids))
    if (contactsError || !contacts || (!replyAll && contacts.length !== ids.length)) throw new Error(NOT_ON_ACCOUNT)
    if (!replyAll) {
      const noEmail = contacts.find(c => !c.email?.trim())
      if (noEmail) throw new Error(`${noEmail.name} has no email address.`)
      const badEmail = contacts.find(c => !singleEmail(c.email.trim()))
      if (badEmail) throw new Error(`${badEmail.name}'s email address isn't valid.`)
    }

    // 3. Template files by id, from the chosen template only.
    let template: { id: string; name: string } | null = null
    if (input.templateId) {
      const { data } = await supabase.from('email_templates').select('id, name').eq('id', input.templateId).maybeSingle()
      if (!data) throw new Error('This template could not be found. Refresh and try again.')
      template = data
    }
    const fileIds = [...new Set(Array.isArray(input.templateFileIds) ? input.templateFileIds : [])]
    let files: { name: string; path: string; size: number; content_type: string }[] = []
    if (fileIds.length) {
      if (!template) throw new Error("That file isn't on this template. Refresh and try again.")
      const prefix = `templates/${template.id}/`
      const { data, error } = await supabase.from('email_template_files').select('id, name, path, size, content_type').eq('template_id', template.id).in('id', fileIds)
      if (error || !data || data.length !== fileIds.length || data.some(f => !f.path.startsWith(prefix) || f.path.includes('..'))) throw new Error("That file isn't on this template. Refresh and try again.")
      files = data
    }

    // 4. Added files: only this user's own uploads.
    const uploads = Array.isArray(input.uploads) ? input.uploads : []
    if (uploads.some(u => !ownUpload(user.id, u?.path))) throw new Error('That file could not be found. Add it again.')
    const storage = createAdminClient().storage.from(BUCKET)
    // The size the browser reports is not trusted; the stored object's size is.
    const added = await Promise.all(uploads.map(async u => {
      const { data, error } = await storage.info(u.path)
      if (error || !data?.size) throw new Error('A file did not finish uploading. Add it again.')
      return { name: requiredText(u.name, 'File name', 255), path: u.path, size: data.size, content_type: data.contentType || 'application/octet-stream' }
    }))

    // 5. Gmail's limit, counting template files and added files.
    if ([...files, ...added].reduce((sum, f) => sum + f.size, 0) > ATTACHMENTS_MAX) throw new Error(TOO_BIG)

    // 6. A thread reply takes its subject from the thread (7).
    let subject = thread ? '' : requiredText(input.subject, 'Subject', 500)
    const body = sanitizeEmailHtml(typeof input.bodyHtml === 'string' ? input.bodyHtml : '')

    // 7. Nothing is recorded or sent when Google refuses the stored permission.
    if (!gmailConfigured()) throw new Error("Gmail sending isn't set up yet.")
    const db = createAdminClient()
    const { data: connection } = await db.from('gmail_connections').select('google_email, scopes').eq('user_id', user.id).maybeSingle()
    // A send-only connection can't read the thread, so it reconnects before Google is asked for anything.
    if (thread && !readScopeGranted(connection?.scopes ?? null)) return { results: [], reconnect: true, error: RECONNECT_TO_READ }
    let token: string
    try { token = await accessToken(user.id) } catch (e) {
      if (e instanceof GmailReconnect) return { results: [], reconnect: true, error: e.message }
      throw e
    }
    if (!connection) return { results: [], reconnect: true, error: new GmailReconnect().message }
    const fromEmail: string = connection.google_email

    // The thread is read on the server: its latest message sets the subject, the reply headers and, for Reply all, who receives it.
    let reply: { inReplyTo: string; references: string } | undefined
    let to: string[] = [], cc: string[] = []
    if (thread) {
      let messages: ThreadMessage[]
      try { messages = await getThread(token, thread.id) } catch (e) {
        if (e instanceof GmailReconnect) return { results: [], reconnect: true, error: RECONNECT_TO_READ }
        // getThread passes Gmail's status on: 404 is a thread id that isn't in this mailbox.
        if (e instanceof Error && e.message === 'Gmail read failed (404)') throw new Error(NO_THREAD)
        throw e
      }
      const parent = replyParent(messages)
      if (!parent) throw new Error(NO_ONE_TO_REPLY_TO)
      subject = replySubject(parent.subject)
      reply = replyHeaders(parent)
      if (replyAll) ({ to, cc } = replyAllRecipients(parent, fromEmail))
    }
    const contactAt = (email: string) => contacts.find(c => c.email?.trim().toLowerCase() === email)
    if (replyAll) {
      if (!to.length) throw new Error(NO_ONE_TO_REPLY_TO)
      if (![...to, ...cc].some(contactAt)) throw new Error("This thread has none of this account's contacts on it.")
    }

    // 8.
    const attachments = await Promise.all([...files, ...added].map(async f => {
      const { data, error } = await storage.download(f.path)
      if (error || !data) throw new Error(`Could not read ${f.name}. Try again.`)
      return { name: f.name, contentType: f.content_type, data: Buffer.from(await data.arrayBuffer()) }
    }))

    // 9. Every copy is filled before the first one goes, so a refusal never leaves a partial send.
    const fill = (contactName: string) => {
      const values = fillInValues({ ...base, contactName, senderName })
      const s = fillSubject(subject, values), b = fillHtml(body, values)
      if (s.missing.length || b.missing.length || hasFillIns(b.html, s.subject)) throw new Error(UNFILLED)
      return { subject: s.subject, html: b.html }
    }
    // `id` keys the result; `name` is null when a Reply all goes to several people; `contactEmails` are the account contacts it reaches.
    type Outgoing = { id: string; name: string | null; to: string; cc: string[]; contactEmails: string[]; subject: string; html: string }
    let messages: Outgoing[]
    if (replyAll) {
      const onThread = [...to, ...cc].filter(contactAt)
      // Contact-name fill-ins come from the first To recipient who is a contact; with none, they stay unfilled and are refused.
      const lead = to.map(contactAt).find(Boolean)
      messages = [{ id: (lead ?? contactAt(onThread[0]))!.id, name: null, to: to.join(', '), cc, contactEmails: onThread, ...fill(lead?.name ?? '') }]
    } else {
      messages = contacts.map(c => {
        const email = (c.email as string).trim()
        return { id: c.id as string, name: c.name as string, to: email, cc: [], contactEmails: [email], ...fill(c.name) }
      })
    }
    const account = input.kind === 'client' ? { client_id: input.accountId } : { trial_id: input.accountId }
    const results: SendResult[] = []
    let companyIds: Promise<string[]> | null = null
    for (const m of messages) {
      const text = htmlToPlainText(m.html)
      const inlined = extractInlineImages(m.html)
      const raw = buildMime({
        from: `${senderName} <${fromEmail}>`, to: m.name ? `${m.name} <${m.to}>` : m.to, cc: m.cc.join(', '), subject: m.subject,
        html: inlined.html, text, inline: inlined.inline, attachments, ...reply,
      })
      const { data: row, error: rowError } = await db.from('sent_emails').insert({
        ...account, sender_id: user.id, sender_email: fromEmail, to_name: m.name, to_email: m.to, cc_emails: m.cc, gmail_thread_id: thread?.id ?? null,
        subject: m.subject, body_html: withoutImages(m.html),
        template_id: template?.id ?? null, template_name: template?.name ?? null, attachment_names: attachments.map(a => a.name), status: 'sending',
      }).select('id').single()
      // An email that could not be recorded is not sent.
      if (rowError || !row) { results.push({ contactId: m.id, status: 'failed', error: 'Could not record the email, so it was not sent.', hubspot: 'not_linked' }); continue }
      try {
        const sent = await sendRaw(token, raw, thread?.id)
        await db.from('sent_emails').update({ status: 'sent', gmail_message_id: sent.id, sent_at: new Date().toISOString(), hubspot_status: dealId ? null : 'not_linked' }).eq('id', row.id)
      } catch (e) {
        const reason = e instanceof Error ? e.message : 'Gmail send failed.'
        await db.from('sent_emails').update({ status: 'failed', error: reason }).eq('id', row.id)
        results.push({ contactId: m.id, status: 'failed', error: reason, hubspot: 'not_linked' })
        continue
      }
      let hubspot: SendResult['hubspot'] = 'not_linked'
      if (dealId) {
        // A HubSpot failure never fails the send; the record shows "Not logged in HubSpot".
        try {
          companyIds ??= getDeal(dealId).then(d => d.companyIds)
          const contactIds = await Promise.all(m.contactEmails.map(e => findContactIdByEmail(e).catch(() => null)))
          const hubspotId = await createEmail({
            dealId, companyIds: await companyIds, contactIds: contactIds.filter((id): id is string => !!id),
            subject: m.subject, html: withoutImages(m.html), text, fromEmail, toEmail: m.to, at: new Date().toISOString(),
          })
          await db.from('sent_emails').update({ hubspot_status: 'logged', hubspot_email_id: hubspotId }).eq('id', row.id)
          hubspot = 'logged'
        } catch {
          await db.from('sent_emails').update({ hubspot_status: 'failed' }).eq('id', row.id)
          hubspot = 'failed'
        }
      }
      results.push({ contactId: m.id, status: 'sent', hubspot })
    }

    // 10. Added files are kept while any email failed, so the sender can retry with them.
    if (added.length && results.every(r => r.status === 'sent')) {
      const { error } = await storage.remove(added.map(f => f.path))
      if (error) console.error('Sent email uploads could not be removed:', error.message)
    }
    // 11.
    if (input.kind === 'client') {
      for (const m of messages.filter(m => results.some(r => r.contactId === m.id && r.status === 'sent'))) {
        await logAction(session, input.accountId, 'sent an email', `${m.subject} to ${m.name ?? m.to}`)
      }
    }
    revalidatePath(input.kind === 'client' ? `/clients/${input.accountId}` : `/trial/${input.accountId}`)
    return { results }
  } catch (e) { return { results: [], ...actionError(e) } }
}
