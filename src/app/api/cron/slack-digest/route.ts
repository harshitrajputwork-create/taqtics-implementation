import type { NextRequest } from 'next/server'
import { format, parseISO } from 'date-fns'
import { createAdminClient } from '@/lib/supabase/admin'
import { APP_URL } from '@/lib/email'
import { sendSlackDm, slackConfigured, slackUserIds } from '@/lib/slack'
import { webhookSecret } from '@/lib/submission-webhook'
import { buildSlackDigest, validDigestKey, type DigestKind, type DigestMention, type DigestTrial } from '@/lib/slack-digest'
import { isRunning, quietDays, trialEndsOn } from '@/lib/trials'

/** The digest goes out from 09:00 IST (Vercel Cron calls at 09:45); a run that starts late still sends that day's. */
const DIGEST_FROM_HOUR_IST = 9
const DAY = 864e5
const istNow = (now: Date) => new Date(now.getTime() + 330 * 60_000)
/** Midnight in India, as a real instant. */
const istMidnight = (now: Date) => { const ist = istNow(now); return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60_000) }

/** Vercel Cron calls this with GET and `Authorization: Bearer <CRON_SECRET>` (vercel.json, 09:45 IST, Monday to Friday). */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'Unknown key' }, { status: 401 })
  return sendDigest({ dry: false, force: false, kind: null })
}

/**
 * The morning digest: each admin and member gets a Slack DM with their mentions and the submissions
 * on every running free trial. Monday is a weekly summary of last week (Monday to Sunday); Tuesday to
 * Friday cover yesterday. Nothing at the weekend. Nobody gets one with nothing in it.
 * Vercel Cron (GET) is the main trigger; .github/workflows/slack-digest.yml (POST) is the backup.
 * Either way it goes out once an IST day, from 09:00. ?dry=1 reports without sending; ?force=1
 * (a manual run) sends at any hour or day, even if today's went out; ?kind=daily|weekly picks one.
 */
export async function POST(request: NextRequest) {
  if (!validDigestKey(request.headers.get('x-digest-key'), webhookSecret())) return Response.json({ error: 'Unknown key' }, { status: 401 })
  const params = request.nextUrl.searchParams
  const kind = params.get('kind')
  return sendDigest({ dry: params.has('dry'), force: params.has('force'), kind: kind === 'daily' || kind === 'weekly' ? kind : null })
}

async function sendDigest({ dry, force, kind: asked }: { dry: boolean; force: boolean; kind: DigestKind | null }) {
  if (!slackConfigured()) return Response.json({ error: 'SLACK_BOT_TOKEN is not set' }, { status: 503 })
  const db = createAdminClient()
  const now = new Date()
  const ist = istNow(now)
  const weekday = ist.getUTCDay() // 0 Sunday … 6 Saturday, in India
  if (!dry && !force) {
    if (weekday === 0 || weekday === 6) return Response.json({ skipped: 'Not sent: no digest at the weekend; Monday\'s weekly summary covers it.' })
    if (ist.getUTCHours() < DIGEST_FROM_HOUR_IST) return Response.json({ skipped: `Not sent: it is ${ist.toISOString().slice(11, 16)} IST and the digest goes out from ${DIGEST_FROM_HOUR_IST}:00.` })
    const { data: last } = await db.from('system_runs').select('ran_at').eq('job', 'slack-digest').maybeSingle()
    const lastAt = (last as { ran_at: string } | null)?.ran_at
    // Only a morning send counts: a manual one before 09:00 doesn't stop the day's digest.
    const lastIst = lastAt ? istNow(new Date(lastAt)) : null
    if (lastIst && lastIst.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && lastIst.getUTCHours() >= DIGEST_FROM_HOUR_IST) return Response.json({ skipped: 'Not sent: today\'s digest already went out.' })
  }
  const kind: DigestKind = asked ?? (weekday === 1 ? 'weekly' : 'daily')
  // Periods are whole days in India. Daily: yesterday. Weekly: last Monday to Sunday, and the week before for comparison.
  const today = istMidnight(now)
  const from = new Date(today.getTime() - (kind === 'weekly' ? 7 : 1) * DAY)
  const before = new Date(from.getTime() - 7 * DAY)
  // Mentions: each day's daily covers the day before; Monday's covers Friday to Sunday, which no daily did.
  const mentionsFrom = kind === 'weekly' ? new Date(today.getTime() - 3 * DAY) : from
  const istToday = ist // the server runs in UTC; India's date decides Running

  const [{ data: profiles, error: pe }, { data: trialRows, error: te }] = await Promise.all([
    db.from('profiles').select('id, email, role').in('role', ['admin', 'member']).not('email', 'is', null),
    db.from('trial_accounts').select('id, name, status, trial_start_date, trial_end_date, trial_period_days, sales_spoc, owner:profiles!owner_id(full_name)'),
  ])
  if (pe || te) return Response.json({ error: 'Could not read the workspace' }, { status: 500 })

  const running = (trialRows ?? []).filter(t => isRunning(t as Parameters<typeof isRunning>[0], istToday))
  const weekEnd = format(new Date(ist.getTime() + 6 * DAY), 'yyyy-MM-dd')
  const todayIso = format(ist, 'yyyy-MM-dd')
  const trials: DigestTrial[] = []
  if (running.length) {
    const { data: subs, error } = await db.from('trial_submissions').select('trial_account_id, received_at').in('trial_account_id', running.map(t => t.id)).eq('internal', false)
    if (error) return Response.json({ error: 'Could not read submissions' }, { status: 500 })
    const inRange = (at: string, a: Date, b: Date) => { const t = Date.parse(at); return t >= a.getTime() && t < b.getTime() }
    for (const t of running) {
      const mine = (subs ?? []).filter(s => s.trial_account_id === t.id)
      const lastAt = mine.reduce<string | null>((max, s) => !max || s.received_at > max ? s.received_at : max, null)
      const endsOn = trialEndsOn(t as Parameters<typeof trialEndsOn>[0])
      trials.push({ id: t.id, name: t.name, count: mine.filter(s => inRange(s.received_at, from, today)).length, total: mine.length, lastAt,
        sales: t.sales_spoc ?? null, impl: (t.owner as unknown as { full_name: string | null } | null)?.full_name ?? null,
        quiet: quietDays(t as Parameters<typeof quietDays>[0], lastAt, now, istToday),
        before: kind === 'weekly' ? mine.filter(s => inRange(s.received_at, before, from)).length : null,
        endsOn: kind === 'weekly' && endsOn && endsOn >= todayIso && endsOn <= weekEnd ? format(parseISO(endsOn), 'EEE d MMM') : null })
    }
  }

  const people = (profiles ?? []) as { id: string; email: string }[]
  const { data: mentionRows } = await db.from('notifications').select('recipient_id, actor_name, client_name, preview, link_path, context, created_at')
    .eq('type', 'mention').gte('created_at', mentionsFrom.toISOString()).lt('created_at', today.toISOString()).in('recipient_id', people.map(p => p.id)).order('created_at', { ascending: true })
  const ids = await slackUserIds(people.map(p => p.email))
  const lastDay = istNow(new Date(today.getTime() - DAY))
  const dateLabel = kind === 'weekly' ? `${format(istNow(from), 'd MMM')} – ${format(lastDay, 'd MMM')}` : format(ist, 'EEE d MMM')
  const mentionsLabel = kind === 'weekly' ? 'Mentions since Friday' : 'Mentions yesterday'

  let sent = 0, skipped = 0, notInSlack = 0
  for (const p of people) {
    const slackId = ids.get(p.email.toLowerCase())
    if (!slackId) { notInSlack++; continue }
    const mentions = ((mentionRows ?? []) as (DigestMention & { recipient_id: string })[]).filter(m => m.recipient_id === p.id)
    const message = buildSlackDigest({ kind, dateLabel, mentionsLabel, mentions, trials, appUrl: APP_URL, now })
    if (!message) { skipped++; continue }
    if (dry || await sendSlackDm(slackId, message)) sent++
  }
  const result = { dry, kind, runningTrials: trials.length, submissions: trials.reduce((n, t) => n + t.count, 0), quietTrials: trials.filter(t => t.quiet).length, sent, skipped, notInSlack }
  // Saved for Settings → Health; a dry run is only a check, so it isn't.
  if (!dry) {
    const missing = people.filter(p => !ids.get(p.email.toLowerCase())).map(p => p.email)
    await db.from('system_runs').upsert({ job: 'slack-digest', ran_at: now.toISOString(), ok: true, summary: `${kind === 'weekly' ? 'Weekly summary' : 'Daily digest'}: sent to ${sent}, nothing to send for ${skipped}, not in Slack ${notInSlack}`, details: { ...result, notInSlackEmails: missing } })
      .then(({ error }) => { if (error) console.error('system_runs', error.message) })
  }
  return Response.json(result)
}
