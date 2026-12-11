// The evening digest each person gets as a Slack direct message from the Taqtics Accounts Tracker app:
// who mentioned them in the last 24 hours, and the submissions on every free trial that is running.
// Built here without Slack or the database so it can be tested.
import { createHmac, timingSafeEqual } from 'node:crypto'

/** The key the scheduled job sends to /api/cron/slack-digest, made from the same secret as the webhook URLs. */
export const digestKey = (secret: string) => createHmac('sha256', secret).update('taqtics-slack-digest:v1').digest('hex').slice(0, 40)

export function validDigestKey(given: string | null, secret: string | null): boolean {
  if (!given || !secret) return false
  const a = Buffer.from(given), b = Buffer.from(digestKey(secret))
  return a.length === b.length && timingSafeEqual(a, b)
}

export type DigestMention = { actor_name: string | null; client_name: string | null; preview: string | null; link_path: string; context: string | null }
export type DigestTrial = { id: string; name: string; today: number; total: number; lastAt: string | null; sales: string | null; impl: string | null; quiet?: number | null }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function ago(iso: string, now: Date): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000))
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

/**
 * One person's digest. Null when there is nothing to tell them: no mentions and no running trial.
 * Running trials are listed busiest first, including those with none today, so a quiet trial shows.
 */
export function buildSlackDigest({ dateLabel, mentions, trials, appUrl, now = new Date() }: { dateLabel: string; mentions: DigestMention[]; trials: DigestTrial[]; appUrl: string; now?: Date }) {
  if (!mentions.length && !trials.length) return null
  const blocks: unknown[] = [{ type: 'header', text: { type: 'plain_text', text: `Your tracker digest · ${dateLabel}` } }]
  const text: string[] = [`Your tracker digest · ${dateLabel}`]

  if (mentions.length) {
    const lines = mentions.slice(0, 15).map(m => {
      const preview = (m.preview ?? '').replace(/\s+/g, ' ').trim().slice(0, 140)
      return `• *${esc(m.actor_name ?? 'Someone')}* on <${appUrl}${m.link_path}|${esc(m.client_name ?? 'an account')}>${preview ? `: ${esc(preview)}` : ''}`
    })
    if (mentions.length > 15) lines.push(`…and ${mentions.length - 15} more in the tracker`)
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Mentions (${mentions.length})*\n${lines.join('\n')}` } })
    text.push(`${plural(mentions.length, 'mention')}`)
  }

  if (trials.length) {
    const sorted = [...trials].sort((a, b) => b.today - a.today || b.total - a.total || a.name.localeCompare(b.name))
    const todayTotal = trials.reduce((n, t) => n + t.today, 0)
    const lines = sorted.map(t => {
      const team = [t.sales && `Sales ${esc(t.sales)}`, t.impl && `Impl ${esc(t.impl)}`].filter(Boolean).join(', ')
      const counts = t.today ? `*${t.today} today* · ${t.total} so far` : `none today · ${t.total} so far`
      const quiet = t.quiet ? ` · *Quiet ${t.quiet} days*` : ''
      return `• <${appUrl}/trial/${t.id}|${esc(t.name)}>: ${counts}${t.lastAt ? ` · last ${ago(t.lastAt, now)}` : ''}${quiet}${team ? ` · ${team}` : ''}`
    })
    blocks.push({ type: 'divider' })
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Running free trials: ${plural(todayTotal, 'submission')} in the last 24 hours*\n${lines.join('\n')}` } })
    text.push(`${plural(todayTotal, 'submission')} on ${plural(trials.length, 'running trial')}`)
  }
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `Submissions by @taqtics.co users aren't counted. <${appUrl}/trial|Open free trials>` }] })
  return { text: text.join(' · '), blocks }
}
