import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, History } from 'lucide-react'
import { SettingsIcon, TeamIcon } from '@/components/icons'
import { getSessionUser } from '@/lib/supabase/server'
import { IS_DEV_BYPASS } from '@/lib/dev-mock'
import AuditFilters from './AuditFilters'
import { AUDIT_ACTIONS, AUDIT_AREAS, displayValue, fieldLabel } from './audit-labels'

const PAGE_SIZE = 50
const ACTION_STYLE: Record<string, string> = {
  create: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  update: 'bg-blue-50 text-blue-700 border-blue-200',
  delete: 'bg-red-50 text-red-700 border-red-200',
  sign_in: 'bg-gray-50 text-gray-600 border-gray-200',
}
const istTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

interface AuditEntry {
  id: number
  occurred_at: string
  actor_id: string | null
  actor_name: string | null
  action: string
  area: string
  record_type: string
  record_label: string | null
  client_id: string | null
  client_name: string | null
  changes: Record<string, [unknown, unknown]> | null
}

type Params = { action?: string; area?: string; who?: string; from?: string; to?: string; q?: string; page?: string }
const isDate = (value?: string) => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value)

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams
  let entries: AuditEntry[] = []
  let total = 0
  let counts: Record<string, number> = {}
  let people: { id: string; name: string }[] = []
  let liveClients = new Set<string>()
  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1)

  if (!IS_DEV_BYPASS) {
    const { supabase, user } = await getSessionUser()
    if (!user) redirect('/login')
    const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (me?.role !== 'admin') redirect('/dashboard')

    // Every filter except the activity type, so the type chips can show counts.
    const filtered = (query: ReturnType<typeof supabase.from>, withCount = false) => {
      let q = query.select(withCount ? 'id' : '*', withCount ? { count: 'exact', head: true } : { count: 'exact' })
      if (params.area && AUDIT_AREAS.some(area => area.id === params.area)) q = q.eq('area', params.area)
      if (params.who && /^[0-9a-f-]{36}$/i.test(params.who)) q = q.eq('actor_id', params.who)
      if (isDate(params.from)) q = q.gte('occurred_at', `${params.from}T00:00:00+05:30`)
      if (isDate(params.to)) q = q.lte('occurred_at', `${params.to}T23:59:59.999+05:30`)
      const search = params.q?.trim().replace(/[%_,()\\]/g, ' ').slice(0, 100)
      if (search) q = q.or(`record_label.ilike.%${search}%,client_name.ilike.%${search}%,actor_name.ilike.%${search}%`)
      return q
    }
    const action = AUDIT_ACTIONS.some(option => option.id === params.action) ? params.action : undefined
    let list = filtered(supabase.from('audit_log'))
    if (action) list = list.eq('action', action)
    const [listResult, peopleResult, ...countResults] = await Promise.all([
      list.order('occurred_at', { ascending: false }).order('id', { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
      supabase.from('profiles').select('id, full_name, email').order('full_name'),
      filtered(supabase.from('audit_log'), true),
      ...AUDIT_ACTIONS.map(option => filtered(supabase.from('audit_log'), true).eq('action', option.id)),
    ])
    if (listResult.error?.code === 'PGRST205' || listResult.error?.code === '42P01') throw new Error('The audit log needs the latest database migration.')
    if (listResult.error) throw new Error('Could not load the audit log. Try again.')
    entries = (listResult.data ?? []) as unknown as AuditEntry[]
    total = listResult.count ?? 0
    counts = { all: countResults[0].count ?? 0, ...Object.fromEntries(AUDIT_ACTIONS.map((option, i) => [option.id, countResults[i + 1].count ?? 0])) }
    people = (peopleResult.data ?? []).map(person => ({ id: person.id, name: person.full_name || person.email }))
    const clientIds = [...new Set(entries.map(entry => entry.client_id).filter((id): id is string => !!id))]
    if (clientIds.length) {
      const { data } = await supabase.from('clients').select('id').in('id', clientIds)
      liveClients = new Set((data ?? []).map(row => row.id))
    }
  }

  const names = new Map(people.map(person => [person.id, person.name]))
  const value = (key: string, raw: unknown) => (key.endsWith('_id') || key.endsWith('_by')) && typeof raw === 'string' && names.has(raw) ? names.get(raw)! : displayValue(raw)
  const pageHref = (target: number) => {
    const next = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][])
    if (target > 1) next.set('page', String(target)); else next.delete('page')
    return `/settings/audit${next.size ? `?${next}` : ''}`
  }
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const tab = 'flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors'

  return (
    <div className="tracker-page tracker-page--5xl p-4 sm:p-6 lg:p-8 w-full">
      <Link href="/dashboard" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-6 w-fit"><ArrowLeft className="w-4 h-4" aria-hidden="true" />Dashboard</Link>
      <div className="flex items-center gap-3 mb-8">
        <div className="w-10 h-10 bg-gray-100 rounded-xl flex items-center justify-center"><SettingsIcon className="w-5 h-5 text-gray-600" aria-hidden="true" /></div>
        <div><h1 className="text-2xl font-semibold text-gray-900">Settings</h1><p className="text-gray-500 text-sm">Manage team access, dropdown options and the default plan, and review the audit log.</p></div>
      </div>
      <nav aria-label="Settings sections" className="flex gap-1 mb-8 border-b border-gray-200">
        <Link href="/settings?tab=team" className={`${tab} border-transparent text-gray-500 hover:text-gray-700`}><TeamIcon className="w-4 h-4" aria-hidden="true" />Team</Link>
        <Link href="/settings?tab=config" className={`${tab} border-transparent text-gray-500 hover:text-gray-700`}><SettingsIcon className="w-4 h-4" aria-hidden="true" />Configuration</Link>
        <span aria-current="page" className={`${tab} border-blue-600 text-blue-600`}><History className="w-4 h-4" aria-hidden="true" />Audit log</span>
      </nav>

      <p className="mb-5 text-sm text-gray-500">Every addition, change and deletion across clients, plans, onboarding, notes, trials, team and settings, plus sign-ins. Entries cannot be edited or removed. Times are IST.</p>
      {IS_DEV_BYPASS
        ? <p className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-500">The audit log is recorded by the database and is not available in the sample preview.</p>
        : <>
          <AuditFilters counts={counts} people={people} />
          <div className="mt-4 overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-500">
                <tr><th className="px-4 py-3 font-semibold">When</th><th className="px-4 py-3 font-semibold">Who</th><th className="px-4 py-3 font-semibold">Activity</th><th className="px-4 py-3 font-semibold">Record</th><th className="px-4 py-3 font-semibold">Details</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {entries.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-gray-500">No activity matches these filters.</td></tr>}
                {entries.map(entry => {
                  const changes = Object.entries(entry.changes ?? {})
                  return <tr key={entry.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3 text-gray-500">{istTime.format(new Date(entry.occurred_at))}</td>
                    <td className="px-4 py-3 text-gray-800">{entry.actor_name ?? <span className="text-gray-400">System</span>}</td>
                    <td className="px-4 py-3"><span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${ACTION_STYLE[entry.action] ?? ''}`}>{AUDIT_ACTIONS.find(option => option.id === entry.action)?.label.replace(/s$/, '') ?? entry.action}</span></td>
                    <td className="px-4 py-3">
                      <p className="text-gray-900"><span className="text-gray-500">{entry.record_type}</span>{entry.record_label ? <> · {entry.record_label}</> : null}</p>
                      {entry.client_name && entry.record_type !== 'client' && <p className="mt-0.5 text-xs text-gray-500">{entry.client_id && liveClients.has(entry.client_id) ? <Link href={`/clients/${entry.client_id}`} className="text-blue-600 hover:underline">{entry.client_name}</Link> : entry.client_name}</p>}
                      {entry.record_type === 'client' && entry.client_id && liveClients.has(entry.client_id) && entry.action !== 'delete' && <Link href={`/clients/${entry.client_id}`} className="mt-0.5 block text-xs text-blue-600 hover:underline">Open client</Link>}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">
                      {changes.length === 0 ? <span className="text-gray-400">—</span> : (
                        <ul className="space-y-0.5">
                          {changes.slice(0, 4).map(([key, [before, after]]) => <li key={key} className="break-words"><span className="font-medium text-gray-700">{fieldLabel(key)}</span>: {value(key, before)} → {value(key, after)}</li>)}
                          {changes.length > 4 && <li><details><summary className="cursor-pointer text-blue-600">{changes.length - 4} more</summary><ul className="mt-1 space-y-0.5">{changes.slice(4).map(([key, [before, after]]) => <li key={key} className="break-words"><span className="font-medium text-gray-700">{fieldLabel(key)}</span>: {value(key, before)} → {value(key, after)}</li>)}</ul></details></li>}
                        </ul>
                      )}
                    </td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-gray-500">
            <span>{total ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}` : ''}</span>
            <div className="flex gap-2">
              {page > 1 && <Link href={pageHref(page - 1)} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 hover:bg-gray-50">Newer</Link>}
              {page < pages && <Link href={pageHref(page + 1)} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 hover:bg-gray-50">Older</Link>}
            </div>
          </div>
        </>}
    </div>
  )
}
