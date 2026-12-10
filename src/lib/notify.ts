import { after } from 'next/server'
import { plainText } from './rich-text'
import { sendSlackMention, slackConfigured } from './slack'
import { APP_URL } from './email'
// Server-side helper for creating @mention notifications. Imported only from
// 'use server' action files — never called directly from client components.

export async function notifyMentions(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  mentionedIds: string[],
  actorId: string,
  actorName: string,
  opts: {
    // Exactly one of these should be set — notifications.client_id and
    // .trial_account_id each carry their own FK, so a trial account's id
    // must never be written into client_id (it isn't a row in clients).
    clientId?: string
    trialAccountId?: string
    clientName: string
    context: string
    preview: string
    linkPath: string
  },
) {
  const targets = [...new Set(mentionedIds)].filter((id) => id && id !== actorId)
  if (targets.length === 0) return

  const rows = targets.map((recipient_id) => ({
    recipient_id,
    actor_id: actorId,
    actor_name: actorName,
    type: 'mention' as const,
    client_id: opts.clientId ?? null,
    trial_account_id: opts.trialAccountId ?? null,
    client_name: opts.clientName,
    context: opts.context,
    preview: plainText(opts.preview).slice(0, 160),
    link_path: opts.linkPath,
  }))

  const { error } = await supabase.from('notifications').insert(rows)
  // The note has already been saved. Do not turn notification failure into a
  // failed save that invites people to submit the same note twice.
  if (error) console.error('Mention notifications could not be saved:', error.message)

  // Each person mentioned also gets a Slack direct message, sent after the response so saving stays fast.
  if (!slackConfigured()) return
  const { data: people, error: peopleError } = await supabase.from('profiles').select('id, email').in('id', targets)
  if (peopleError) { console.error('Slack mentions: recipients could not be read:', peopleError.message); return }
  const emails = ((people ?? []) as { email: string | null }[]).map(p => p.email).filter((e): e is string => !!e)
  if (!emails.length) return
  const message = { actorName, accountName: opts.clientName, context: opts.context, preview: plainText(opts.preview), url: `${APP_URL}${opts.linkPath}` }
  after(() => Promise.all(emails.map(email => sendSlackMention({ email, ...message }))))
}
