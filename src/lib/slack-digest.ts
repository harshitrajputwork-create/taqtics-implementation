// The morning digest each person gets as a Slack direct message from the Taqtics Accounts Tracker app:
// who mentioned them, and the submissions on every free trial that is running. Tuesday to Friday it
// covers yesterday; on Monday it is a weekly summary of last week.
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
/** One running trial. `count` is its submissions in the digest's period (yesterday, or last week); `before` the week before, weekly only. */
export type DigestTrial = { id: string; name: string; count: number; total: number; lastAt: string | null; sales: string | null; impl: string | null; quiet?: number | null; before?: number | null; endsOn?: string | null }
/** Daily: Tuesday to Friday mornings, covering yesterday. Weekly: Monday morning, covering last week. */
export type DigestKind = 'daily' | 'weekly'

/** Trials listed in one digest; past this the rest are counted, not listed. */
export const MAX_TRIAL_CARDS = 20
/** Slack shows a section's fields two to a row and allows 10 per section. */
const FIELDS_PER_SECTION = 10

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function ago(iso: string, now: Date): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000))
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

/** A trial's cell in the grid: name, its numbers on one line, then its team. */
function trialCell(t: DigestTrial, kind: DigestKind, appUrl: string, now: Date): string {
  const period = kind === 'weekly' ? 'last week' : 'yesterday'
  const quiet = t.quiet ? `  ·  *Quiet ${t.quiet} days*` : ''
  const was = kind === 'weekly' && t.before != null ? ` (week before ${t.before})` : ''
  const numbers = [t.count ? `*${t.count}* ${period}${was}` : `None ${period}${was}`, `${t.total} so far`]
  if (!t.count && t.lastAt) numbers.push(`last ${ago(t.lastAt, now)}`)
  const team = [t.sales && `Sales ${esc(t.sales)}`, t.impl && `Impl ${esc(t.impl)}`].filter(Boolean).join(' · ') || 'No team set'
  return `*<${appUrl}/trial/${t.id}|${esc(t.name)}>*${quiet}\n${numbers.join(' · ')}\n${team}`
}

/**
 * One person's digest. Null when there is nothing to tell them: no mentions and no running trial.
 * Running trials are a compact grid, two to a row, busiest first, including those with none, so a quiet trial shows.
 */
export function buildSlackDigest({ kind = 'daily', dateLabel, mentionsLabel = 'Mentions', mentions, trials, appUrl, now = new Date() }: { kind?: DigestKind; dateLabel: string; mentionsLabel?: string; mentions: DigestMention[]; trials: DigestTrial[]; appUrl: string; now?: Date }) {
  if (!mentions.length && !trials.length) return null
  const title = `${kind === 'weekly' ? 'Your weekly summary' : 'Your tracker digest'} · ${dateLabel}`
  const period = kind === 'weekly' ? 'last week' : 'yesterday'
  const blocks: unknown[] = [{ type: 'header', text: { type: 'plain_text', text: title } }]
  const text: string[] = [title]

  if (mentions.length) {
    const lines = mentions.slice(0, 15).map(m => {
      const preview = (m.preview ?? '').replace(/\s+/g, ' ').trim().slice(0, 140)
      return `• *${esc(m.actor_name ?? 'Someone')}* on <${appUrl}${m.link_path}|${esc(m.client_name ?? 'an account')}>${preview ? `: ${esc(preview)}` : ''}`
    })
    if (mentions.length > 15) lines.push(`…and ${mentions.length - 15} more in the tracker`)
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*${mentionsLabel} (${mentions.length})*\n${lines.join('\n')}` } })
    text.push(`${plural(mentions.length, 'mention')}`)
  }

  if (trials.length) {
    const sorted = [...trials].sort((a, b) => b.count - a.count || b.total - a.total || a.name.localeCompare(b.name))
    const periodTotal = trials.reduce((n, t) => n + t.count, 0)
    const none = trials.filter(t => !t.count).length
    const quiet = trials.filter(t => t.quiet).length
    // One summary line, then the grid.
    const summary = [`*${plural(trials.length, 'running free trial')}*`, `*${periodTotal}* submissions ${period}`]
    if (kind === 'weekly') {
      const before = trials.reduce((n, t) => n + (t.before ?? 0), 0)
      summary[1] += ` (week before ${before})`
    }
    summary.push(`${none} with none`, `${quiet} quiet over 4 days`)
    const lines = [summary.join('  ·  ')]
    if (kind === 'weekly') {
      const ending = sorted.filter(t => t.endsOn).sort((a, b) => a.endsOn!.localeCompare(b.endsOn!))
      if (ending.length) lines.push(`*Ending this week:* ${ending.map(t => `${esc(t.name)} (${t.endsOn})`).join(', ')}`)
    }
    blocks.push({ type: 'divider' })
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } })
    const cells = sorted.slice(0, MAX_TRIAL_CARDS).map(t => ({ type: 'mrkdwn', text: trialCell(t, kind, appUrl, now) }))
    for (let i = 0; i < cells.length; i += FIELDS_PER_SECTION) blocks.push({ type: 'section', fields: cells.slice(i, i + FIELDS_PER_SECTION) })
    if (sorted.length > MAX_TRIAL_CARDS) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `…and ${sorted.length - MAX_TRIAL_CARDS} more running trials. <${appUrl}/trial|See them all>` } })
    text.push(`${plural(periodTotal, 'submission')} ${period} on ${plural(trials.length, 'running trial')}`)
  }
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `Submissions by @taqtics.co users aren't counted. <${appUrl}/trial|Open free trials>` }] })
  return { text: text.join(' · '), blocks }
}
