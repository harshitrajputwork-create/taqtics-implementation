import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, HeartPulse } from 'lucide-react'
import { getSessionUser } from '@/lib/supabase/server'
import { taqticsSubdomain } from '@/lib/submissions'
import { istDateTime } from '@/lib/ist'
import { formatDate } from '@/lib/utils'

export const metadata = { title: 'Health' }

type Run = { job: string; ran_at: string; ok: boolean; summary: string | null; details: Record<string, unknown> }
type KeyCheck = { name: string; subdomain: string | null; problem: string | null }

const DAY = 86_400_000
const ago = (iso: string, now: number) => { const d = Math.floor((now - Date.parse(iso)) / DAY); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago` }

function Dot({ tone }: { tone: 'ok' | 'warn' | 'bad' | 'off' }) {
  const color = { ok: 'bg-green-500', warn: 'bg-amber-500', bad: 'bg-red-500', off: 'bg-gray-300' }[tone]
  return <span aria-hidden="true" className={`inline-block w-2 h-2 rounded-full ${color}`} />
}

function Card({ title, tone, status, children }: { title: string; tone: 'ok' | 'warn' | 'bad' | 'off'; status: string; children?: React.ReactNode }) {
  return (
    <section className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex items-center gap-2"><Dot tone={tone} /><h2 className="text-sm font-semibold text-gray-900">{title}</h2></div>
      <p className="text-sm text-gray-700 mt-1">{status}</p>
      {children && <div className="mt-2 text-xs text-gray-600 space-y-1">{children}</div>}
    </section>
  )
}

/** Whether the scheduled jobs, the webhook and Slack are working, and which accounts can't be read. Admins only. */
export default async function HealthPage() {
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')
  const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (me?.role !== 'admin') redirect('/dashboard')

  const now = Date.now()
  const [{ data: runRows }, { data: forms }, { data: clients }, { data: counts }] = await Promise.all([
    supabase.from('system_runs').select('job, ran_at, ok, summary, details'),
    supabase.from('account_submission_forms').select('subdomain, last_at').gte('last_at', new Date(now - 30 * DAY).toISOString()),
    supabase.from('clients').select('name, account_url').order('name'),
    supabase.from('store_counts').select('snapshot_date').order('snapshot_date', { ascending: false }).limit(1),
  ])
  const runs = new Map(((runRows ?? []) as Run[]).map(r => [r.job, r]))

  // Webhook: the latest submission per Taqtics account in the last 30 days.
  const lastBySub = new Map<string, string>()
  for (const f of (forms ?? []) as { subdomain: string; last_at: string }[]) if (!lastBySub.has(f.subdomain) || f.last_at > lastBySub.get(f.subdomain)!) lastBySub.set(f.subdomain, f.last_at)
  const webhooks = [...lastBySub.entries()].sort((a, b) => b[1].localeCompare(a[1]))

  const digest = runs.get('slack-digest')
  const digestMissing = (digest?.details?.notInSlackEmails as string[] | undefined) ?? []
  const stores = runs.get('store-counts')
  const notRecorded = Object.entries((stores?.details?.not_recorded as Record<string, string> | undefined) ?? {})
  const keyCheck = runs.get('api-key-check')
  const keyProblems = ((keyCheck?.details?.accounts as KeyCheck[] | undefined) ?? []).filter(a => a.problem)
  const brokenUrls = ((clients ?? []) as { name: string; account_url: string | null }[]).filter(c => !taqticsSubdomain(c.account_url))
  const lastSnapshot = (counts?.[0] as { snapshot_date: string } | undefined)?.snapshot_date ?? null

  const env = (name: string) => !!process.env[name]
  const settings: [string, boolean, string][] = [
    ['TAQTICS_WEBHOOK_SECRET', env('TAQTICS_WEBHOOK_SECRET'), 'Webhook URLs'],
    ['SLACK_BOT_TOKEN', env('SLACK_BOT_TOKEN'), 'Slack thread posts and the digest'],
    ['SLACK_SIGNING_SECRET', env('SLACK_SIGNING_SECRET'), 'Slack replies becoming notes'],
  ]

  return (
    <div className="tracker-page tracker-page--3xl p-4 sm:p-6 lg:p-8 w-full">
      <Link href="/settings" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-6 w-fit"><ArrowLeft className="w-4 h-4" aria-hidden="true" />Settings</Link>
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 bg-gray-100 rounded-xl flex items-center justify-center"><HeartPulse className="w-5 h-5 text-gray-600" aria-hidden="true" /></div>
        <h1 className="text-2xl font-semibold text-gray-900">Health</h1>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Live submissions webhook" tone={webhooks.length ? 'ok' : 'off'}
          status={webhooks.length ? `Last received ${istDateTime(webhooks[0][1])} from ${webhooks[0][0]}.` : 'Nothing received in the last 30 days.'}>
          {webhooks.map(([sub, at]) => <p key={sub}><span className="font-medium text-gray-800">{sub}</span> · last {ago(at, now)}</p>)}
        </Card>

        <Card title="Morning Slack digest (09:00 IST, weekly on Monday)" tone={!digest ? 'off' : now - Date.parse(digest.ran_at) > 4 * DAY ? 'warn' : digestMissing.length ? 'warn' : 'ok'}
          status={digest ? `Last sent ${istDateTime(digest.ran_at)}. ${digest.summary ?? ''}` : 'Not sent yet.'}>
          {digestMissing.length > 0 && <p>Not found in Slack (their tracker email differs from their Slack email): {digestMissing.join(', ')}</p>}
        </Card>

        <Card title="Store counts (1st and 15th)" tone={!stores ? 'off' : stores.ok ? 'ok' : 'bad'}
          status={stores ? `Last run ${istDateTime(stores.ran_at)}: ${stores.summary ?? ''}.` : 'No run recorded yet.'}>
          <p>Latest snapshot: {lastSnapshot ? formatDate(lastSnapshot) : 'none'}.</p>
          {notRecorded.map(([name, why]) => <p key={name} className="text-red-700">Not recorded: {name} ({why})</p>)}
        </Card>

        <Card title="API key check (Mondays)" tone={!keyCheck ? 'off' : keyProblems.length ? 'bad' : 'ok'}
          status={keyCheck ? `Checked ${istDateTime(keyCheck.ran_at)}: ${keyCheck.summary ?? ''}.` : 'Runs every Monday at 07:00 IST.'}>
          {keyProblems.map(a => <p key={a.name} className="text-red-700">{a.name}{a.subdomain ? ` (${a.subdomain})` : ''}: {a.problem}</p>)}
          {keyProblems.length > 0 && <p>Add or replace the key in the GitHub secret TAQTICS_API_KEYS.</p>}
        </Card>

        <Card title="Account URLs" tone={brokenUrls.length ? 'bad' : 'ok'}
          status={brokenUrls.length ? `${brokenUrls.length} ${brokenUrls.length === 1 ? 'account has' : 'accounts have'} no https://{subdomain}.taqtics.co URL, so store counts and submissions can't be read.` : 'Every account has a Taqtics URL.'}>
          {brokenUrls.map(c => <p key={c.name} className="text-red-700">{c.name}: {c.account_url || 'no URL'}</p>)}
        </Card>

        <Card title="App settings (Vercel)" tone={settings.every(s => s[1]) ? 'ok' : 'warn'} status={settings.every(s => s[1]) ? 'All set.' : 'Some are missing.'}>
          {settings.map(([name, set, what]) => <p key={name}><Dot tone={set ? 'ok' : 'bad'} /> <span className="font-mono">{name}</span> · {what}{set ? '' : ' · missing'}</p>)}
        </Card>
      </div>
    </div>
  )
}
