// The tracker's MCP server: a few tools Claude can call to read the tracker and add notes, as the person
// whose personal access token is used. Served by /api/mcp (JSON-RPC over HTTP, MCP "streamable HTTP"
// without streaming). Reads go through the service key, so every tool keeps the app's own rules here:
// private notes only for their author, and writes only for members and admins.
import { createHash, randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isRunning, isPlanning, quietDays, trialStage, trialEndsOn, trialDaysLeft, STAGE_LABEL, TRIAL_MILESTONES } from './trials'
import { istDateTime, istDay } from './ist'
import { pushPendingNotes } from './hubspot-sync'

export const MCP_PROTOCOL_VERSION = '2025-06-18'
export const TOKEN_PREFIX = 'tqmcp_'

/** A new token, its hash for the database and the last 4 characters to recognise it by. */
export function newMcpToken(): { token: string; hash: string; hint: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString('base64url')
  return { token, hash: hashMcpToken(token), hint: token.slice(-4) }
}
export const hashMcpToken = (token: string) => createHash('sha256').update(token.trim()).digest('hex')

export type McpUser = { id: string; name: string; role: 'admin' | 'member' }
type Ctx = { db: SupabaseClient; user: McpUser; appUrl: string; now?: Date }
type Args = Record<string, unknown>

const str = (v: unknown, max = 200) => typeof v === 'string' ? v.trim().slice(0, max) : ''
const like = (q: string) => `%${q.replace(/[%_\\]/g, '\\$&')}%`
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class ToolError extends Error {}

type Found = { kind: 'trial' | 'account'; id: string; name: string }

/** Finds one free trial or implementation account by id or name (exact name wins over a partial one). */
export async function resolveAccount(db: SupabaseClient, query: string, kind?: 'trial' | 'account'): Promise<Found> {
  const q = query.trim()
  if (!q) throw new ToolError('Name the account or free trial.')
  const look = async (table: 'trial_accounts' | 'clients', k: Found['kind']) => {
    if (kind && kind !== k) return []
    const res = UUID.test(q) ? await db.from(table).select('id, name').eq('id', q) : await db.from(table).select('id, name').ilike('name', like(q)).limit(10)
    if (res.error) throw new ToolError(`Could not search ${k === 'trial' ? 'free trials' : 'accounts'}.`)
    return ((res.data ?? []) as { id: string; name: string }[]).map(r => ({ kind: k, id: r.id, name: r.name }))
  }
  const all = [...await look('trial_accounts', 'trial'), ...await look('clients', 'account')]
  const exact = all.filter(r => r.name.toLowerCase() === q.toLowerCase())
  const pick = exact.length === 1 ? exact : all
  if (pick.length === 1) return pick[0]
  if (!pick.length) throw new ToolError(`No free trial or account matches "${q}".`)
  throw new ToolError(`"${q}" matches several: ${pick.map(r => `${r.name} (${r.kind === 'trial' ? 'free trial' : 'account'})`).join(', ')}. Use the full name.`)
}

const link = (ctx: Ctx, f: Pick<Found, 'kind' | 'id'>) => `${ctx.appUrl}/${f.kind === 'trial' ? 'trial' : 'clients'}/${f.id}`

type TrialRow = {
  id: string; name: string; status: string; trial_start_date: string | null; trial_end_date: string | null; trial_period_days: number | null
  sales_spoc: string | null; stores_in_trial: number | null; total_stores: number | null; flagged: boolean | null; flag_note: string | null
  owner: { full_name: string | null } | null; milestones: { milestone: string }[] | null
}
type Stats = { total: number; today: number; week: number; last_at: string | null; avg_compliance: number | null }

async function notesFor(ctx: Ctx, f: Found, limit: number) {
  const res = await ctx.db.from('client_notes').select('created_at, author_name, content, note_team, is_personal, author_id, slack_message')
    .eq(f.kind === 'trial' ? 'trial_account_id' : 'client_id', f.id)
    .or(`is_personal.eq.false,author_id.eq.${ctx.user.id}`)
    .order('created_at', { ascending: false }).limit(limit)
  if (res.error) throw new ToolError('Could not read the notes.')
  return ((res.data ?? []) as { created_at: string; author_name: string | null; content: string; note_team: string | null; is_personal: boolean; slack_message: string | null }[])
    .map(n => ({ at: istDateTime(n.created_at), by: n.author_name, team: n.note_team, private: n.is_personal || undefined, fromSlack: n.slack_message ? true : undefined, text: n.content.slice(0, 2000) }))
}

const TOOLS: { name: string; description: string; inputSchema: Record<string, unknown>; write?: boolean; run: (ctx: Ctx, a: Args) => Promise<unknown> }[] = [
  {
    name: 'list_trials',
    description: 'List free trials with their stage, days left, live submission counts and whether they are Quiet (no client submission for more than 4 days). Filter: running (default), planning, quiet, ending_soon, overdue, flagged or all.',
    inputSchema: { type: 'object', properties: { filter: { type: 'string', enum: ['running', 'planning', 'quiet', 'ending_soon', 'overdue', 'flagged', 'all'] } } },
    async run(ctx, a) {
      const filter = str(a.filter) || 'running'
      const now = ctx.now ?? new Date()
      const today = new Date(now.getTime() + 330 * 60000)
      const [{ data, error }, { data: stats }] = await Promise.all([
        ctx.db.from('trial_accounts').select('id, name, status, trial_start_date, trial_end_date, trial_period_days, sales_spoc, stores_in_trial, total_stores, flagged, flag_note, owner:profiles!owner_id(full_name), milestones:trial_milestones(milestone)').order('name'),
        ctx.db.from('trial_submission_stats').select('trial_account_id, total, today, week, last_at, avg_compliance'),
      ])
      if (error) throw new ToolError('Could not read the free trials.')
      const byTrial = new Map(((stats ?? []) as (Stats & { trial_account_id: string })[]).map(s => [s.trial_account_id, s]))
      const rows = ((data ?? []) as unknown as TrialRow[]).map(t => {
        const s = byTrial.get(t.id)
        const stage = trialStage(t as never, today)
        return { t, s, stage, quiet: quietDays(t as never, s?.last_at, now, today) }
      }).filter(({ t, stage, quiet }) => filter === 'all' ? true : filter === 'running' ? isRunning(t as never, today) : filter === 'planning' ? isPlanning(t as never, today)
        : filter === 'quiet' ? quiet !== null : filter === 'flagged' ? !!t.flagged : stage === filter)
      return {
        filter, count: rows.length,
        trials: rows.map(({ t, s, stage, quiet }) => ({
          name: t.name, stage: STAGE_LABEL[stage], daysLeft: isRunning(t as never, today) ? trialDaysLeft(t as never, today) : undefined,
          start: t.trial_start_date, end: trialEndsOn(t as never), sales: t.sales_spoc, implementation: t.owner?.full_name ?? null,
          stores: t.stores_in_trial != null || t.total_stores != null ? `${t.stores_in_trial ?? '?'} of ${t.total_stores ?? '?'}` : undefined,
          milestonesDone: TRIAL_MILESTONES.filter(m => t.milestones?.some(x => x.milestone === m.key)).map(m => m.short),
          submissions: s ? { total: s.total, today: s.today, last7Days: s.week, last: s.last_at ? istDateTime(s.last_at) : null, avgCompliance: s.avg_compliance } : { total: 0 },
          quietDays: quiet ?? undefined, flagged: t.flagged ? t.flag_note || true : undefined, url: link(ctx, { kind: 'trial', id: t.id }),
        })),
      }
    },
  },
  {
    name: 'list_accounts',
    description: 'List implementation accounts (clients): onboarding (default), handed_over or all, with status, kickoff, latest functional store count and live submissions in the last 7 days.',
    inputSchema: { type: 'object', properties: { filter: { type: 'string', enum: ['onboarding', 'handed_over', 'all'] } } },
    async run(ctx, a) {
      const filter = str(a.filter) || 'onboarding'
      const [{ data, error }, { data: counts }, { data: stats }] = await Promise.all([
        ctx.db.from('clients').select('id, name, status, hold_status, kickoff_date, handover_date, stores_subscribed, is_handed_over, account_url, sales_spoc, flagged, flag_note, owner:profiles!owner_id(full_name)').order('name'),
        ctx.db.from('store_counts').select('client_id, snapshot_date, functional').order('snapshot_date', { ascending: false }),
        ctx.db.from('client_submission_stats').select('client_id, week, last_at'),
      ])
      if (error) throw new ToolError('Could not read the accounts.')
      const latest = new Map<string, { snapshot_date: string; functional: number }>()
      for (const c of (counts ?? []) as { client_id: string; snapshot_date: string; functional: number }[]) if (!latest.has(c.client_id)) latest.set(c.client_id, c)
      const subs = new Map(((stats ?? []) as { client_id: string; week: number; last_at: string | null }[]).map(s => [s.client_id, s]))
      const rows = ((data ?? []) as unknown as { id: string; name: string; status: string; hold_status: string | null; kickoff_date: string | null; handover_date: string | null; stores_subscribed: number | null; is_handed_over: boolean; account_url: string | null; sales_spoc: string | null; flagged: boolean | null; flag_note: string | null; owner: { full_name: string | null } | null }[])
        .filter(c => filter === 'all' || (filter === 'handed_over' ? c.is_handed_over : !c.is_handed_over))
      return {
        filter, count: rows.length,
        accounts: rows.map(c => ({
          name: c.name, status: c.is_handed_over ? 'Handed over' : c.hold_status ?? c.status, kickoff: c.kickoff_date, handover: c.handover_date ?? undefined, storesSubscribed: c.stores_subscribed,
          implementation: c.owner?.full_name ?? null, sales: c.sales_spoc, taqticsAccount: c.account_url,
          functionalStores: latest.get(c.id) ? `${latest.get(c.id)!.functional} on ${latest.get(c.id)!.snapshot_date}` : null,
          submissionsLast7Days: subs.get(c.id)?.week ?? undefined, flagged: c.flagged ? c.flag_note || true : undefined, url: link(ctx, { kind: 'account', id: c.id }),
        })),
      }
    },
  },
  {
    name: 'get_account',
    description: 'Everything about one free trial or implementation account, by name or id: details, milestones or status, use cases, live submissions, store counts and the latest notes.',
    inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'Account or free trial name (partial is fine if it is unique), or its id' } }, required: ['name'] },
    async run(ctx, a) {
      const f = await resolveAccount(ctx.db, str(a.name))
      const notes = await notesFor(ctx, f, 10)
      if (f.kind === 'trial') {
        const [{ data: t }, { data: uc }, { data: s }, { data: recent }] = await Promise.all([
          ctx.db.from('trial_accounts').select('*, owner:profiles!owner_id(full_name), milestones:trial_milestones(milestone, done_on, done_by_name)').eq('id', f.id).single(),
          ctx.db.from('trial_use_cases').select('title, module, form_id, assigned_to, status').eq('trial_account_id', f.id).order('position'),
          ctx.db.from('trial_submission_stats').select('total, today, week, last_at, forms, avg_compliance').eq('trial_account_id', f.id).maybeSingle(),
          ctx.db.from('trial_submissions').select('received_at, process_title, store_name, user_name, compliance, internal').eq('trial_account_id', f.id).order('received_at', { ascending: false }).limit(5),
        ])
        const trial = t as Record<string, unknown> & Omit<TrialRow, 'milestones'> & { milestones: { milestone: string; done_on: string; done_by_name: string | null }[] | null }
        const now = ctx.now ?? new Date()
        return {
          kind: 'free trial', name: trial.name, url: link(ctx, f), stage: STAGE_LABEL[trialStage(trial as never, new Date(now.getTime() + 330 * 60000))],
          start: trial.trial_start_date, end: trialEndsOn(trial as never), taqticsAccount: trial.trial_url, sales: trial.sales_spoc, implementation: trial.owner?.full_name ?? null,
          storesInTrial: trial.stores_in_trial, totalStores: trial.total_stores, mrrUsd: trial.mrr_usd, country: trial.country, requirement: trial.use_case_notes,
          flagged: trial.flagged ? trial.flag_note || true : undefined,
          milestones: TRIAL_MILESTONES.map(m => { const d = trial.milestones?.find(x => x.milestone === m.key); return { milestone: m.label, done: d ? `${d.done_on}${d.done_by_name ? ` by ${d.done_by_name}` : ''}` : null } }),
          useCases: uc ?? [], submissions: s ?? { total: 0 },
          quietDays: quietDays(trial as never, (s as Stats | null)?.last_at, now, new Date(now.getTime() + 330 * 60000)) ?? undefined,
          recentSubmissions: ((recent ?? []) as { received_at: string; process_title: string | null; store_name: string | null; user_name: string | null; compliance: number | null; internal: boolean }[])
            .map(r => ({ at: istDateTime(r.received_at), form: r.process_title, store: r.store_name, by: r.user_name, compliance: r.compliance, taqticsTeam: r.internal || undefined })),
          notes,
        }
      }
      const [{ data: c }, { data: counts }, { data: s }] = await Promise.all([
        ctx.db.from('clients').select('*, owner:profiles!owner_id(full_name)').eq('id', f.id).single(),
        ctx.db.from('store_counts').select('snapshot_date, functional, non_functional, total').eq('client_id', f.id).order('snapshot_date', { ascending: false }).limit(6),
        ctx.db.from('client_submission_stats').select('total, today, week, last_at, forms, avg_compliance').eq('client_id', f.id).maybeSingle(),
      ])
      const client = c as Record<string, unknown> & { name: string; owner: { full_name: string | null } | null }
      const { owner, ...details } = client
      return {
        kind: 'implementation account', url: link(ctx, f), implementation: owner?.full_name ?? null,
        details: Object.fromEntries(Object.entries(details).filter(([k, v]) => v !== null && v !== '' && !['id', 'created_by', 'owner_id', 'hubspot_auto_match', 'flagged_by', 'slack_thread_url'].includes(k))),
        storeCounts: counts ?? [], submissions: s ?? { total: 0 }, notes,
      }
    },
  },
  {
    name: 'recent_notes',
    description: 'The latest notes on one free trial or account (team notes, plus your own private notes), newest first.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, limit: { type: 'number', minimum: 1, maximum: 50 } }, required: ['name'] },
    async run(ctx, a) {
      const f = await resolveAccount(ctx.db, str(a.name))
      const limit = Math.min(50, Math.max(1, Math.floor(Number(a.limit) || 15)))
      return { account: f.name, kind: f.kind === 'trial' ? 'free trial' : 'implementation account', url: link(ctx, f), notes: await notesFor(ctx, f, limit) }
    },
  },
  {
    name: 'add_note',
    description: 'Add a team note to a free trial or account, written as you. It shows in the tracker and goes to HubSpot like any team note. @mentions are not sent from here.',
    inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'Account or free trial' }, text: { type: 'string', description: 'The note' }, team: { type: 'string', enum: ['impl', 'sales'], description: 'IMPL note (default) or Sales note' } }, required: ['name', 'text'] },
    write: true,
    async run(ctx, a) {
      const text = str(a.text, 10000)
      if (!text) throw new ToolError('Write the note.')
      const f = await resolveAccount(ctx.db, str(a.name))
      const team = str(a.team) === 'sales' ? 'sales' : 'impl'
      const { data, error } = await ctx.db.from('client_notes').insert({
        [f.kind === 'trial' ? 'trial_account_id' : 'client_id']: f.id, author_id: ctx.user.id, author_name: ctx.user.name,
        content: text, is_personal: false, note_team: team, note_kind: 'note', mentioned_ids: [],
      }).select('id, created_at').single()
      if (error) throw new ToolError('Could not save the note.')
      await pushPendingNotes({ kind: f.kind === 'trial' ? 'trial' : 'client', id: f.id }).catch(() => undefined)
      return { saved: true, account: f.name, team: team === 'sales' ? 'Sales note' : 'IMPL note', at: istDateTime((data as { created_at: string }).created_at), url: `${link(ctx, f)}#notes` }
    },
  },
  {
    name: 'store_counts',
    description: 'Functional store counts for billing from the latest snapshot (1st or 15th), or from a given date (YYYY-MM-DD), with the change since the snapshot before.',
    inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'Snapshot date, YYYY-MM-DD' } } },
    async run(ctx, a) {
      const want = str(a.date)
      const { data: dates, error } = await ctx.db.from('store_counts').select('snapshot_date').order('snapshot_date', { ascending: false }).limit(500)
      if (error) throw new ToolError('Could not read the store counts.')
      const all = [...new Set(((dates ?? []) as { snapshot_date: string }[]).map(d => d.snapshot_date))]
      const date = want || all[0]
      if (!date) return { snapshots: 0 }
      if (!all.includes(date)) throw new ToolError(`No snapshot on ${date}. Snapshots: ${all.slice(0, 8).join(', ')}.`)
      const before = all[all.indexOf(date) + 1] ?? null
      const { data: rows } = await ctx.db.from('store_counts').select('client_id, snapshot_date, functional, non_functional, total, client:clients(name, is_handed_over)').in('snapshot_date', before ? [date, before] : [date])
      const list = (rows ?? []) as unknown as { client_id: string; snapshot_date: string; functional: number; non_functional: number; total: number; client: { name: string; is_handed_over: boolean } | null }[]
      const prev = new Map(list.filter(r => r.snapshot_date === before).map(r => [r.client_id, r.functional]))
      const now = list.filter(r => r.snapshot_date === date).sort((x, y) => (x.client?.name ?? '').localeCompare(y.client?.name ?? ''))
      return {
        date, comparedWith: before, totalFunctional: now.reduce((n, r) => n + r.functional, 0),
        accounts: now.map(r => ({ name: r.client?.name, status: r.client?.is_handed_over ? 'Handed over' : 'In implementation', functional: r.functional, nonFunctional: r.non_functional, total: r.total, change: prev.has(r.client_id) ? r.functional - prev.get(r.client_id)! : null })),
      }
    },
  },
  {
    name: 'health',
    description: 'Whether the scheduled jobs and integrations are working: last store-count run, the Monday API key check, the evening Slack digest, and the latest webhook submission per Taqtics account.',
    inputSchema: { type: 'object', properties: {} },
    async run(ctx) {
      const [{ data: runs }, { data: forms }] = await Promise.all([
        ctx.db.from('system_runs').select('job, ran_at, ok, summary, details'),
        ctx.db.from('account_submission_forms').select('subdomain, last_at'),
      ])
      const last = new Map<string, string>()
      for (const f of (forms ?? []) as { subdomain: string; last_at: string }[]) if (!last.has(f.subdomain) || f.last_at > last.get(f.subdomain)!) last.set(f.subdomain, f.last_at)
      return {
        jobs: ((runs ?? []) as { job: string; ran_at: string; ok: boolean; summary: string | null; details: unknown }[]).map(r => ({ job: r.job, ran: istDateTime(r.ran_at), ok: r.ok, summary: r.summary, details: r.details })),
        webhook: [...last.entries()].sort((x, y) => y[1].localeCompare(x[1])).map(([account, at]) => ({ account, lastSubmission: istDateTime(at), day: istDay(at) })),
      }
    },
  },
]

export const MCP_TOOLS = TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))

type RpcMessage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }
type RpcReply = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } }

/** One JSON-RPC message; null for a notification (no reply). */
export async function handleMcpMessage(msg: RpcMessage, ctx: Ctx): Promise<RpcReply | null> {
  const id = msg.id ?? null
  const ok = (result: unknown): RpcReply => ({ jsonrpc: '2.0', id, result })
  const fail = (code: number, message: string): RpcReply => ({ jsonrpc: '2.0', id, error: { code, message } })
  if (!msg || typeof msg.method !== 'string') return fail(-32600, 'Invalid request')
  if (msg.id === undefined || msg.method.startsWith('notifications/')) return null
  switch (msg.method) {
    case 'initialize':
      return ok({
        protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'taqtics-tracker', version: '1.0.0' },
        instructions: `Taqtics Implementation tracker, signed in as ${ctx.user.name}. Free trials and implementation accounts, live checklist submissions (Taqtics team submissions are never counted), store counts and notes. Dates and times are India time.`,
      })
    case 'ping': return ok({})
    case 'tools/list': return ok({ tools: MCP_TOOLS })
    case 'tools/call': {
      const tool = TOOLS.find(t => t.name === msg.params?.name)
      if (!tool) return fail(-32602, `Unknown tool: ${String(msg.params?.name)}`)
      try {
        const result = await tool.run(ctx, (msg.params?.arguments ?? {}) as Args)
        return ok({ content: [{ type: 'text', text: JSON.stringify(result, null, 1) }] })
      } catch (e) {
        const message = e instanceof ToolError ? e.message : 'Something went wrong in the tracker. Try again.'
        if (!(e instanceof ToolError)) console.error('mcp tool', tool.name, e instanceof Error ? e.message : e)
        return ok({ content: [{ type: 'text', text: message }], isError: true })
      }
    }
    default: return fail(-32601, `Method not found: ${msg.method}`)
  }
}
