import { after, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { SUBMISSION_MAX_BYTES, dedupeKey, isSubdomain, readSubmission, validWebhookKey } from '@/lib/submissions'
import { webhookSecret } from '@/lib/submission-webhook'
import { postSubmissionToThreads } from '@/lib/submission-slack'

/**
 * Taqtics process webhook: one URL per Taqtics account, ?account={subdomain}&key={that account's key}.
 * Stores each submission once and answers at once. A new client submission on an active free trial is
 * then posted in the trial's Slack thread (if linked); all of them reach the team in the morning digest.
 * Public (no sign-in): the key is the only access check, so the URL is treated like a password.
 */
function check(request: NextRequest): { subdomain: string } | Response {
  const secret = webhookSecret()
  if (!secret) return Response.json({ error: 'Webhook not configured' }, { status: 503 })
  const params = request.nextUrl.searchParams
  const subdomain = params.get('account')?.trim().toLowerCase() ?? ''
  const key = params.get('key') ?? request.headers.get('x-webhook-key')
  if (!isSubdomain(subdomain) || !validWebhookKey(subdomain, key, secret)) return Response.json({ error: 'Unknown account or key' }, { status: 401 })
  return { subdomain }
}

/** Lets a URL test in Taqtics or a browser confirm the address and key without sending a submission. */
export async function GET(request: NextRequest) {
  const ok = check(request)
  if (ok instanceof Response) return ok
  return Response.json({ ok: true, account: ok.subdomain, message: 'Taqtics webhook is ready. Submissions are sent here with POST.' })
}

export async function POST(request: NextRequest) {
  const ok = check(request)
  if (ok instanceof Response) return ok

  const raw = await request.text()
  if (raw.length > SUBMISSION_MAX_BYTES) return Response.json({ error: 'Payload too large' }, { status: 413 })
  let payload: unknown
  try { payload = JSON.parse(raw) } catch { return Response.json({ error: 'Send the submission as JSON' }, { status: 400 }) }
  if (!payload || typeof payload !== 'object') return Response.json({ error: 'Send the submission as a JSON object' }, { status: 400 })

  const f = readSubmission(payload)
  const db = createAdminClient()
  const { data, error } = await db.from('account_submissions').upsert({
    subdomain: ok.subdomain, dedupe_key: dedupeKey(f, raw),
    form_id: f.formId, process_title: f.processTitle, store_name: f.storeName, user_name: f.userName, user_email: f.userEmail,
    submitted_on: f.submittedOn, status: f.status, compliance: f.compliance, score: f.score, max_score: f.maxScore,
    non_compliances: f.nonCompliances, action_points: f.actionPoints, payload,
  }, { onConflict: 'subdomain,dedupe_key', ignoreDuplicates: true }).select('id')
  // A 500 lets Taqtics retry (and alert its failure email) when the submission could not be stored.
  if (error) { console.error('webhook store failed', ok.subdomain, error.message); return Response.json({ error: 'Could not store the submission' }, { status: 500 }) }

  const id = data?.[0]?.id as string | undefined
  // After the answer, so Taqtics never waits on Slack. A duplicate delivery posts nothing.
  if (id) after(() => postSubmissionToThreads(db, id))
  return Response.json({ received: true, duplicate: !id })
}
