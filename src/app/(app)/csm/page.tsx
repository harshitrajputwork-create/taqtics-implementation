import { notFound, redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/supabase/server'
import { canSeeCsmWorkspace } from '@/lib/csm-access'
import { buildCsmAccounts, csmFor, type CsmRaw } from '@/lib/csm'
import type { CountEmailRow, CsmTenantRow, OpsStoreChange, OpsTenantCount, PortalAccount } from '@/lib/csm-counts'
import { istToday } from '@/lib/ist'
import CsmWorkspace from './CsmWorkspace'
import { canFetchNow } from '@/lib/store-count-run'
import { bulkUpdateAccountsAction, fetchPortalNowAction, savePlatformDaysAction, savePortalLinksAction, saveTenantsAction, saveCountEmailAction, sendCountEmailAction, saveAccountAction, saveAdjustmentAction, saveCountAction, saveInvoiceAction, saveIcuStepAction, saveLineAction, saveSavePlanAction, storeListAction } from './actions'

export const metadata = { title: 'CSM workspace' }

// Supabase returns at most 1,000 rows a request; the book has more counts and invoices than that.
const PAGE = 1000
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const data: T[] = []
  for (let from = 0; ; from += PAGE) {
    const res = await page(from, from + PAGE - 1)
    if (res.error) return { data: null, error: res.error }
    data.push(...(res.data ?? []))
    if ((res.data?.length ?? 0) < PAGE) return { data, error: null }
  }
}

export default async function CsmPage() {
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')
  // When an admin has limited who sees the workspace, everyone else gets a plain 404, admins included.
  if (!(await canSeeCsmWorkspace(supabase, user.id))) notFound()

  // The shared CSM book plus what the tracker already holds; nothing is fetched from client accounts.
  const [profile, accounts, lines, counts, invoices, adjustments, statusEvents, savePlans, platformDays, icuSteps, opsCounts, storeChanges, opsTenants, portalLinks, countEmails, clients, storeCounts, documents, markers, notes, goLive] = await Promise.all([
    supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle(),
    allRows((from, to) => supabase.from('csm_accounts').select('id, client_id, name, master_id, region, account_manager, size, status, store_count, user_count, billing_frequency, billing_unit, spoc_name, spoc_email, spoc_phone, loi_date, live_date, renewal_date, churned_on, churn_reason, churn_note, churn_confirmed_via, billed_till, paid_till, source, archived, csm_name, health, modules, checklist_count, audit_count, spoc_level1, spoc_level2, spoc_level3, csm_remarks').order('id').range(from, to)),
    allRows((from, to) => supabase.from('csm_billing_lines').select('id, account_id, label, billing_entity, status, billing_type, billing_cycle, service_start, account_manager, rate, currency, rate_note, position, archived').order('id').range(from, to)),
    allRows((from, to) => supabase.from('csm_billing_counts').select('line_id, month, start_count, mid_count, start_note, mid_note, updated_by_name, verified_by_name, invoiced, start_source, mid_source').gte('month', '2024-01-01').order('id').range(from, to)),
    allRows((from, to) => supabase.from('csm_invoices').select('id, account_id, invoice_no, invoice_date, billing_period, billing_name, currency, amount, due_date, status, paid_on, expected_on, followup_note, followup_on, received_amount, disputed, credit_for, source').order('id').range(from, to)),
    allRows((from, to) => supabase.from('csm_adjustments').select('id, account_id, on_date, kind, stores, currency, amount, remarks, confirmed_over, confirmed_by, approval_ref, collection_delay, source').order('id').range(from, to)),
    allRows((from, to) => supabase.from('csm_status_events').select('id, account_id, status, on_date, reason, note, by_name, created_at').order('id').range(from, to)),
    allRows((from, to) => supabase.from('csm_save_plans').select('id, account_id, opened_on, risk, plan, due_on, outcome, closed_on, outcome_note, by_name').order('id').range(from, to)),
    allRows((from, to) => supabase.from('csm_platform_days').select('account_id, day, functional, non_functional, added, removed, file_name').order('id').range(from, to)),
    allRows((from, to) => supabase.from('csm_icu_steps').select('id, account_id, on_date, step, by_name, created_at').order('id').range(from, to)),
    allRows((from, to) => supabase.from('ops_tenant_counts').select('cluster, tenant, snapshot_date, functional, non_functional, total').gte('snapshot_date', '2026-01-01').order('snapshot_date').order('cluster').order('tenant').range(from, to)),
    allRows((from, to) => supabase.from('ops_store_changes').select('cluster, tenant, change_date, store_name, change, stores').gte('change_date', '2026-01-01').order('change_date').order('cluster').order('tenant').order('store_name').order('change').range(from, to)),
    allRows((from, to) => supabase.from('csm_tenants').select('cluster, tenant, name, removed, changed_by_name, changed_at').order('cluster').order('tenant').range(from, to)),
    allRows((from, to) => supabase.from('csm_account_portals').select('account_id, cluster, tenant').order('account_id').order('cluster').order('tenant').range(from, to)),
    supabase.from('csm_count_emails').select('snapshot_date, to_address, subject, intro, left_out, updated_by_name, updated_at, sent_at, sent_by_name, sent_lines').order('snapshot_date', { ascending: false }).limit(200),
    supabase.from('clients').select('id, name, csm_name, handed_over_to_kam, is_handed_over, hold_status, flagged, stores_subscribed, mrr_usd, modules, account_url').order('name'),
    supabase.from('store_counts').select('client_id, snapshot_date, functional, non_functional, total').order('snapshot_date'),
    supabase.from('client_documents').select('client_id, doc_type, reference, signed_on, title'),
    supabase.from('client_markers').select('client_id, phase_id, marker, done_on').eq('marker', 'paid'),
    supabase.from('client_notes').select('client_id, created_at, author_name, content, is_blocker, blocker_resolved_at').eq('is_personal', false).not('client_id', 'is', null).order('created_at', { ascending: false }).limit(3000),
    supabase.from('rollout_confirmations').select('client_id, confirmed_date'),
  ])
  if (clients.error) throw new Error('Could not load accounts. Try again.')
  const book = { accounts, lines, counts, invoices, adjustments, statusEvents, savePlans, icuSteps, platformDays, opsTenants, portalLinks, countEmails }
  for (const [name, res] of Object.entries({ ...book, opsCounts, storeChanges, storeCounts, documents, markers, notes, goLive })) if (res.error) console.error('csm', name, res.error.message)

  const raw: CsmRaw = {
    accounts: accounts.data ?? [],
    lines: lines.data ?? [],
    counts: counts.data ?? [],
    clients: clients.data ?? [],
    storeCounts: storeCounts.data ?? [],
    documents: documents.data ?? [],
    markers: markers.data ?? [],
    notes: notes.data ?? [],
    goLive: goLive.data ?? [],
    invoices: invoices.data ?? [],
    adjustments: adjustments.data ?? [],
    statusEvents: statusEvents.data ?? [],
    savePlans: savePlans.data ?? [],
    icuSteps: icuSteps.data ?? [],
    platformDays: platformDays.data ?? [],
    portalLinks: portalLinks.data ?? [],
    portalCounts: (opsCounts.data ?? []) as OpsTenantCount[],
  }
  const accountById = new Map(raw.accounts.map(a => [a.id, a]))
  const linked: PortalAccount[] = raw.portalLinks!.flatMap(l => {
    const a = accountById.get(l.account_id)
    return a && !a.archived ? [{ cluster: l.cluster, tenant: l.tenant, name: a.name, status: a.status }] : []
  })
  const today = istToday()
  return (
    <div className="tracker-page p-3 sm:p-4 lg:p-6 w-full">
      <CsmWorkspace accounts={buildCsmAccounts(raw, today)} trackerOptions={raw.clients.map(c => ({ id: c.id, name: c.name }))} today={today}
        inputsReady={Object.values(book).every(res => !res.error)} me={csmFor(profile.data?.full_name)}
        actions={{ saveAccount: saveAccountAction, saveLine: saveLineAction, saveCount: saveCountAction, saveInvoice: saveInvoiceAction, saveAdjustment: saveAdjustmentAction, saveSavePlan: saveSavePlanAction, saveIcuStep: saveIcuStepAction, bulkUpdateAccounts: bulkUpdateAccountsAction, savePlatformDays: savePlatformDaysAction, saveTenants: saveTenantsAction, saveCountEmail: saveCountEmailAction, sendCountEmail: sendCountEmailAction, savePortalLinks: savePortalLinksAction, fetchPortalNow: fetchPortalNowAction, loadStoreList: storeListAction }}
        storeCounts={{ counts: (opsCounts.data ?? []) as OpsTenantCount[], tenants: (opsTenants.data ?? []) as CsmTenantRow[], emails: (countEmails.data ?? []) as CountEmailRow[], sender: process.env.SMTP_USER || null, linked, canFetch: canFetchNow(), changes: (storeChanges.data ?? []) as OpsStoreChange[] }} />
    </div>
  )
}
