'use server'

import { revalidatePath } from 'next/cache'
import { getSessionUser } from '@/lib/supabase/server'
import { canSeeCsmWorkspace } from '@/lib/csm-access'
import { SECOND_OPEN_PLAN, parseAccountInput, parseBulkInput, parseIcuStepInput, parseSavePlanInput, withModule, secondOpenPlan, statusEventFor, unloggedChurn, type AccountForm, type BookStatus, type BulkForm, type IcuStepForm, type SavePlanForm } from '@/lib/csm'
import { INVOICED_LINE, creditTargetError, parseAdjustmentInput, parseCountInput, parseInvoiceInput, parseLineInput, type AdjustmentForm, type CountForm, type InvoiceForm, type LineForm } from '@/lib/csm-billing'
import { parsePlatformUpload, type PlatformUpload } from '@/lib/csm-platform'
import { countRows, emailBody, emailLines, parseCountEmail, parsePortalLinks, parseStoreListForm, parseTenantForm, periodStart, type CountEmailForm, type CsmTenantRow, type OpsStoreChange, type OpsTenantCount, type PortalAccount, type PortalLinkForm, type PortalStore, type StoreListForm, type TenantForm } from '@/lib/csm-counts'
import { startStoreCountRun } from '@/lib/store-count-run'
import { sendEmail } from '@/lib/email'
import { istToday } from '@/lib/ist'

export type CsmActionResult = { error?: string }

// Everyone who can see the workspace shares one book (an admin can limit who in Settings); the database checks the
// same rule and records who entered each row. The only email is the store-count email someone chooses to send.
async function allowedUser() {
  const { supabase, user } = await getSessionUser()
  if (!user || !(await canSeeCsmWorkspace(supabase, user.id))) return null
  // Visitors can look but not change anything (the database checks this too).
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (data?.role !== 'admin' && data?.role !== 'member') return null
  return { supabase, user }
}
const NO_ACCESS = { error: 'You cannot change the CSM workspace.' }
const failed = (what: string, error: { message: string; code?: string }) => {
  console.error('csm', what, error.message)
  return { error: error.code === '23505' ? `That ${what} already exists.` : `Could not save the ${what}. Has the CSM workspace SQL been run?` }
}
const done = () => { revalidatePath('/csm'); return {} }
type Session = NonNullable<Awaited<ReturnType<typeof allowedUser>>>
async function myName(session: Session) {
  const { data } = await session.supabase.from('profiles').select('full_name').eq('id', session.user.id).single()
  return data?.full_name?.trim() || 'CSM'
}

export async function saveAccountAction(input: AccountForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseAccountInput(input, istToday())
  if ('error' in parsed) return parsed
  const { id, ...row } = parsed
  const before = id ? (await session.supabase.from('csm_accounts').select('status, churned_on, billed_till, churn_reason, churn_note').eq('id', id).maybeSingle()).data : null
  if (id && !before) return { error: 'Unknown account.' }
  // Coming back from a churn that was never logged (the sheet's churns): log that churn first, before its date is cleared.
  let backfill = null
  if (id && before?.status === 'churned' && parsed.status !== 'churned') {
    const latest = (await session.supabase.from('csm_status_events').select('status').eq('account_id', id).order('on_date', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle()).data
    let lastCounted: string | null = null
    if (!before.churned_on && !before.billed_till) {
      const lines = (await session.supabase.from('csm_billing_lines').select('id').eq('account_id', id).eq('archived', false)).data ?? []
      // Same rule as the churn estimate: the billable count is the mid-month count when there is one.
      const counts = lines.length ? (await session.supabase.from('csm_billing_counts').select('month, start_count, mid_count').in('line_id', lines.map(l => l.id)).order('month', { ascending: false }).limit(500)).data ?? [] : []
      lastCounted = counts.find(c => ((c.mid_count ?? c.start_count) ?? 0) > 0)?.month ?? null
    }
    backfill = unloggedChurn(before, parsed, latest, lastCounted)
  }
  const saved = id
    ? await session.supabase.from('csm_accounts').update({ ...row, updated_at: new Date().toISOString() }).eq('id', id).select('id').single()
    : await session.supabase.from('csm_accounts').insert({ ...row, source: 'manual', created_by: session.user.id }).select('id').single()
  if (saved.error) return failed('account', saved.error)
  // Keep the status history: a client that churns and comes back keeps both dates.
  const event = statusEventFor((before?.status as BookStatus | undefined) ?? null, parsed, istToday())
  const events = [backfill, event].filter(e => e !== null)
  if (events.length) {
    const by_name = await myName(session)
    const { error } = await session.supabase.from('csm_status_events').insert(events.map(e => ({ ...e, account_id: saved.data.id, by_name, created_by: session.user.id })))
    if (error) return failed('status history', error)
  }
  return done()
}

export async function saveLineAction(input: LineForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseLineInput(input)
  if ('error' in parsed) return parsed
  const { id, ...row } = parsed
  if (id && row.archived) {
    const was = (await session.supabase.from('csm_billing_lines').select('archived').eq('id', id).maybeSingle()).data
    if (!was) return { error: 'Unknown billing line.' }
    if (!was.archived) {
      const invoiced = await session.supabase.from('csm_billing_counts').select('id').eq('line_id', id).eq('invoiced', true).limit(1)
      if (invoiced.error) return failed('billing line', invoiced.error)
      if (invoiced.data?.length) return { error: INVOICED_LINE }
    }
  }
  const { error } = id
    ? await session.supabase.from('csm_billing_lines').update(row).eq('id', id)
    : await session.supabase.from('csm_billing_lines').insert({ ...row, position: Date.now() % 1_000_000_000, created_by: session.user.id })
  return error ? failed('billing line', error) : done()
}

export async function saveCountAction(input: CountForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseCountInput(input, istToday())
  if ('error' in parsed) return parsed
  const [me, existing] = await Promise.all([
    myName(session),
    session.supabase.from('csm_billing_counts').select('start_count, mid_count, start_note, updated_by_name, verified_by_name, start_source, mid_source').eq('line_id', parsed.lineId).eq('month', parsed.month).maybeSingle(),
  ])
  const before = existing.data
  const changed = !before || before.start_count !== parsed.start_count || before.mid_count !== parsed.mid_count || (before.start_note ?? null) !== parsed.note
  // A count from the portal stays marked as the portal's while nobody changes it; a typed number is the CSM's own,
  // and the portal never changes it after that.
  const start_source = before?.start_source === 'portal' && before.start_count === parsed.start_count ? 'portal' : null
  const mid_source = before?.mid_source === 'portal' && before.mid_count === parsed.mid_count ? 'portal' : null
  const { error } = await session.supabase.from('csm_billing_counts').upsert({
    line_id: parsed.lineId, month: parsed.month, start_count: parsed.start_count, mid_count: parsed.mid_count, start_note: parsed.note, mid_note: null, start_source, mid_source,
    updated_by_name: changed ? me : before?.updated_by_name ?? me,
    // A changed count needs verifying again.
    verified_by_name: parsed.verified ? (changed || !before?.verified_by_name ? me : before.verified_by_name) : null,
    invoiced: parsed.invoiced, updated_at: new Date().toISOString(), created_by: session.user.id,
  }, { onConflict: 'line_id,month' })
  return error ? failed('count', error) : done()
}

export async function saveInvoiceAction(input: InvoiceForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseInvoiceInput(input, istToday())
  if ('error' in parsed) return parsed
  const { id, ...row } = parsed
  // The follow-up date moves only when the note changes.
  if (row.credit_for) {
    const target = (await session.supabase.from('csm_invoices').select('account_id, status, currency').eq('id', row.credit_for).maybeSingle()).data
    const wrong = creditTargetError(target, row)
    if (wrong) return { error: wrong }
  }
  const before = id ? (await session.supabase.from('csm_invoices').select('followup_note, followup_on').eq('id', id).maybeSingle()).data : null
  const followup_on = !row.followup_note ? null : before && before.followup_note === row.followup_note ? before.followup_on : istToday()
  const { error } = id
    ? await session.supabase.from('csm_invoices').update({ ...row, followup_on, updated_at: new Date().toISOString() }).eq('id', id)
    : await session.supabase.from('csm_invoices').insert({ ...row, followup_on, source: 'manual', created_by: session.user.id })
  return error ? failed('invoice', error) : done()
}

export async function saveAdjustmentAction(input: AdjustmentForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseAdjustmentInput(input)
  if ('error' in parsed) return parsed
  const { id, ...row } = parsed
  const { error } = id
    ? await session.supabase.from('csm_adjustments').update(row).eq('id', id)
    : await session.supabase.from('csm_adjustments').insert({ ...row, source: 'manual', created_by: session.user.id })
  return error ? failed('adjustment', error) : done()
}

export async function saveSavePlanAction(input: SavePlanForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseSavePlanInput(input)
  if ('error' in parsed) return parsed
  const { id, ...row } = parsed
  const today = istToday()
  // The close date is set once, when the outcome is first recorded.
  const before = id ? (await session.supabase.from('csm_save_plans').select('outcome, closed_on').eq('id', id).maybeSingle()).data : null
  if (id && !before) return { error: 'Unknown save plan.' }
  const open = await session.supabase.from('csm_save_plans').select('id, account_id, outcome').eq('account_id', row.account_id).eq('outcome', 'open')
  if (open.error) return failed('save plan', open.error)
  if (secondOpenPlan(open.data ?? [], parsed)) return { error: SECOND_OPEN_PLAN }
  const closed_on = row.outcome === 'open' ? null : before?.outcome !== 'open' && before?.closed_on ? before.closed_on : today
  const { error } = id
    ? await session.supabase.from('csm_save_plans').update({ ...row, closed_on, updated_at: new Date().toISOString() }).eq('id', id)
    : await session.supabase.from('csm_save_plans').insert({ ...row, closed_on, opened_on: today, by_name: await myName(session), created_by: session.user.id })
  return error ? failed('save plan', error) : done()
}

/** Adds a step to the account's ICU log. Steps are kept as written: there is no edit or delete. */
export async function saveIcuStepAction(input: IcuStepForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseIcuStepInput(input, istToday())
  if ('error' in parsed) return parsed
  const account = await session.supabase.from('csm_accounts').select('id').eq('id', parsed.account_id).maybeSingle()
  if (!account.data) return { error: 'Unknown account.' }
  const { error } = await session.supabase.from('csm_icu_steps').insert({ ...parsed, by_name: await myName(session), created_by: session.user.id })
  return error ? failed('ICU step', error) : done()
}

/** One change (health, CSM or a module) to several of your accounts at once. Nothing is deleted. */
export async function bulkUpdateAccountsAction(input: BulkForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseBulkInput(input)
  if ('error' in parsed) return parsed
  const owned = await session.supabase.from('csm_accounts').select('id, modules').in('id', parsed.ids)
  if (owned.error) return failed('accounts', owned.error)
  if ((owned.data?.length ?? 0) !== parsed.ids.length) return { error: 'Unknown account.' }
  const updated_at = new Date().toISOString()
  const { patch } = parsed
  if ('module' in patch) {
    // Each account keeps its other modules, so this is one update per account.
    const results = await Promise.all((owned.data ?? []).map(row => session.supabase.from('csm_accounts').update({ modules: withModule(row.modules, patch.module, patch.value), updated_at }).eq('id', row.id)))
    const error = results.find(r => r.error)?.error
    return error ? failed('accounts', error) : done()
  }
  const { error } = await session.supabase.from('csm_accounts').update({ ...patch, updated_at }).in('id', parsed.ids)
  return error ? failed('accounts', error) : done()
}

/** Daily store totals from an operations portal download, for one of your accounts. A day uploaded again is replaced. */
export async function savePlatformDaysAction(input: PlatformUpload): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parsePlatformUpload(input, istToday())
  if ('error' in parsed) return parsed
  const account = await session.supabase.from('csm_accounts').select('id').eq('id', parsed.account_id).maybeSingle()
  if (!account.data) return { error: 'Unknown account.' }
  const uploaded_at = new Date().toISOString()
  const { error } = await session.supabase.from('csm_platform_days').upsert(parsed.days.map(d => ({ ...d, account_id: parsed.account_id, file_name: parsed.file_name, uploaded_at, created_by: session.user.id })), { onConflict: 'account_id,day' })
  return error ? failed('store status', error) : done()
}

/** Removes tenants from (or puts them back in) the store-count email list, or renames one for finance. */
export async function saveTenantsAction(input: TenantForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseTenantForm(input)
  if ('error' in parsed) return parsed
  const changed_by_name = await myName(session), changed_at = new Date().toISOString()
  const { error } = await session.supabase.from('csm_tenants').upsert(parsed.keys.map(k => ({ ...k, ...parsed.patch, changed_by_name, changed_at, created_by: session.user.id })), { onConflict: 'cluster,tenant' })
  return error ? failed('account list', error) : done()
}

/**
 * Sets which operations-portal URLs an account is, then fills this month's and last month's counts from the
 * portal counts already recorded (counts someone typed, verified or invoiced are left alone).
 */
export async function savePortalLinksAction(input: PortalLinkForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parsePortalLinks(input)
  if ('error' in parsed) return parsed
  const current = await session.supabase.from('csm_account_portals').select('cluster, tenant').eq('account_id', parsed.accountId)
  if (current.error) return failed('portal URLs', current.error)
  const want = new Set(parsed.keys.map(k => `${k.cluster}/${k.tenant}`))
  const have = new Set((current.data ?? []).map(k => `${k.cluster}/${k.tenant}`))
  for (const k of current.data ?? []) {
    if (want.has(`${k.cluster}/${k.tenant}`)) continue
    const { error } = await session.supabase.from('csm_account_portals').delete().eq('account_id', parsed.accountId).eq('cluster', k.cluster).eq('tenant', k.tenant)
    if (error) return failed('portal URLs', error)
  }
  const added = parsed.keys.filter(k => !have.has(`${k.cluster}/${k.tenant}`))
  if (added.length) {
    const { error } = await session.supabase.from('csm_account_portals').insert(added.map(k => ({ account_id: parsed.accountId, ...k, created_by: session.user.id })))
    if (error) return failed('portal URLs', error)
  }
  const thisMonth = `${istToday().slice(0, 7)}-01`
  const last = new Date(`${thisMonth}T00:00:00Z`); last.setUTCMonth(last.getUTCMonth() - 1)
  for (const month of [last.toISOString().slice(0, 10), thisMonth]) {
    const { error } = await session.supabase.rpc('csm_fill_counts_from_portal', { p_month: month })
    if (error) console.error('csm portal fill', error.message)
  }
  return done()
}

/** Starts the store-count job now (not only on the 1st and 15th): records today's portal counts, never emails finance. */
export async function fetchPortalNowAction(): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const started = await startStoreCountRun()
  return 'error' in started ? { error: started.error } : {}
}

/** The book's accounts linked to each portal URL, so the email uses the names the CSM team knows. */
async function portalAccounts(session: Session): Promise<PortalAccount[] | null> {
  const { data, error } = await session.supabase.from('csm_account_portals').select('cluster, tenant, csm_accounts(name, status, archived)')
  if (error) return null
  return (data ?? []).flatMap(r => {
    const a = (Array.isArray(r.csm_accounts) ? r.csm_accounts[0] : r.csm_accounts) as { name: string; status: string; archived: boolean } | null
    return a && !a.archived ? [{ cluster: r.cluster, tenant: r.tenant, name: a.name, status: a.status }] : []
  })
}

/** Saves the store-count email draft for a day. A sent email is kept as it was sent. */
export async function saveCountEmailAction(input: CountEmailForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseCountEmail(input)
  if ('error' in parsed) return parsed
  const existing = await session.supabase.from('csm_count_emails').select('sent_at').eq('snapshot_date', parsed.snapshot_date).maybeSingle()
  if (existing.data?.sent_at) return { error: 'This email was already sent.' }
  const { error } = await session.supabase.from('csm_count_emails').upsert({ ...parsed, updated_by_name: await myName(session), updated_at: new Date().toISOString(), created_by: session.user.id }, { onConflict: 'snapshot_date' })
  return error ? failed('email draft', error) : done()
}

/** Every store change in the period a count closes (after the 1st or 15th before it, up to its day), page by page. */
async function periodChanges(session: Session, day: string): Promise<{ data: OpsStoreChange[] | null; error: { message: string } | null }> {
  const data: OpsStoreChange[] = []
  for (let from = 0; ; from += 1000) {
    const res = await session.supabase.from('ops_store_changes').select('cluster, tenant, change_date, store_name, change, stores')
      .gt('change_date', periodStart(day)).lte('change_date', day).order('cluster').order('tenant').order('change_date').order('store_name').order('change').range(from, from + 999)
    if (res.error) return { data: null, error: res.error }
    data.push(...((res.data ?? []) as OpsStoreChange[]))
    if ((res.data?.length ?? 0) < 1000) return { data, error: null }
  }
}

/**
 * A portal URL's stores (name and status) on a count day, for the account page. Read-only: anyone who can see the
 * workspace can look.
 */
export async function storeListAction(input: StoreListForm): Promise<{ stores?: PortalStore[]; error?: string }> {
  const parsed = parseStoreListForm(input)
  if ('error' in parsed) return parsed
  const { supabase, user } = await getSessionUser()
  if (!user || !(await canSeeCsmWorkspace(supabase, user.id))) return { error: 'You cannot see the CSM workspace.' }
  const { data, error } = await supabase.from('ops_tenant_counts').select('stores').eq('cluster', parsed.cluster).eq('tenant', parsed.tenant).eq('snapshot_date', parsed.day).maybeSingle()
  if (error) return { error: 'Could not read the store list. Has the store-changes SQL been run?' }
  if (!Array.isArray(data?.stores)) return { error: 'No store names were saved with this count. They are saved with every count from now on.' }
  return { stores: data.stores as PortalStore[] }
}

/** Saves the draft, then sends it to finance from the app's mailbox, with replies going to whoever sent it. */
export async function sendCountEmailAction(input: CountEmailForm): Promise<CsmActionResult> {
  const session = await allowedUser()
  if (!session) return NO_ACCESS
  const parsed = parseCountEmail(input)
  if ('error' in parsed) return parsed
  const saved = await saveCountEmailAction(input)
  if (saved.error) return saved
  const [counts, tenants, linked, changes] = await Promise.all([
    session.supabase.from('ops_tenant_counts').select('cluster, tenant, snapshot_date, functional, non_functional, total').eq('snapshot_date', parsed.snapshot_date),
    session.supabase.from('csm_tenants').select('cluster, tenant, name, removed, changed_by_name, changed_at'),
    portalAccounts(session),
    periodChanges(session, parsed.snapshot_date),
  ])
  if (counts.error || tenants.error || !linked) return { error: 'Could not read the store counts.' }
  if (changes.error) return { error: 'Could not read the store changes. Has the store-changes SQL been run?' }
  const lines = emailLines(countRows((counts.data ?? []) as OpsTenantCount[], (tenants.data ?? []) as CsmTenantRow[], parsed.snapshot_date, linked, (changes.data ?? []) as OpsStoreChange[]), parsed.left_out)
  if (!lines.length) return { error: 'Tick at least one account.' }
  // Claim the email before sending, so two people pressing Send at once send it once.
  const by = await myName(session), sent_at = new Date().toISOString()
  const claim = await session.supabase.from('csm_count_emails').update({ sent_at, sent_by_name: by, sent_lines: lines }).eq('snapshot_date', parsed.snapshot_date).is('sent_at', null).select('snapshot_date')
  if (claim.error) return failed('email', claim.error)
  if (!claim.data?.length) return { error: 'This email was already sent.' }
  const body = emailBody(parsed.intro, lines, parsed.snapshot_date)
  const ok = await sendEmail({ to: parsed.to_address, subject: parsed.subject, ...body, replyTo: session.user.email ?? undefined })
  if (!ok) {
    await session.supabase.from('csm_count_emails').update({ sent_at: null, sent_by_name: null, sent_lines: null }).eq('snapshot_date', parsed.snapshot_date)
    return { error: 'The email could not be sent. Nothing was sent; try again.' }
  }
  return done()
}
