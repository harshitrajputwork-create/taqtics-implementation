'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { formatDistanceToNowStrict, parseISO } from 'date-fns'
import { istDateTime } from '@/lib/ist'
import { Activity, Check, Copy, Link2 } from 'lucide-react'
import { actionErrorMessage } from '@/lib/action-error'
import { assignSubmissionFormAction } from '../actions'
import type { SubmissionStats } from '@/lib/types'

export interface RecentSubmission {
  id: string
  process_title: string | null
  form_id: string | null
  store_name: string | null
  user_name: string | null
  compliance: number | null
  received_at: string
  /** Submitted by anyone@taqtics.co: listed, never counted. */
  internal?: boolean
}

export interface UnclaimedForm { form_id: string | null; process_title: string | null; submissions: number; last_at: string }

export interface LiveSubmissions {
  subdomain: string | null
  /** Other trials on the same Taqtics account (e.g. impl3); then only this trial's forms count. */
  sharedWith: number
  stats: SubmissionStats | null
  recent: RecentSubmission[]
  unclaimed: UnclaimedForm[]
  /** Members and admins only. */
  webhookUrl: string | null
}

const ago = (iso: string) => formatDistanceToNowStrict(parseISO(iso), { addSuffix: true })

function Stat({ value, label, tone = 'text-gray-900' }: { value: React.ReactNode; label: string; tone?: string }) {
  return <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2"><span className={`block text-lg font-semibold ${tone}`}>{value}</span><span className="text-[11px] text-gray-500">{label}</span></div>
}

function CopyUrl({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button type="button" onClick={() => navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }, () => {})}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50">
      {copied ? <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}{copied ? 'Copied' : 'Copy webhook URL'}
    </button>
  )
}

/** Live checklist submissions from the trial's Taqtics account, sent by the Taqtics webhook. */
export default function TrialSubmissions({ trialId, live, canEdit, quiet = null }: { trialId: string; live: LiveSubmissions; canEdit: boolean; quiet?: number | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const s = live.stats
  const shared = live.sharedWith > 0

  function assign(form: UnclaimedForm) {
    setError(null)
    start(async () => {
      try {
        const result = await assignSubmissionFormAction(trialId, { title: form.process_title, formId: form.form_id })
        if (result.error) { setError(result.error); return }
        router.refresh()
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not assign the form. Try again.')) }
    })
  }

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-5" aria-labelledby="live-submissions">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h2 id="live-submissions" className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><Activity className="w-4 h-4 text-gray-400" aria-hidden="true" />Live submissions</h2>
        {live.subdomain && <span className="text-xs text-gray-500">from {live.subdomain}.taqtics.co{shared ? ` · shared with ${live.sharedWith} other ${live.sharedWith === 1 ? 'trial' : 'trials'}` : ''}</span>}
        {live.webhookUrl && <span className="ml-auto"><CopyUrl url={live.webhookUrl} /></span>}
      </div>

      {!live.subdomain ? (
        <p className="text-sm text-gray-500">Add the trial&apos;s Taqtics URL (https://&#123;subdomain&#125;.taqtics.co) to see its submissions.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <Stat value={s?.total ?? 0} label="Total" />
            <Stat value={s?.today ?? 0} label="Today" tone={s?.today ? 'text-green-700' : 'text-gray-900'} />
            <Stat value={s?.week ?? 0} label="Last 7 days" />
            <Stat value={s?.forms ?? 0} label="Forms used" />
            <Stat value={s?.avg_compliance != null ? `${s.avg_compliance}%` : '—'} label="Avg compliance" />
          </div>
          {quiet !== null && <p role="status" suppressHydrationWarning className="mt-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md px-2 py-1 inline-block">Quiet: no client submission for {quiet} days. Worth a nudge.</p>}
          <p className="mt-2 text-xs text-gray-500" suppressHydrationWarning>{s?.last_at ? `Last submission ${ago(s.last_at)}.` : 'No submissions yet.'}{shared ? ' On a shared account only the forms listed in this trial’s use cases (by Form ID or title) count here.' : ''}</p>

          {live.recent.length > 0 && (
            <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-100">
              {live.recent.map(r => (
                <li key={r.id} className="py-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                  <span className="font-medium text-gray-900">{r.process_title || r.form_id || 'Submission'}</span>
                  <span className="text-gray-600">{[r.store_name, r.user_name].filter(Boolean).join(' · ')}</span>
                  {r.compliance != null && <span className="text-gray-600">{r.compliance}%</span>}
                  {r.internal && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-gray-100 text-gray-600" title="Submitted by someone @taqtics.co, so it is not counted anywhere">Taqtics team · not counted</span>}
                  <span className="ml-auto text-xs text-gray-500" title={istDateTime(r.received_at)} suppressHydrationWarning>{ago(r.received_at)}</span>
                </li>
              ))}
            </ul>
          )}

          {shared && live.unclaimed.length > 0 && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-medium text-amber-900">Forms on {live.subdomain} that no trial counts yet (last 30 days)</p>
              {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}
              <ul className="mt-2 space-y-1.5">
                {live.unclaimed.map(f => (
                  <li key={`${f.form_id}|${f.process_title}`} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-gray-900">{f.process_title || 'Untitled'}</span>
                    {f.form_id && <span className="text-xs text-gray-500">{f.form_id}</span>}
                    <span className="text-xs text-gray-500" suppressHydrationWarning>{f.submissions} {f.submissions === 1 ? 'submission' : 'submissions'} · {ago(f.last_at)}</span>
                    {canEdit && <button type="button" disabled={pending} onClick={() => assign(f)} className="ml-auto text-xs font-medium text-purple-700 hover:underline disabled:opacity-50">Count for this trial</button>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {live.webhookUrl && !s?.total && (
            <details className="mt-4 text-xs text-gray-600">
              <summary className="cursor-pointer font-medium text-gray-700 inline-flex items-center gap-1"><Link2 className="w-3.5 h-3.5" aria-hidden="true" />How to connect {live.subdomain}</summary>
              <ol className="mt-2 list-decimal pl-5 space-y-1">
                <li>Open https://{live.subdomain}.taqtics.co/admin-config → Webhook Configurations → PROCESS Settings.</li>
                <li>Version v1. Paste the copied webhook URL. API Key: None. Add your email as the alert email, then Update Webhook.</li>
                <li>In each checklist, switch on webhook under Process → Properties.</li>
                <li>One URL covers everything submitted on {live.subdomain}. Keep it internal: it works like a password.</li>
              </ol>
            </details>
          )}
        </>
      )}
    </section>
  )
}
