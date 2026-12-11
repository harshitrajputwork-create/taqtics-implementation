import { after, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { emailAlternatives, slackPerson, slackPermalink, verifySlackRequest } from '@/lib/slack'
import { mentionedSlackIds, slackNoteAction, slackTextToNote, slackTsToIso, threadLinkSuffix, type SlackNoteAction } from '@/lib/slack-notes'

/**
 * Slack's Events API (message.channels / message.groups). A person's reply in a Slack thread that
 * an account links to is saved as a note on that account; editing or deleting it in Slack does the
 * same here. Every request must carry Slack's signature (SLACK_SIGNING_SECRET). Slack wants an
 * answer within 3 seconds, so the work happens after the reply.
 */
export async function POST(request: NextRequest) {
  const body = await request.text()
  if (!verifySlackRequest(body, request.headers.get('x-slack-request-timestamp'), request.headers.get('x-slack-signature'), process.env.SLACK_SIGNING_SECRET)) {
    return Response.json({ error: 'Bad signature' }, { status: 401 })
  }
  let payload: { type?: string; challenge?: string; event?: Parameters<typeof slackNoteAction>[0] }
  try { payload = JSON.parse(body) } catch { return Response.json({ error: 'Expected JSON' }, { status: 400 }) }
  if (payload.type === 'url_verification') return Response.json({ challenge: payload.challenge })
  const action = slackNoteAction(payload.event)
  if (action.kind !== 'ignore') after(() => applySlackNote(action).catch(e => console.error('slack_note_failed', e instanceof Error ? e.message : 'unknown')))
  return Response.json({ ok: true })
}

async function applySlackNote(action: Exclude<SlackNoteAction, { kind: 'ignore' }>) {
  const db = createAdminClient()
  const key = `${action.channel}/${action.ts}`
  if (action.kind === 'delete') {
    const { data } = await db.from('client_notes').delete().eq('slack_message', key).select('client_id, trial_account_id')
    for (const n of data ?? []) refresh(n)
    return
  }
  const text = await noteText(action.text)
  if (action.kind === 'edit') {
    if (!text) return
    const { data } = await db.from('client_notes').update({ content: text }).eq('slack_message', key).select('client_id, trial_account_id')
    for (const n of data ?? []) refresh(n)
    return
  }

  // Which account links to this thread.
  const suffix = threadLinkSuffix(action.channel, action.threadTs)
  const [{ data: trials }, { data: clients }] = await Promise.all([
    db.from('trial_accounts').select('id').like('slack_thread_url', `%${suffix}`),
    db.from('clients').select('id').like('slack_thread_url', `%${suffix}`),
  ])
  const account = trials?.[0] ? { trial_account_id: trials[0].id as string, client_id: null } : clients?.[0] ? { client_id: clients[0].id as string, trial_account_id: null } : null
  if (!account) return

  const person = await slackPerson(action.user)
  if (person.bot) return
  // Matched on either Taqtics domain: Slack may hold name@taqtics.in for name@taqtics.co here.
  const profile = person.email
    ? ((await db.from('profiles').select('id, full_name, email').in('email', emailAlternatives(person.email)).limit(1)).data?.[0] ?? null) as { id: string; full_name: string | null; email: string } | null
    : null
  const content = text || (action.hasFiles ? 'Shared a file in Slack.' : '')
  if (!content) return
  const { error } = await db.from('client_notes').insert({
    ...account,
    author_id: profile?.id ?? null,
    author_name: profile?.full_name || profile?.email || person.name,
    content,
    is_personal: false,
    slack_message: key,
    slack_url: await slackPermalink(action.channel, action.ts),
    created_at: slackTsToIso(action.ts),
  })
  // 23505: Slack retried an event already saved.
  if (error && error.code !== '23505') throw new Error(error.message)
  refresh(account)
}

async function noteText(raw: string): Promise<string> {
  const names = new Map<string, string>()
  await Promise.all(mentionedSlackIds(raw).map(async id => { try { names.set(id, (await slackPerson(id)).name) } catch { /* unknown user */ } }))
  return slackTextToNote(raw, names).slice(0, 10000)
}

function refresh(n: { client_id: string | null; trial_account_id: string | null }) {
  if (n.trial_account_id) revalidatePath(`/trial/${n.trial_account_id}`)
  if (n.client_id) revalidatePath(`/clients/${n.client_id}`)
}
