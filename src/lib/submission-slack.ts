// Each client submission on an active free trial is posted in the trial's linked Slack thread, so
// sales and implementation see it as it happens. Trials send a handful, so one post each is not noise.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { APP_URL } from '@/lib/email'
import { postThreadSubmission, slackConfigured } from '@/lib/slack'
import { parseSlackThread } from '@/lib/slack-thread'

type Row = { trial_account_id: string; process_title: string | null; store_name: string | null; user_name: string | null; compliance: number | null; non_compliances: number | null; action_points: number | null; internal: boolean }

/**
 * Posts one stored submission in the thread of each trial it belongs to. Skipped: submissions by
 * anyone@taqtics.co, trials that are no longer Active (a converted client can send hundreds a day),
 * and trials without a linked thread. Never throws; the webhook has already answered.
 */
export async function postSubmissionToThreads(db: SupabaseClient, submissionId: string): Promise<number> {
  if (!slackConfigured()) return 0
  let posted = 0
  try {
    const { data } = await db.from('trial_submissions')
      .select('trial_account_id, process_title, store_name, user_name, compliance, non_compliances, action_points, internal').eq('id', submissionId)
    for (const r of (data ?? []) as Row[]) {
      if (r.internal) continue
      const { data: trial } = await db.from('trial_accounts').select('id, name, status, slack_thread_url').eq('id', r.trial_account_id).maybeSingle()
      const t = trial as { id: string; name: string; status: string; slack_thread_url: string | null } | null
      const thread = parseSlackThread(t?.slack_thread_url)
      if (!t || t.status !== 'Active' || !thread) continue
      const { count } = await db.from('trial_submissions').select('id', { count: 'exact', head: true }).eq('trial_account_id', t.id).eq('internal', false)
      if (await postThreadSubmission(thread, {
        trialName: t.name, url: `${APP_URL}/trial/${t.id}`, number: count ?? 1,
        processTitle: r.process_title, storeName: r.store_name, userName: r.user_name,
        compliance: r.compliance, nonCompliances: r.non_compliances, actionPoints: r.action_points,
      })) posted++
    }
  } catch (e) {
    console.error('submission_thread_post_failed', e instanceof Error ? e.message : 'unknown')
  }
  return posted
}
