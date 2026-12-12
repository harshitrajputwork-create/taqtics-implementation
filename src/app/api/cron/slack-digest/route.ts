import type { NextRequest } from 'next/server'
import { format } from 'date-fns'
import { createAdminClient } from '@/lib/supabase/admin'
import { APP_URL } from '@/lib/email'
import { sendSlackDm, slackConfigured, slackUserIds } from '@/lib/slack'
import { webhookSecret } from '@/lib/submission-webhook'
import { buildSlackDigest, validDigestKey, type DigestMention, type DigestTrial } from '@/lib/slack-digest'
import { isRunning, quietDays } from '@/lib/trials'

/** The digest goes out from 18:00 IST; a scheduler that starts hours late doesn't send a stale one next morning. */
const DIGEST_FROM_HOUR_IST = 18
const istNow = (now: Date) => new Date(now.getTime() + 330 * 60_000)

/** Vercel Cron calls this with GET and `Authorization: Bearer <CRON_SECRET>` (vercel.json, 19:00 IST). */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'Unknown key' }, { status: 401 })
  return sendDigest({ dry: false, force: false })
}

/**
 * The evening digest: each admin and member gets a Slack DM with their mentions from the last
 * 24 hours and the submissions on every running free trial. Nobody gets one with nothing in it.
 * Vercel Cron (GET) is the main trigger; .github/workflows/slack-digest.yml (POST) is the backup.
 * Either way it goes out once an IST day, from 18:00. ?dry=1 reports without sending; ?force=1
 * (a manual run) sends at any hour, even if today's went out.
 */
export async function POST(request: NextRequest) {
  if (!validDigestKey(request.headers.get('x-digest-key'), webhookSecret())) return Response.json({ error: 'Unknown key' }, { status: 401 })
  const params = request.nextUrl.searchParams
  return sendDigest({ dry: params.has('dry'), force: params.has('force') })
}

async function sendDigest({ dry, force }: { dry: boolean; force: boolean }) {
  if (!slackConfigured()) return Response.json({ error: 'SLACK_BOT_TOKEN is not set' }, { status: 503 })
  const db = createAdminClient()
  const now = new Date()
  if (!dry && !force) {
    const ist = istNow(now)
    if (ist.getUTCHours() < DIGEST_FROM_HOUR_IST) return Response.json({ skipped: `Not sent: it is ${ist.toISOString().slice(11, 16)} IST and the digest goes out from ${DIGEST_FROM_HOUR_IST}:00.` })
    const { data: last } = await db.from('system_runs').select('ran_at').eq('job', 'slack-digest').maybeSingle()
    const lastAt = (last as { ran_at: string } | null)?.ran_at
    // Only an evening send counts: a manual one earlier in the day doesn't stop the evening digest.
    const lastIst = lastAt ? istNow(new Date(lastAt)) : null
    if (lastIst && lastIst.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && lastIst.getUTCHours() >= DIGEST_FROM_HOUR_IST) return Response.json({ skipped: 'Not sent: today\'s digest already went out.' })
  }
  const since = new Date(now.getTime() - 24 * 3600_000).toISOString()
  const istToday = istNow(now) // the server runs in UTC; India's date decides Running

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
