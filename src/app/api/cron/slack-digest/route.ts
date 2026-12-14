import type { NextRequest } from 'next/server'
import { format } from 'date-fns'
import { createAdminClient } from '@/lib/supabase/admin'
import { APP_URL } from '@/lib/email'
import { sendSlackDm, slackConfigured, slackUserIds } from '@/lib/slack'
import { webhookSecret } from '@/lib/submission-webhook'
import { buildSlackDigest, validDigestKey, type DigestMention, type DigestTrial } from '@/lib/slack-digest'
import { isRunning, quietDays } from '@/lib/trials'

/**
 * The evening digest (.github/workflows/slack-digest.yml calls this at 19:00 IST): each admin and
 * member gets a Slack DM with their mentions from the last 24 hours and the submissions on every
 * running free trial. Nobody gets one with nothing in it. ?dry=1 reports without sending.
 */
export async function POST(request: NextRequest) {
  if (!validDigestKey(request.headers.get('x-digest-key'), webhookSecret())) return Response.json({ error: 'Unknown key' }, { status: 401 })
  if (!slackConfigured()) return Response.json({ error: 'SLACK_BOT_TOKEN is not set' }, { status: 503 })
  const dry = request.nextUrl.searchParams.has('dry')
  const db = createAdminClient()
  const now = new Date()
  const since = new Date(now.getTime() - 24 * 3600_000).toISOString()
  const istToday = new Date(now.getTime() + 330 * 60_000) // the server runs in UTC; India's date decides Running

  const [{ data: profiles, error: pe }, { data: trialRows, error: te }] = await Promise.all([
    db.from('profiles').select('id, email, role').in('role', ['admin', 'member']).not('email', 'is', null),
    db.from('trial_accounts').select('id, name, status, trial_start_date, trial_end_date, trial_period_days, sales_spoc, owner:profiles!owner_id(full_name)'),
  ])
  if (pe || te) return Response.json({ error: 'Could not read the workspace' }, { status: 500 })

  const running = (trialRows ?? []).filter(t => isRunning(t as Parameters<typeof isRunning>[0], istToday))
  const trials: DigestTrial[] = []
  if (running.length) {
    const { data: subs, error } = await db.from('trial_submissions').select('trial_account_id, received_at').in('trial_account_id', running.map(t => t.id)).eq('internal', false)
    if (error) return Response.json({ error: 'Could not read submissions' }, { status: 500 })
    for (const t of running) {
      const mine = (subs ?? []).filter(s => s.trial_account_id === t.id)
      const lastAt = mine.reduce<string | null>((max, s) => !max || s.received_at > max ? s.received_at : max, null)
      trials.push({ id: t.id, name: t.name, today: mine.filter(s => s.received_at >= since).length, total: mine.length, lastAt, sales: t.sales_spoc ?? null, impl: (t.owner as unknown as { full_name: string | null } | null)?.full_name ?? null,
        quiet: quietDays(t as Parameters<typeof quietDays>[0], lastAt, now, istToday) })
    }
  }

  const people = (profiles ?? []) as { id: string; email: string }[]
  const { data: mentionRows } = await db.from('notifications').select('recipient_id, actor_name, client_name, preview, link_path, context, created_at')
    .eq('type', 'mention').gte('created_at', since).in('recipient_id', people.map(p => p.id)).order('created_at', { ascending: true })
  const ids = await slackUserIds(people.map(p => p.email))
  const dateLabel = format(istToday, 'EEE d MMM')

  let sent = 0, skipped = 0, notInSlack = 0
  for (const p of people) {
    const slackId = ids.get(p.email.toLowerCase())
    if (!slackId) { notInSlack++; continue }
    const mentions = ((mentionRows ?? []) as (DigestMention & { recipient_id: string })[]).filter(m => m.recipient_id === p.id)
    const message = buildSlackDigest({ dateLabel, mentions, trials, appUrl: APP_URL, now })
    if (!message) { skipped++; continue }
    if (dry || await sendSlackDm(slackId, message)) sent++
  }
  const result = { dry, runningTrials: trials.length, submissions24h: trials.reduce((n, t) => n + t.today, 0), quietTrials: trials.filter(t => t.quiet).length, sent, skipped, notInSlack }
  // Saved for Settings → Health; a dry run is only a check, so it isn't.
  if (!dry) {
    const missing = people.filter(p => !ids.get(p.email.toLowerCase())).map(p => p.email)
    await db.from('system_runs').upsert({ job: 'slack-digest', ran_at: now.toISOString(), ok: true, summary: `Sent to ${sent}, nothing to send for ${skipped}, not in Slack ${notInSlack}`, details: { ...result, notInSlackEmails: missing } })
      .then(({ error }) => { if (error) console.error('system_runs', error.message) })
  }
  return Response.json(result)
}
