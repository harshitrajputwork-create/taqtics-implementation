import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { APP_URL, esc, sendEmail } from '@/lib/email'
import { webhookKey } from '@/lib/submissions'
import recipients from '../../config/submission-emails.json'

/**
 * The secret behind each account's webhook key. TAQTICS_WEBHOOK_SECRET when set; otherwise derived
 * from the service key, so the webhook works with no extra setup. Changing it changes every URL.
 */
export function webhookSecret(): string | null {
  const own = process.env.TAQTICS_WEBHOOK_SECRET?.trim()
  if (own) return own
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY
  return service ? `service:${service}` : null
}

/** The URL to paste in Taqtics (Admin config → Webhook Configurations → PROCESS Settings) for one account. */
export function webhookUrl(subdomain: string): string | null {
  const secret = webhookSecret()
  return secret ? `${APP_URL}/api/webhooks/taqtics?account=${subdomain}&key=${webhookKey(subdomain, secret)}` : null
}

/** The addresses in config/submission-emails.json, or everyone with a tracker login when it lists none. */
async function submissionRecipients(db: ReturnType<typeof createAdminClient>): Promise<string[]> {
  const listed = (recipients.to as string[]).map(e => e.trim()).filter(Boolean)
  if (listed.length) return listed
  const { data } = await db.from('profiles').select('email').not('email', 'is', null)
  return [...new Set(((data ?? []) as { email: string | null }[]).map(p => p.email).filter((e): e is string => !!e))]
}

interface Matched { trial_account_id: string; process_title: string | null; store_name: string | null; user_name: string | null; compliance: number | null }

/**
 * Emails the team when a trial gets its first submission from the client (not anyone@taqtics.co). Later ones go in the next morning's digest.
 * Sent to config/submission-emails.json, else to everyone in the workspace (sales and implementation).
 */
export async function alertFirstSubmission(submissionId: string) {
  try {
    const db = createAdminClient()
    // Submissions by anyone@taqtics.co (setup and testing) never send an email, nor count as a trial's first.
    const { data: matches } = await db.from('trial_submissions').select('trial_account_id, process_title, store_name, user_name, compliance').eq('id', submissionId).eq('internal', false)
    for (const m of (matches ?? []) as Matched[]) {
      const { count } = await db.from('trial_submissions').select('id', { count: 'exact', head: true }).eq('trial_account_id', m.trial_account_id).eq('internal', false)
      if (count !== 1) continue
      const [{ data: trial }, to] = await Promise.all([
        db.from('trial_accounts').select('name, sales_spoc, owner:profiles!owner_id(full_name)').eq('id', m.trial_account_id).maybeSingle(),
        submissionRecipients(db),
      ])
      if (!trial || !to.length) continue
      const owner = (trial.owner as unknown as { full_name: string | null } | null)?.full_name
      const what = [m.process_title, m.store_name && `at ${m.store_name}`, m.user_name && `by ${m.user_name}`].filter(Boolean).join(' ') || 'A checklist'
      const link = `${APP_URL}/trial/${m.trial_account_id}`
      const lines = [`${trial.name} made its first submission in the free trial.`, what + (m.compliance != null ? ` · ${m.compliance}% compliance` : ''), `Sales: ${trial.sales_spoc ?? '—'} · Implementation: ${owner ?? '—'}`]
      await sendEmail({
        to: to.join(', '),
        subject: `[Internal] First submission: ${trial.name}`,
        text: [...lines, '', link].join('\n'),
        html: lines.map(l => `<p>${esc(l)}</p>`).join('') + `<p><a href="${esc(link)}">Open the trial</a></p>`,
      })
    }
  } catch (e) {
    console.error('first submission alert', e instanceof Error ? e.message : e)
  }
}
