// Private CSM workspace: the CSM book (accounts, billing lines, monthly counts) with "needs attention" flags
// that state facts. Nothing is pulled from client accounts, nothing is estimated or converted, and the page is
// hidden from everyone an admin has not picked, when an admin limits it.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')
// The local preview (src/app/sandbox/cof/csm, git-excluded) and the sheet importer (../legacy-import, outside the
// repo) exist only on the computer that runs them. Their checks run there and are skipped elsewhere, such as in CI.
const skipped = []
const present = file => fs.existsSync(path.join(root, file))
const actionFiles = () => ['src/app/(app)/csm/actions.ts', 'src/app/sandbox/cof/csm/actions.ts'].filter(f => present(f) || !skipped.push(f))
const csm = loadTs('src/lib/csm.ts')
const { buildCsmAccounts, portfolioSummary, churnSummary, upcomingRenewals, parseAccountInput, addMonths } = csm
const { csmVisible } = loadTs('src/lib/csm-access.ts', { 'server-only': {} })

const id = n => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const account = (n, extra = {}) => ({ id: id(n), client_id: null, name: `Account ${n}`, master_id: null, region: 'India', account_manager: 'Ashish', size: 'Small', status: 'active', store_count: null, user_count: null,
  billing_frequency: 'quarterly', billing_unit: null, spoc_name: null, spoc_email: null, spoc_phone: null, loi_date: null, live_date: '2025-03-10', renewal_date: null, churned_on: null, churn_reason: null,
  churn_note: null, churn_confirmed_via: null, billed_till: null, paid_till: null, source: 'sheet', ...extra })
const line = (n, accountN, extra = {}) => ({ id: id(50 + n), account_id: id(accountN), label: null, billing_entity: 'India', status: 'active', billing_type: 'store', billing_cycle: 'quarterly', service_start: null, account_manager: null, rate: 10, rate_note: null, position: n, ...extra })
const count = (lineN, month, start, extra = {}) => ({ line_id: id(50 + lineN), month, start_count: start, mid_count: null, start_note: null, mid_note: null, updated_by_name: 'Kevin', verified_by_name: null, invoiced: false, ...extra })
const client = (n, extra = {}) => ({ id: id(30 + n), name: `Tracker ${n}`, csm_name: 'Asha', handed_over_to_kam: null, is_handed_over: true, hold_status: null, flagged: false, stores_subscribed: 10, mrr_usd: '500.00', modules: ['Audit'], account_url: null, ...extra })
const today = '2026-12-17'
const raw = {
  accounts: [
    account(1, { client_id: id(31), renewal_date: '2027-06-30' }),
    account(2, { account_manager: null, region: 'UAE' }),
    account(3, { live_date: null, billing_frequency: null }),
    account(4, { status: 'churned', churned_on: '2026-06-01', churn_reason: 'price', billed_till: '2026-06-30', region: 'UAE', live_date: '2025-06-01' }),
    account(5, { status: 'hold' }),
  ],
  lines: [line(1, 1), line(2, 2, { account_manager: 'Siddharth' }), line(3, 2, { billing_type: 'user', label: 'HO users' }), line(4, 4, { status: 'churned' }), line(5, 5, { status: 'hold' }), line(6, 3)],
  counts: [
    count(1, '2026-09-01', 10), count(1, '2026-12-01', 10, { mid_count: 11, verified_by_name: 'Manasa' }),
    count(2, '2026-08-01', 40), count(2, '2026-09-01', 40), count(2, '2026-10-01', 38), count(2, '2026-12-01', null, { start_note: 'As per the shared excel sheet' }), count(2, '2026-11-01', 20),
    count(3, '2026-11-01', 75),
    count(4, '2026-05-01', 12), count(4, '2026-06-01', null, { start_note: 'Churned' }),
    count(5, '2026-11-01', 3), count(6, '2026-11-01', 5),
  ],
  clients: [client(1)],
  storeCounts: [{ client_id: id(31), snapshot_date: '2026-12-15', functional: 11, non_functional: 0, total: 11 }],
  documents: [{ client_id: id(31), doc_type: 'cof', reference: 'C-1', signed_on: '2025-02-01', title: null }],
  markers: [{ client_id: id(31), phase_id: null, marker: 'paid', done_on: '2025-03-02' }],
  notes: [{ client_id: id(31), created_at: '2026-12-10T10:00:00Z', author_name: 'Asha', content: 'Weekly call', is_blocker: false, blocker_resolved_at: null }],
  goLive: [],
  invoices: [], adjustments: [],
}
const accounts = buildCsmAccounts(raw, today)
const by = Object.fromEntries(accounts.map(a => [a.name.slice(-1), a]))

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log(`PASS ${name}`) }

check('no score and no usage feed: the page reads no submissions, and nothing shows a score, health band or estimate', () => {
  assert.doesNotMatch(read('src/app/(app)/csm/page.tsx'), /submission|fetch\(/)
  for (const key of ['score', 'health', 'signals', 'coverage', 'nextBilling', 'renewalEstimated', 'churnEstimated', 'startEstimated']) assert.ok(!(key in by[1]), key)
  for (const f of ['CsmWorkspace.tsx', 'MyAccounts.tsx', 'AccountDetail.tsx', 'QuarterReport.tsx', 'PlatformStores.tsx', 'StoreCountEmail.tsx', 'ChurnView.tsx', 'Invoices.tsx', 'BillingGrid.tsx']) {
    const ui = read(`src/app/(app)/csm/${f}`)
    // Visible text only: words inside quotes or between tags (code names like retention() are fine).
    assert.doesNotMatch(ui, /["'`>][^"'`<>{}\n=?([]*(?<![\w.])(\(est\.\)|\best\.|estimated|health score|healthy|at risk|\bwatch\b|retention|cohort|lookalike|win back|value in INR|stopped, not churned|pulse|check-in)(?![\w(.\]'])/i, f)
    assert.doesNotMatch(ui, /INR_PER|toInr/, f)
  }
})
check('a linked account with nothing wrong has no flags and uses the tracker; the mid-month count is the billed count', () => {
  assert.equal(by[1].billedStores, 11); assert.equal(by[1].functional, 11); assert.equal(by[1].linked.name, 'Tracker 1')
  assert.equal(by[1].renewal, '2027-06-30'); assert.deepEqual(by[1].risks, [])
  assert.equal(by[1].documents.length, 1)
})
check('flags state the fact with its figures; a text cell is kept as a note, not a count, and missing months stay empty', () => {
  const a = by[2]
  assert.equal(a.owner, 'Siddharth', 'falls back to the billing line account manager')
  // December has only a note on the store line and nothing on the user line: no December figure is made up.
  assert.deepEqual(a.billedSeries.map(m => [m.month, m.stores, m.users]), [['2026-08-01', 40, 0], ['2026-09-01', 40, 0], ['2026-10-01', 38, 0], ['2026-11-01', 20, 75]])
  assert.equal(a.billedStores, 20); assert.equal(a.billedUsers, 75)
  assert.equal(a.lines[0].latest.note, 'As per the shared excel sheet')
  const flag = key => a.risks.find(r => r.key === key)
  assert.equal(flag('billed_drop').detail, '40 to 20 stores since Aug 2026')
  assert.equal(flag('count_missing').detail, '1 of 2 billing lines not counted for Dec 2026')
  assert.ok(!a.risks.some(r => r.key === 'no_contact' || r.key === 'unpaid'), 'contact and payment are not judged without the tracker')
})
check('renewal shows only when entered; there is no check-in flag', () => {
  assert.ok(by[3].risks.some(r => r.key === 'count_missing'))
  for (const a of accounts) assert.ok(!a.risks.some(r => /pulse|check/.test(r.key)), a.name); assert.equal(by[1].pulse, undefined)
  assert.equal(by[2].renewal, null, 'no renewal date entered: none is assumed from go-live'); assert.equal(by[3].renewal, null)
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28')
})
check('only entered counts are billed: nothing is carried into a month nobody counted', () => {
  const lines = [{ billing_type: 'store', months: [{ month: '2026-01-01', start: 5, mid: null, note: null }, { month: '2026-02-01', start: null, mid: null, note: 'Churned ' }] },
    { billing_type: 'store', months: [{ month: '2026-01-01', start: 7, mid: 8, note: null }, { month: '2026-03-01', start: 0, mid: null, note: null }] }]
  assert.deepEqual(csm.billedByMonth(lines, '2026-12-01').map(m => [m.month, m.stores]), [['2026-01-01', 13], ['2026-03-01', 0]])
})
check('an account billed only per user is flagged on users, not on zero stores', () => {
  const [a] = buildCsmAccounts({ ...raw, accounts: [account(9)], lines: [line(9, 9, { billing_type: 'user', label: 'No. of Store Users' })], counts: [count(9, '2026-08-01', 100), count(9, '2026-11-01', 80)] }, today)
  assert.equal(a.unit, 'users'); assert.equal(a.billedUsers, 80); assert.equal(a.billedStores, 0)
  assert.equal(a.risks.find(r => r.key === 'billed_drop').detail, '100 to 80 users since Aug 2026')
})
check('hold accounts stay in the live book with a hold flag; churned go last, carry no flags and feed the churn analysis', () => {
  assert.equal(by[5].status, 'hold'); assert.ok(by[5].risks.some(r => r.key === 'hold'))
  assert.equal(accounts.at(-1).name, 'Account 4'); assert.deepEqual(by[4].risks, [])
  const churn = churnSummary(accounts)
  assert.equal(churn.churned.length, 1); assert.equal(churn.storesLost, 12); assert.equal(churn.rate, 0.2); assert.equal(churn.withReason, 1)
  assert.deepEqual(churn.byReason, [{ key: 'Price', count: 1, stores: 12 }])
  assert.deepEqual(churn.byRegion.map(r => r.key), ['UAE']); assert.deepEqual(churn.byYear.map(r => r.key), ['2026'])
  assert.equal(churn.avgMonthsToChurn, 12)
})
check('the live book summary leaves churned accounts out, visibly, and counts accounts needing attention', () => {
  const sum = portfolioSummary(accounts.filter(a => a.status !== 'churned'))
  assert.equal(sum.accounts, 4); assert.equal(sum.hold, 1); assert.equal(sum.billedStores, 11 + 20 + 5 + 3); assert.equal(sum.billedUsers, 75)
  assert.equal(sum.pulsed, undefined); assert.equal(sum.countsMissing, 2, 'accounts 2 and 3; a note counts as entered and hold accounts are not chased')
  assert.equal(sum.needAttention, 3); assert.equal(sum.storesNeedingAttention, 20 + 5 + 3)
  assert.match(read('src/app/(app)/csm/CsmWorkspace.tsx'), /churned not counted/)
})
check('renewals in 90 days skip churned accounts and list soonest first', () => {
  const list = upcomingRenewals([{ ...by[1], daysToRenewal: 80 }, { ...by[2], daysToRenewal: 10 }, { ...by[4], daysToRenewal: 5 }, { ...by[3], daysToRenewal: 120 }])
  assert.deepEqual(list.map(a => a.name), ['Account 2', 'Account 1'])
})
check('account inputs are checked', () => {
  const form = { name: ' New Co ', clientId: '', region: 'KSA', accountManager: 'Kevin', size: 'Medium', status: 'active', storeCount: '12', userCount: '', billingFrequency: 'yearly', billingUnit: '',
    spocName: '', spocEmail: '', spocPhone: '', loiDate: '', liveDate: '2026-11-01', renewalDate: '', churnedOn: '2026-01-01', churnReason: 'price', churnNote: 'x', churnConfirmedVia: '', billedTill: '', paidTill: '' }
  const ok = parseAccountInput(form, today)
  assert.equal(ok.name, 'New Co'); assert.equal(ok.store_count, 12); assert.equal(ok.id, null); assert.equal(ok.churned_on, null); assert.equal(ok.churn_reason, null); assert.equal(ok.churn_note, null)
  assert.equal(parseAccountInput({ ...form, name: ' ' }, today).error, 'Enter the account name.')
  assert.equal(parseAccountInput({ ...form, storeCount: '1.5' }, today).error, 'Store and user counts must be whole numbers.')
  assert.equal(parseAccountInput({ ...form, spocEmail: 'nope' }, today).error, 'Enter a valid SPOC email.')
  assert.equal(parseAccountInput({ ...form, status: 'churned', churnReason: '' }, today).error, 'Choose why the account churned.')
  assert.equal(parseAccountInput({ ...form, status: 'churned', churnedOn: '2027-01-01' }, today).error, 'The churn date cannot be in the future.')
  assert.equal(parseAccountInput({ ...form, status: 'churned' }, today).churn_reason, 'price')
})
check('a live account owned by someone outside the current CSM team is flagged, not reassigned', () => {
  const [a] = buildCsmAccounts({ ...raw, accounts: [account(8, { account_manager: 'Kevin Thomas' })], lines: [], counts: [] }, today)
  assert.equal(a.owner, 'Kevin Thomas'); assert.equal(a.risks.find(r => r.key === 'owner_not_current').detail, 'Kevin Thomas')
  assert.ok(!by[1].risks.some(r => r.key === 'owner_not_current')); assert.deepEqual(by[4].risks, [], 'churned accounts are not chased')
})
check('an admin chooses who sees the workspace: everyone by default, or only the people picked', () => {
  assert.equal(csmVisible({ only_listed: false }, false), true, 'open to everyone by default')
  assert.equal(csmVisible({ only_listed: true }, true), true)
  assert.equal(csmVisible({ only_listed: true }, false), false, 'not picked: hidden, admins included')
  assert.equal(csmVisible(null, true), false, 'setting unreadable (SQL not run): hidden')
  const action = read('src/app/(app)/settings/csm/actions.ts')
  assert.match(action, /requireMutation\('admin'\)/, 'only admins change it')
  assert.match(action, /Pick at least one person, or choose Everyone\./)
  assert.match(read('src/app/(app)/settings/SettingsView.tsx'), /href="\/settings\/csm"/)
  assert.match(read('src/app/(app)/settings/csm/page.tsx'), /if \(me\?\.role !== 'admin'\) redirect/)
  assert.doesNotMatch(read('src/lib/csm-access.ts'), /process\.env/, 'no email list in server settings any more')
})
check('page, sidebar and both actions are gated; actions write only the CSM tables and notify nobody', () => {
  assert.match(read('src/app/(app)/csm/page.tsx'), /if \(!\(await canSeeCsmWorkspace\(supabase, user\.id\)\)\) notFound\(\)/)
  assert.match(read('src/app/(app)/layout.tsx'), /const showCsm = await canSeeCsmWorkspace\(supabase, user\.id\)/)
  assert.match(read('src/components/Sidebar.tsx'), /\{showCsm && <NavLink href="\/csm"/)
  assert.match(read('src/lib/csm-access.ts'), /^import 'server-only'/)
  const actions = read('src/app/(app)/csm/actions.ts')
  assert.match(actions, /if \(!user \|\| !\(await canSeeCsmWorkspace\(supabase, user\.id\)\)\) return null/)
  assert.match(actions, /if \(data\?\.role !== 'admin' && data\?\.role !== 'member'\) return null/, 'visitors only look')
  const tables = [...new Set([...actions.matchAll(/\.from\('([a-z_]+)'\)/g)].map(m => m[1]))].sort()
  assert.deepEqual(tables, ['csm_account_portals', 'csm_accounts', 'csm_adjustments', 'csm_billing_counts', 'csm_billing_lines', 'csm_count_emails', 'csm_icu_steps', 'csm_invoices', 'csm_platform_days', 'csm_save_plans', 'csm_status_events', 'csm_tenants', 'ops_store_changes', 'ops_tenant_counts', 'profiles'])
  assert.deepEqual([...actions.matchAll(/\.from\('ops_tenant_counts'\)\.(\w+)/g)].map(m => m[1]), ['select', 'select'], 'portal counts are only read (for the email and a store list); the job writes them')
  assert.deepEqual([...actions.matchAll(/\.from\('ops_store_changes'\)\.(\w+)/g)].map(m => m[1]), ['select'], 'store changes are only read; the job writes them')
  assert.match(actions, /export async function storeListAction[\s\S]*?if \(!user \|\| !\(await canSeeCsmWorkspace\(supabase, user\.id\)\)\) return/, 'the store list is read only by people who can see the workspace')
  assert.deepEqual([...actions.matchAll(/\.from\('profiles'\)\.(\w+)/g)].map(m => m[1]), ['select', 'select'], 'profiles is only read, for your role and name')
  const updates = [...actions.matchAll(/\.update\([^\n]*/g)].map(m => m[0])
  assert.equal(updates.length, 9, 'accounts, lines, invoices, adjustments, save plans, the two bulk account updates, and claiming / releasing a store-count email')
  assert.doesNotMatch(actions, /\.eq\('created_by'/, 'the team shares one book; the database decides who can edit')
  for (const i of actions.match(/\.(insert|upsert)\([\s\S]*?\)(?=\n|\.select)/g)) assert.match(i, /created_by: session\.user\.id/, 'every new row records who entered it')
  assert.equal((actions.match(/const session = await allowedUser\(\)\n  if \(!session\) return NO_ACCESS/g) ?? []).length, 14, 'all fourteen actions are gated')
  assert.deepEqual([...actions.matchAll(/\.from\('(\w+)'\)\.delete\(/g)].map(m => m[1]), ['csm_account_portals'], 'nothing is deleted but an unlinked portal URL')
  assert.deepEqual([...actions.matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1]), ['next/cache', '@/lib/supabase/server', '@/lib/csm-access', '@/lib/csm', '@/lib/csm-billing', '@/lib/csm-platform', '@/lib/csm-counts', '@/lib/store-count-run', '@/lib/email', '@/lib/ist'], 'no Slack or notification imports')
  assert.equal((actions.match(/sendEmail\(/g) ?? []).length, 1, 'the only email is the store-count email someone chose to send')
  assert.match(actions, /\.is\('sent_at', null\)/, 'an email is claimed before sending, so it goes once')
  const page = read('src/app/(app)/csm/page.tsx')
  for (const table of ['csm_billing_counts', 'csm_invoices']) assert.match(page, new RegExp(`allRows\\(\\(from, to\\) => supabase\\.from\\('${table}'\\)[^\\n]*\\.range\\(from, to\\)\\)`), `${table} is read in pages, past the 1,000-row cap`)
})
check('the SQL lets only people who can see the workspace read the book, members and admins edit it, and grants no delete on the book', () => {
  const sql = read('supabase/migrations/20261218120000_csm_workspace.sql')
  assert.match(sql, /ARRAY\['csm_accounts', 'csm_billing_lines', 'csm_billing_counts', 'csm_invoices', 'csm_adjustments', 'csm_status_events', 'csm_save_plans', 'csm_icu_steps', 'csm_platform_days', 'csm_tenants', 'csm_count_emails'\]/)
  assert.equal((sql.match(/^CREATE TABLE public\.csm_(?!members|settings)/gm) ?? []).length, 11, 'every CSM table is in the RLS loop')
  assert.match(sql, /GRANT SELECT ON public\.ops_tenant_counts TO authenticated;\nCREATE POLICY team_read ON public\.ops_tenant_counts FOR SELECT TO authenticated USING \(\(SELECT private\.can_see_csm\(\)\)\)/, 'portal counts: read by the team only, no app writes')
  assert.match(sql, /REVOKE ALL ON public\.%I FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /FOR SELECT TO authenticated USING \(\(SELECT private\.can_see_csm\(\)\)\)/)
  assert.match(sql, /FOR INSERT TO authenticated WITH CHECK \(created_by = \(SELECT auth\.uid\(\)\) AND \(SELECT private\.can_see_csm\(\)\) AND/)
  assert.match(sql, /FOR UPDATE TO authenticated USING \(\(SELECT private\.can_see_csm\(\)\)\) WITH CHECK \(\(SELECT private\.can_see_csm\(\)\) AND/)
  // Who can see it: everyone in the workspace reads the choice; only admins change it.
  assert.match(sql, /CREATE POLICY admins_update ON public\.csm_settings FOR UPDATE TO authenticated USING \(\(SELECT private\.workspace_role\(\)\) = 'admin'\)/)
  assert.match(sql, /CREATE POLICY admins_insert ON public\.csm_members FOR INSERT TO authenticated WITH CHECK \(\(SELECT private\.workspace_role\(\)\) = 'admin'\)/)
  assert.match(sql, /CREATE POLICY admins_delete ON public\.csm_members FOR DELETE TO authenticated USING \(\(SELECT private\.workspace_role\(\)\) = 'admin'\)/)
  assert.match(sql, /NOT COALESCE\(\(SELECT s\.only_listed FROM public\.csm_settings s WHERE s\.id\), true\)/, 'a missing setting hides the workspace')
  assert.match(sql, /INSERT INTO public\.csm_settings \(id\) VALUES \(true\);/, 'starts open to everyone')
  assert.doesNotMatch(sql, /INSERT INTO public\.csm_members/, 'nobody is written into the migration')
  assert.match(sql, /csm_accounts_name ON public\.csm_accounts \(lower\(btrim\(name\)\)\)/, 'one account per name across the team')
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE ON/)
  assert.deepEqual([...sql.matchAll(/GRANT [^;]*DELETE ON ([\w.]+)|FOR DELETE[^;]*?ON ([\w.]+)|POLICY \w+ ON ([\w.]+) FOR DELETE/g)].map(m => m[1] ?? m[2] ?? m[3]), ['public.csm_members', 'public.csm_members'], 'only the picked-people list can lose rows; the book is never deleted from')
  assert.doesNotMatch(sql, /public\.clients\s+ADD|ALTER TABLE public\.clients/, 'the book lives in its own tables, not on clients')
})

// ---------------------------------------------------------------- billing, invoices, adjustments
const billing = loadTs('src/lib/csm-billing.ts')
const inv = (n, extra = {}) => ({ id: id(70 + n), account_id: id(2), invoice_no: `INV-${n}`, invoice_date: '2026-10-01', billing_period: 'Quarterly', billing_name: null, currency: 'INR', amount: '1000', due_date: '2026-10-16', status: 'open', paid_on: null, expected_on: null, followup_note: null, followup_on: null, received_amount: null, disputed: false, credit_for: null, source: 'sheet', ...extra })

check('invoice state and age follow the due date entered; no due date is never overdue; nothing is converted', () => {
  const o = billing.invoiceOf(inv(1), today)
  assert.equal(o.state, 'overdue'); assert.equal(o.daysOverdue, 62); assert.equal(o.bucket, '61-90')
  assert.equal(billing.invoiceOf(inv(2, { due_date: '2026-12-31' }), today).state, 'due')
  const noDue = billing.invoiceOf(inv(3, { due_date: null, invoice_date: '2026-11-20' }), today)
  assert.equal(noDue.state, 'due'); assert.equal(noDue.noDueDate, true); assert.equal(noDue.daysOverdue, null, 'no due date entered: never called overdue')
  assert.ok(!('inr' in billing.invoiceOf(inv(4, { currency: 'USD', amount: 100 }), today)))
  const p = billing.invoiceOf(inv(6, { status: 'paid', paid_on: '2026-10-11' }), today)
  assert.equal(p.state, 'paid'); assert.equal(p.daysToPay, 10); assert.equal(p.daysOverdue, null)
  assert.equal(billing.invoiceOf(inv(7, { status: 'credit_note' }), today).state, 'credit_note')
})
check('the invoice summary adds up outstanding, overdue, ageing and time to pay', () => {
  const list = [inv(1), inv(2, { due_date: '2026-12-31', amount: 500 }), inv(3, { currency: 'USD', amount: 10, due_date: '2026-08-01' }), inv(4, { status: 'paid', paid_on: '2026-10-11' }), inv(5, { status: 'paid', paid_on: '2026-11-30' }), inv(6, { status: 'void' })].map(i => billing.invoiceOf(i, today))
  const s = billing.invoiceSummary(list, today)
  assert.deepEqual(s.outstanding, { INR: 1500, USD: 10 }); assert.deepEqual(s.overdue, { INR: 1000, USD: 10 }); assert.equal(s.overdueCount, 2); assert.equal(s.dueCount, 1)
  assert.deepEqual(s.byBucket['61-90'], { count: 1, amount: { INR: 1000 } }); assert.deepEqual(s.byBucket['90+'], { count: 1, amount: { USD: 10 } })
  assert.equal(s.avgDaysToPay, Math.round((10 + 60) / 2)); assert.equal(s.onTimeRate, 0.5)
})
check('an invoice past its due date is flagged with its number and days', () => {
  const [a] = buildCsmAccounts({ ...raw, accounts: [account(2)], invoices: [inv(1)] }, today)
  assert.equal(a.risks.find(r => r.key === 'overdue_invoice').detail, 'INV-1: 62 days past due'); assert.deepEqual(a.overdue, { INR: 1000 })
})
check('the month grid: billed count, change, tracker suggestion, missing and verified by the same person', () => {
  const linked = { id: id(1), name: 'L', owner: 'Ashish', status: 'active', linked: {}, storeSeries: [{ date: '2026-12-01', functional: 11 }, { date: '2026-12-15', functional: 12 }],
    lines: [{ id: id(91), account_id: id(1), label: null, billing_entity: null, billing_type: 'store', billing_cycle: null, status: 'active', rate: null, rate_note: null,
      months: [{ month: '2026-11-01', start: 10, mid: null, note: null, updatedBy: 'A', verifiedBy: null, invoiced: false }, { month: '2026-12-01', start: 10, mid: 12, note: null, updatedBy: 'Nikhil', verifiedBy: 'nikhil', invoiced: true }] },
    { id: id(92), account_id: id(1), label: 'HO users', billing_entity: null, billing_type: 'user', billing_cycle: null, status: 'active', rate: null, rate_note: null, months: [] },
    { id: id(93), account_id: id(1), label: 'Old', billing_entity: null, billing_type: 'store', billing_cycle: null, status: 'churned', rate: null, rate_note: null, months: [] }] }
  const rows = billing.gridRows([linked, { ...linked, id: id(3), status: 'churned' }], '2026-12-01')
  assert.equal(rows.length, 2, 'churned accounts and churned lines are left out')
  const [store, users] = rows.sort((a, b) => a.line.billing_type.localeCompare(b.line.billing_type))
  assert.equal(store.billable, 12); assert.equal(store.previous, 10); assert.equal(store.change, 2); assert.equal(store.state, 'verified'); assert.equal(store.selfVerified, true)
  assert.deepEqual(store.suggestion, { start: 11, mid: 12 })
  assert.equal(users.state, 'missing'); assert.equal(users.suggestion, null, 'no store suggestion for a user line')
  const sum = billing.gridSummary(rows)
  assert.deepEqual([sum.lines, sum.entered, sum.verified, sum.invoiced, sum.stores, sum.users, sum.changed], [2, 1, 1, 1, 12, 0, 1])
  assert.equal(billing.jobCountNear([{ date: '2026-12-05', functional: 3 }], '2026-12-01'), null, 'more than 3 days away is not a suggestion')
})
check('count, line, invoice and adjustment inputs are checked', () => {
  const count = { lineId: id(91), month: '2026-12-01', start: '10', mid: '', note: '', verified: true, invoiced: false }
  assert.deepEqual(billing.parseCountInput(count, today), { lineId: id(91), month: '2026-12-01', start_count: 10, mid_count: null, note: null, verified: true, invoiced: false })
  assert.equal(billing.parseCountInput({ ...count, start: '', verified: true }, today).error, 'Enter a count before verifying it.')
  assert.equal(billing.parseCountInput({ ...count, start: '2.5' }, today).error, 'Counts must be whole numbers.')
  assert.equal(billing.parseCountInput({ ...count, month: '2026-12-15' }, today).error, 'Pick a month.')
  assert.equal(billing.parseCountInput({ ...count, month: '2027-01-01' }, today).error, 'You cannot enter a count for a month that has not started.')
  const line = { accountId: id(1), label: ' HO ', billingEntity: '', billingType: 'user', billingCycle: 'quarterly', status: 'active', rate: '12.5', currency: 'USD', serviceStart: '' }
  assert.equal(billing.parseLineInput(line).rate, 12.5); assert.equal(billing.parseLineInput(line).label, 'HO')
  assert.equal(billing.parseLineInput({ ...line, billingType: 'x' }).error, 'Choose per store, per user or fixed.')
  const invoice = { accountId: id(1), invoiceNo: 'PTPL/1', invoiceDate: '2026-12-01', billingPeriod: 'Quarterly', currency: 'USD', amount: '1,200', dueDate: '2026-12-16', status: 'open', paidOn: '2026-12-02', expectedOn: '', followupNote: '', received: '', disputed: false, creditFor: '' }
  const ok = billing.parseInvoiceInput(invoice, today)
  assert.equal(ok.amount, 1200); assert.equal(ok.paid_on, null, 'an unpaid invoice has no paid date')
  assert.equal(billing.parseInvoiceInput({ ...invoice, status: 'paid', paidOn: '' }, today).error, 'Enter the date it was paid.')
  assert.equal(billing.parseInvoiceInput({ ...invoice, status: 'paid', paidOn: '2027-01-01' }, today).error, 'The payment date cannot be in the future.')
  assert.equal(billing.parseInvoiceInput({ ...invoice, dueDate: '2026-11-01' }, today).error, 'The due date is before the invoice date.')
  assert.equal(billing.parseInvoiceInput({ ...invoice, currency: 'EUR' }, today).error, 'Choose the currency.')
  const adj = { accountId: id(1), onDate: '', kind: 'credit_note', stores: '', currency: '', amount: '500', remarks: 'x', confirmedOver: '', confirmedBy: '', approvalRef: '', collectionDelay: '' }
  assert.equal(billing.parseAdjustmentInput(adj).error, 'Choose the currency for the amount.')
  assert.equal(billing.parseAdjustmentInput({ ...adj, currency: 'INR' }).on_date, null, 'the date is optional, as in the sheet')
  assert.equal(billing.parseAdjustmentInput({ ...adj, currency: 'INR', remarks: ' ' }).error, 'Describe the adjustment.')
})
check('the billed-count rule still to confirm lives in one place; there are no exchange rates', () => {
  assert.equal(billing.INR_PER, undefined); assert.equal(billing.PAYMENT_TERMS_DAYS, undefined)
  assert.match(billing.BILLABLE_RULE, /15th/)
  assert.deepEqual(billing.billable({ start: 10, mid: null }), 10); assert.equal(billing.billable({ start: 10, mid: 12 }), 12)
})

check('part payments, linked credit notes and disputes change what is left to collect', () => {
  const list = billing.invoicesOf([
    inv(1, { received_amount: '400' }),
    inv(2), inv(3, { status: 'credit_note', amount: '1000', credit_for: id(72) }),
    inv(4, { currency: 'USD', amount: '100' }), inv(5, { status: 'credit_note', currency: 'INR', amount: '4150', credit_for: id(74) }),
    inv(6, { disputed: true }),
  ], today)
  const [part, settled, , half, , disputed] = list
  assert.equal(part.state, 'overdue'); assert.equal(part.outstanding, 600)
  assert.equal(settled.state, 'settled', 'a credit note for the whole amount settles it'); assert.equal(settled.outstanding, 0)
  assert.equal(half.outstanding, 100, 'a credit note in another currency is not converted, so it is not taken off')
  const s = billing.invoiceSummary(list, today)
  assert.deepEqual(s.overdue, { INR: 600, USD: 100 }); assert.deepEqual(s.disputed, { INR: 1000 }); assert.equal(s.disputedCount, 1); assert.equal(s.partPaidCount, 1)
  assert.equal(disputed.state, 'overdue')
  const [a] = buildCsmAccounts({ ...raw, accounts: [account(2)], invoices: [inv(6, { disputed: true })] }, today)
  assert.ok(!a.risks.some(r => r.key === 'overdue_invoice'), 'a disputed invoice is not flagged'); assert.deepEqual(a.outstanding, { INR: 1000 }); assert.deepEqual(a.overdue, {})
  const form = { accountId: id(1), invoiceNo: 'X', invoiceDate: '2026-12-01', billingPeriod: '', currency: 'INR', amount: '1000', dueDate: '', status: 'open', paidOn: '', expectedOn: '', followupNote: '', received: '1000', disputed: false, creditFor: '' }
  assert.equal(billing.parseInvoiceInput(form, today).error, 'The full amount is received: mark it paid instead.')
  const paid = billing.parseInvoiceInput({ ...form, received: '200', disputed: true, status: 'paid', paidOn: '2026-12-10' }, today)
  assert.equal(paid.received_amount, null); assert.equal(paid.disputed, false, 'part payments and disputes are for unpaid invoices only')
  assert.equal(billing.parseInvoiceInput({ ...form, status: 'credit_note', creditFor: id(71) }, today).credit_for, id(71))
  assert.equal(billing.parseInvoiceInput({ ...form, received: '', status: 'open', creditFor: id(71) }, today).credit_for, null)
})
check('status changes are logged; the churn date shows only when entered, and analysis places an undated churn after the last count', () => {
  const form = { name: 'A', status: 'churned', churnedOn: '', churnReason: 'price' }
  const input = { ...parseAccountInput({ name: 'A', status: 'active' }, today), status: 'churned', churned_on: null, churn_reason: 'price', churn_note: 'Too costly' }
  assert.deepEqual(csm.statusEventFor('active', input, today), { status: 'churned', on_date: today, reason: 'price', note: 'Too costly' })
  assert.equal(csm.statusEventFor('churned', input, today), null, 'no event when the status is unchanged')
  assert.equal(csm.statusEventFor(null, { ...input, status: 'active' }, today).status, 'active', 'a new account starts its history')
  void form
  assert.equal(by[4].churnMonth, '2026-06-01'); assert.equal(by[4].churnDate, '2026-06-01')
  const [undated] = buildCsmAccounts({ ...raw, accounts: [account(4, { status: 'churned', churned_on: null, billed_till: '2026-09-30' })], lines: [line(4, 4)], counts: [count(4, '2026-03-01', 8), count(4, '2026-04-01', 8)] }, today)
  assert.equal(undated.churnDate, null, 'billed-till is not a churn date'); assert.equal(undated.lastBilledMonth, '2026-04-01'); assert.equal(undated.churnMonth, '2026-05-01')
  const [back] = buildCsmAccounts({ ...raw, accounts: [account(4, { status: 'churned', churned_on: null, billed_till: null })], statusEvents: [{ id: id(90), account_id: id(4), status: 'churned', on_date: '2026-07-20', reason: 'budget', note: null, by_name: 'Nikhil', created_at: '2026-07-20T00:00:00Z' }] }, today)
  assert.equal(back.churnMonth, '2026-07-01', 'a logged churn date is used'); assert.equal(back.statusEvents.length, 1)
  assert.equal(by[3].startMonth, '2026-11-01'); assert.equal(by[3].liveSince, null)
})
check('save plans need a plan, and a closed one says what happened', () => {
  const f = { accountId: id(1), risk: 'Invoice overdue', plan: ' Call the CFO ', dueOn: '2027-01-10', outcome: 'open', outcomeNote: '' }
  assert.deepEqual(csm.parseSavePlanInput(f), { id: null, account_id: id(1), risk: 'Invoice overdue', plan: 'Call the CFO', due_on: '2027-01-10', outcome: 'open', outcome_note: null })
  assert.equal(csm.parseSavePlanInput({ ...f, plan: ' ' }).error, 'Write what you will do to keep the account.')
  assert.equal(csm.parseSavePlanInput({ ...f, outcome: 'saved' }).error, 'Say what happened.')
  assert.equal(csm.parseSavePlanInput({ ...f, outcome: 'won' }).error, 'Choose the outcome.')
})

// ---------------------------------------------------------------- churn analysis
const churnLib = loadTs('src/lib/csm-churn.ts')
const series = (n, values, extra = {}) => {
  const months = Object.keys(values)
  return { account: account(n, extra), line: line(n, n), counts: months.map(m => count(n, m, values[m])) }
}
const book = parts => buildCsmAccounts({ ...raw, accounts: parts.map(p => p.account), lines: parts.map(p => p.line), counts: parts.flatMap(p => p.counts), invoices: parts.flatMap(p => p.invoices ?? []) }, today)
const monthsFrom = (from, n, value) => Object.fromEntries(Array.from({ length: n }, (_, i) => [addMonths(from, i), typeof value === 'function' ? value(i) : value]))

check('month-by-month movement adds up over accounts counted in both months; a month nobody counted is left out, not a loss', () => {
  const book1 = book([
    series(1, monthsFrom('2025-10-01', 15, 10)),                                                   // steady
    series(2, monthsFrom('2025-10-01', 15, i => (i < 10 ? 20 : 30))),                               // grew in Aug 2026
    series(3, monthsFrom('2025-10-01', 6, 8), { status: 'churned', churned_on: null, live_date: null }), // churned: last count Mar 2026
    series(4, monthsFrom('2026-05-01', 8, 5), { live_date: null }),                                  // new in May 2026
    series(5, monthsFrom('2025-10-01', 9, 6), { live_date: null }),                                  // live but counts stopped in Jun 2026
  ])
  const rows = churnLib.movement(book1, '2026-12-01', 'stores')
  for (const r of rows) assert.equal(r.end, r.start + r.back + r.new + r.growth - r.shrink - r.churned)
  const at = m => rows.find(r => r.month === m)
  assert.equal(at('2026-04-01').churned, 8); assert.deepEqual(at('2026-04-01').names.churned.map(x => x.name), ['Account 3'])
  assert.equal(at('2026-05-01').new, 5); assert.equal(at('2026-08-01').growth, 10)
  assert.deepEqual(at('2026-07-01').notCounted, ['Account 5'], 'a live account with no July count is left out, not counted as lost')
  assert.equal(at('2026-07-01').shrink, 0)
  const kept = churnLib.retention(book1, '2026-12-01', 'stores')
  assert.equal(kept.start, 10 + 20 + 8); assert.equal(kept.end, 10 + 30); assert.equal(kept.kept, 10 + 20)
  assert.deepEqual(kept.excluded.map(x => x.name), ['Account 5'], 'live accounts with no count now are listed, not counted as lost')
})
check('cohorts follow the start month and skip accounts already billing when the sheet starts', () => {
  const accountsC = book([
    series(1, monthsFrom('2025-01-01', 24, 4), { live_date: null }),
    series(2, monthsFrom('2025-02-01', 7, 4), { live_date: null, status: 'churned' }),
    series(3, monthsFrom('2024-12-01', 25, 4), { live_date: null }),
  ])
  const [first, h1] = churnLib.cohorts(accountsC, '2026-12-01')
  assert.equal(first.key, 'before'); assert.equal(first.accounts, 1)
  assert.equal(h1.label, '2025 Jan–Jun'); assert.equal(h1.accounts, 2); assert.equal(h1.liveNow, 1)
  assert.deepEqual(h1.at.map(p => [p.months, p.eligible, p.kept]), [[6, 2, 2], [12, 2, 1], [18, 2, 1], [24, 0, 0]], 'not 24 months old yet')
})
check('no judgement calls: no warning-sign scoring, no win-back list, no preventable split', () => {
  for (const name of ['warningSigns', 'winBack', 'preventability', 'NOT_PREVENTABLE', 'MIN_SAMPLE']) assert.equal(churnLib[name], undefined, name)
})
check('working stores above billed are found from the tracker count for linked accounts, using only the month\'s own counts', () => {
  const rows = billing.unbilledStores(accounts, '2026-12-01')
  assert.deepEqual(rows, [], 'account 1 bills 11 and the job saw 11')
  const a = buildCsmAccounts({ ...raw, storeCounts: [{ client_id: id(31), snapshot_date: '2026-12-15', functional: 14, non_functional: 0, total: 14 }] }, today).find(x => x.id === id(1))
  assert.deepEqual(billing.unbilledStores([a], '2026-12-01').map(u => [u.billed, u.functional, u.gap]), [[11, 14, 3]])
  assert.deepEqual(billing.unbilledStores([a], '2026-11-01'), [], 'a later job count is not used for an earlier month')
})

check('an account or line entered by mistake is kept but left out of every total', () => {
  const list = buildCsmAccounts({ ...raw, accounts: [account(1), account(2, { archived: true })], lines: [line(1, 1), line(7, 1, { archived: true }), line(2, 2)], counts: [count(1, '2026-12-01', 10), count(7, '2026-12-01', 99), count(2, '2026-12-01', 40)] }, today)
  const a1 = list.find(a => a.id === id(1)), a2 = list.find(a => a.id === id(2))
  assert.equal(a1.billedStores, 10, 'the mistaken line is left out'); assert.equal(a1.lines.length, 1)
  assert.equal(a2.archived, true)
  assert.equal(parseAccountInput({ name: 'A', status: 'active', archived: true }, today).archived, true)
  assert.equal(billing.parseLineInput({ accountId: id(1), label: '', billingEntity: '', billingType: 'store', billingCycle: '', status: 'active', rate: '', serviceStart: '', archived: true }).archived, true)
  const ws = read('src/app/(app)/csm/CsmWorkspace.tsx')
  assert.match(ws, /const scoped = inScope\.filter\(a => !a\.archived\)/, 'every view and total uses accounts not entered by mistake')
  assert.match(ws, /const team = accounts\.filter\(a => !a\.archived && /)
  assert.match(ws, /<TeamOverview accounts=\{team\}/)
  for (const view of ['ChurnSection', 'BillingGrid', 'InvoicesView', 'AdjustmentsView']) assert.match(ws, new RegExp(`<${view} accounts=\\{scoped\\}`))
  assert.match(ws, /<ChurnView accounts=\{accounts\}/, 'the churn section passes on what it was given')
  // My accounts gets the mistakes too, for their own tab only: every other tab leaves them out.
  const mine = read('src/app/(app)/csm/MyAccounts.tsx')
  for (const m of mine.matchAll(/\{ key: '(\w+)', label: [^}]*\}, test: ([^\n]*) \}/g)) if (m[1] !== 'mistake') assert.match(m[2], /notChurned\(a\)|!a\.archived/, m[1])
})
check('a credit note beyond what is left, or against a paid invoice, is a refund owed', () => {
  const list = billing.invoicesOf([
    inv(1, { received_amount: '600' }), inv(2, { status: 'credit_note', amount: '700', credit_for: id(71) }),
    inv(3, { status: 'paid', paid_on: '2026-10-10' }), inv(4, { status: 'credit_note', amount: '250', credit_for: id(73) }),
    inv(5), inv(6, { status: 'credit_note', amount: '400', credit_for: id(75) }),
  ], today)
  assert.equal(list[0].state, 'settled'); assert.equal(list[0].refundDue, 300)
  assert.equal(list[2].refundDue, 250, 'credit on a paid invoice is owed back in full')
  assert.equal(list[4].refundDue, 0); assert.equal(list[4].outstanding, 600)
  const s = billing.invoiceSummary(list, today)
  assert.deepEqual(s.refundDue, { INR: 550 }); assert.equal(s.refundCount, 2)
})
check('a client who churned and came back still counts as a churn', () => {
  const ev = (n, status, on) => ({ id: id(80 + n), account_id: id(1), status, on_date: on, reason: null, note: null, by_name: null, created_at: `${on}T00:00:00Z` })
  const values = monthsFrom('2025-10-01', 15, i => (i >= 4 && i < 8 ? 0 : 10))
  const part = series(1, values)
  part.counts = part.counts.filter(c => c.start_count > 0)
  const [a] = buildCsmAccounts({ ...raw, accounts: [part.account], lines: [part.line], counts: part.counts, invoices: [], statusEvents: [ev(1, 'churned', '2026-02-05'), ev(2, 'active', '2026-06-01')] }, today)
  assert.equal(churnLib.churnedAt(a, '2026-03-01'), true); assert.equal(churnLib.churnedAt(a, '2026-07-01'), false)
  assert.deepEqual(churnLib.churnEpisodes(a), ['2026-02-01'])
  const counts = churnLib.churnCounts([a], '2026-12-01')
  assert.deepEqual(counts, { current: 0, cameBack: 1, last12: 1 })
  const rows = churnLib.movement([a], '2026-12-01', 'stores')
  assert.equal(rows.filter(r => r.churned).length, 1, 'the drop while churned is churn, not a stopped count')
})
check('one open save plan per account', () => {
  const plans = [{ id: id(91), account_id: id(1), outcome: 'open' }, { id: id(92), account_id: id(2), outcome: 'saved' }]
  assert.equal(csm.secondOpenPlan(plans, { id: null, account_id: id(1), outcome: 'open' }), true)
  assert.equal(csm.secondOpenPlan(plans, { id: id(91), account_id: id(1), outcome: 'open' }), false, 'editing the open plan is fine')
  assert.equal(csm.secondOpenPlan(plans, { id: null, account_id: id(2), outcome: 'open' }), false)
  assert.match(read('src/app/(app)/csm/actions.ts'), /if \(secondOpenPlan\(open\.data \?\? \[\], parsed\)\) return \{ error: SECOND_OPEN_PLAN \}/)
  assert.match(read('src/app/(app)/csm/actions.ts'), /parseCountInput\(input, istToday\(\)\)/)
})

check('a corrected churn date moves the churn instead of adding a second one', () => {
  const ev = { id: id(85), account_id: id(1), status: 'churned', on_date: '2026-02-05', reason: 'price', note: null, by_name: null, created_at: '2026-02-05T00:00:00Z' }
  const [a] = buildCsmAccounts({ ...raw, accounts: [account(1, { status: 'churned', churned_on: '2026-04-10', churn_reason: 'price' })], lines: [], counts: [], invoices: [], statusEvents: [ev] }, today)
  assert.deepEqual(churnLib.churnEpisodes(a), ['2026-04-01'])
  assert.equal(churnLib.churnedAt(a, '2026-03-01'), false); assert.equal(churnLib.churnedAt(a, '2026-04-01'), true)
  assert.equal(churnLib.churnCounts([a], '2026-12-01').last12, 1)
})
check('a churn from the sheet is logged before the account comes back', () => {
  const before = { status: 'churned', churned_on: null, billed_till: null, churn_reason: 'price', churn_note: null }
  assert.deepEqual(csm.unloggedChurn(before, { status: 'active' }, null, '2026-05-01'), { status: 'churned', on_date: '2026-06-01', reason: 'price', note: 'Logged when the account came back' })
  assert.equal(csm.unloggedChurn({ ...before, churned_on: '2026-03-20' }, { status: 'active' }, null, null).on_date, '2026-03-20')
  assert.equal(csm.unloggedChurn(before, { status: 'active' }, { status: 'churned' }, '2026-05-01'), null, 'already logged')
  assert.equal(csm.unloggedChurn(before, { status: 'churned' }, null, '2026-05-01'), null)
  assert.equal(csm.unloggedChurn({ ...before, status: 'active' }, { status: 'hold' }, null, '2026-05-01'), null)
  for (const f of actionFiles()) assert.match(read(f), /unloggedChurn\(/)
})
check('a client that comes back shows as came back, not new', () => {
  const ev = (n, status, on) => ({ id: id(80 + n), account_id: id(1), status, on_date: on, reason: null, note: null, by_name: null, created_at: `${on}T00:00:00Z` })
  const part = series(1, monthsFrom('2025-10-01', 15, i => (i >= 4 && i < 8 ? 0 : 10)))
  part.counts = part.counts.filter(c => c.start_count > 0)
  const fresh = series(2, monthsFrom('2026-08-01', 5, () => 5))
  const list = buildCsmAccounts({ ...raw, accounts: [part.account, fresh.account], lines: [part.line, fresh.line], counts: [...part.counts, ...fresh.counts], invoices: [], statusEvents: [ev(1, 'churned', '2026-02-05'), ev(2, 'active', '2026-06-01')] }, today)
  const rows = churnLib.movement(list, '2026-12-01', 'stores')
  assert.equal(rows.find(r => r.month === '2026-06-01').back, 10)
  assert.equal(rows.find(r => r.month === '2026-08-01').new, 5)
  for (const r of rows) assert.equal(r.end, r.start + r.back + r.new + r.growth - r.shrink - r.churned)
})
check('a credit note must settle an open or paid invoice of the same account', () => {
  const note = { account_id: id(1), credit_for: id(71), currency: 'INR' }
  assert.equal(billing.creditTargetError({ account_id: id(1), status: 'open', currency: 'INR' }, note), null)
  assert.equal(billing.creditTargetError({ account_id: id(1), status: 'paid', currency: 'INR' }, note), null)
  assert.equal(billing.creditTargetError({ account_id: id(2), status: 'open', currency: 'INR' }, note), 'A credit note must be for an invoice of the same account.')
  assert.equal(billing.creditTargetError({ account_id: id(1), status: 'void', currency: 'INR' }, note), 'A credit note can only be for an open or paid invoice.')
  assert.equal(billing.creditTargetError({ account_id: id(1), status: 'credit_note', currency: 'INR' }, note), 'A credit note can only be for an open or paid invoice.')
  assert.equal(billing.creditTargetError(null, note), 'Choose the invoice this credit note is for.')
  assert.equal(billing.creditTargetError({ account_id: id(1), status: 'open', currency: 'USD' }, note), 'A credit note must be in the same currency as its invoice.')
  for (const f of actionFiles()) assert.match(read(f), /creditTargetError\(/)
})
check('entered by mistake frees the tracker link and is refused on invoiced lines', () => {
  assert.equal(parseAccountInput({ name: 'A', status: 'active', clientId: id(31), archived: true }, today).client_id, null)
  assert.equal(parseAccountInput({ name: 'A', status: 'active', clientId: id(31) }, today).client_id, id(31))
  for (const f of actionFiles()) assert.match(read(f), /return \{ error: INVOICED_LINE \}/)
})
check('the Accounts Master fields are kept as entered, and a Poor rating by the CSM is flagged with their remark', () => {
  const form = { name: 'A', status: 'active', health: 'poor', csmName: ' Akshatha Poojary ', checklistCount: '12', auditCount: '', spocLevel1: 'Ravi', csmRemarks: 'Might churn', modules: { audits: 'yes', vm: 'no', ticket: '', bogus: 'yes' } }
  const ok = parseAccountInput(form, today)
  assert.deepEqual([ok.health, ok.csm_name, ok.checklist_count, ok.audit_count, ok.spoc_level1, ok.spoc_level2, ok.csm_remarks], ['poor', 'Akshatha Poojary', 12, null, 'Ravi', null, 'Might churn'])
  assert.deepEqual(ok.modules, { audits: true, vm: false }, 'a module left blank stays not entered; unknown keys are dropped')
  assert.equal(parseAccountInput({ ...form, health: 'great' }, today).error, 'Choose Good, Fair or Poor.')
  assert.equal(parseAccountInput({ ...form, checklistCount: '2.5' }, today).error, 'Checklist and audit counts must be whole numbers.')
  assert.equal(parseAccountInput({ name: 'A', status: 'active' }, today).health, null, 'no rating is assumed')
  const [poor, none, gone] = buildCsmAccounts({ ...raw, accounts: [account(1, { health: 'poor', csm_remarks: 'SPOC never responds' }), account(2), account(3, { health: 'poor', status: 'churned', churned_on: '2026-05-01', churn_reason: 'price' })], lines: [], counts: [] }, today)
    .sort((a, b) => a.name.localeCompare(b.name))
  assert.equal(poor.risks.find(r => r.key === 'health_poor').detail, 'SPOC never responds')
  assert.ok(!none.risks.some(r => r.key === 'health_poor')); assert.ok(!gone.risks.some(r => r.key === 'health_poor'), 'churned accounts carry no flags')
})
check('ICU steps need a step, take no future date, and list newest first', () => {
  const { parseIcuStepInput } = csm
  assert.deepEqual(parseIcuStepInput({ accountId: id(1), onDate: '2026-12-10', step: ' Called the ops head ' }, today), { account_id: id(1), on_date: '2026-12-10', step: 'Called the ops head' })
  assert.equal(parseIcuStepInput({ accountId: id(1), onDate: '', step: 'x' }, today).on_date, null)
  assert.equal(parseIcuStepInput({ accountId: id(1), onDate: '', step: ' ' }, today).error, 'Write the step taken.')
  assert.equal(parseIcuStepInput({ accountId: id(1), onDate: '2027-01-01', step: 'x' }, today).error, 'The date cannot be in the future.')
  assert.ok(parseIcuStepInput({ accountId: 'x', step: 'x' }, today).error)
  const steps = [{ id: id(61), account_id: id(1), on_date: '2026-05-19', step: 'first', by_name: 'Siddharth', created_at: '2026-05-19T00:00:00Z' },
    { id: id(62), account_id: id(1), on_date: '2026-06-02', step: 'second', by_name: 'Siddharth', created_at: '2026-06-02T00:00:00Z' }]
  const [a] = buildCsmAccounts({ ...raw, accounts: [account(1)], lines: [], counts: [], icuSteps: steps }, today)
  assert.deepEqual(a.icuSteps.map(s => s.step), ['second', 'first'])
  for (const f of actionFiles()) assert.doesNotMatch(read(f).slice(read(f).indexOf('IcuStep')), /csm_icu_steps'\)\.(update|delete)|icuSteps\.(splice|filter)/, 'steps are never edited or deleted')
})
check('the importer adds Accounts Master fields to existing accounts only, and lists what it could not match', () => {
  if (!present('../legacy-import/csm-sheet-import.py')) { skipped.push('../legacy-import/csm-sheet-import.py'); return }
  const py = read('../legacy-import/csm-sheet-import.py')
  assert.match(py, /It never creates an account/)
  assert.match(py, /am\['unmatched'\]\.append/); assert.match(py, /am\['same_account'\]\.append\(.*\); continue/)
  assert.doesNotMatch(py.slice(py.indexOf('def accounts_master'), py.indexOf('def main')), /account_for\(/, 'no account is created from the Accounts Master')
  const team = py.match(/^CURRENT_CSMS = (\[.*\])$/m)[1].replace(/'/g, '"')
  assert.deepEqual(JSON.parse(team), csm.CURRENT_CSMS, 'the importer and the workspace agree on who is in the CSM team')
  assert.match(py, /if acc\['csm_name'\] in CURRENT_CSMS and acc\['account_manager'\] not in CURRENT_CSMS:/, 'only an account manager who has left is replaced')
})
check('a login is matched to a CSM only when the name is exact or a unique first name', () => {
  assert.equal(csm.csmFor('Siddharth'), 'Siddharth')
  assert.equal(csm.csmFor('  akshatha   poojary '), 'Akshatha Poojary')
  assert.equal(csm.csmFor('Ajesh Kumar'), 'Ajesh Prashant', 'unique first name')
  assert.equal(csm.csmFor('Harshit Rajput'), null, 'not a CSM: the page asks instead of guessing')
  assert.equal(csm.csmFor('Yuyutsu Sharma'), null)
  assert.equal(csm.csmFor(''), null); assert.equal(csm.csmFor(null), null)
  assert.equal(csm.csmFor('Asha Rao', ['Asha K', 'Asha M']), null, 'two people with the same first name')
})
check('a bulk edit changes one thing, only on known accounts, and keeps the other modules', () => {
  const { parseBulkInput, withModule, BULK_LIMIT } = csm
  assert.deepEqual(parseBulkInput({ ids: [id(1), id(1), id(2)], field: 'health', value: 'poor' }), { ids: [id(1), id(2)], patch: { health: 'poor' } })
  assert.deepEqual(parseBulkInput({ ids: [id(1)], field: 'health', value: '' }).patch, { health: null }, 'Not entered clears it')
  assert.equal(parseBulkInput({ ids: [id(1)], field: 'health', value: 'great' }).error, 'Choose Good, Fair or Poor.')
  assert.deepEqual(parseBulkInput({ ids: [id(1)], field: 'accountManager', value: ' Ashish ' }).patch, { account_manager: 'Ashish' })
  assert.equal(parseBulkInput({ ids: [id(1)], field: 'accountManager', value: '' }).error, 'Choose the CSM to move them to.')
  assert.deepEqual(parseBulkInput({ ids: [id(1)], field: 'module', module: 'vm', value: 'no' }).patch, { module: 'vm', value: false })
  assert.equal(parseBulkInput({ ids: [id(1)], field: 'module', module: 'nope', value: 'yes' }).error, 'Choose a module.')
  assert.equal(parseBulkInput({ ids: [], field: 'health', value: 'good' }).error, 'Select at least one account.')
  assert.equal(parseBulkInput({ ids: ['x'], field: 'health', value: 'good' }).error, 'Unknown account.')
  assert.match(parseBulkInput({ ids: Array.from({ length: BULK_LIMIT + 1 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`), field: 'health', value: 'good' }).error, /at most/)
  assert.equal(parseBulkInput({ ids: [id(1)], field: 'status', value: 'churned' }).error, 'Choose what to change.', 'status and churn are never bulk-edited')
  assert.deepEqual(withModule({ checklist: true, vm: true }, 'vm', null), { checklist: true })
  assert.deepEqual(withModule(null, 'ticket', true), { ticket: true })
  const actions = read('src/app/(app)/csm/actions.ts')
  assert.match(actions, /if \(\(owned\.data\?\.length \?\? 0\) !== parsed\.ids\.length\) return \{ error: 'Unknown account\.' \}/, 'every id must be one of your accounts')
  // A count typed in the list is saved unverified: a changed count needs verifying again.
  assert.match(read('src/app/(app)/csm/MyAccounts.tsx'), /verified: false, invoiced: !!e\?\.invoiced/)
})
const platform = loadTs('src/lib/csm-platform.ts')
check('the store status file is read by day in date order; blanks are stores not there that day; no names are kept', () => {
  // Columns out of order, as the portal sometimes sends them; a store added on the 3rd, one removed on the 3rd.
  const csv = '\uFEFF"Store Name","2026-12-03","2026-12-01","2026-12-02"\r\n"A","Functional","Functional","Functional"\r\n"B","","Non-Functional","Functional"\r\n"C, Mall","Functional","",""\r\n'
  const p = platform.readStoreStatusCsv(csv, 'barns_login_users.csv')
  assert.equal(p.tenant, 'barns'); assert.equal(p.stores, 3); assert.equal(p.from, '2026-12-01'); assert.equal(p.to, '2026-12-03')
  assert.deepEqual(p.days, [
    { day: '2026-12-01', functional: 1, non_functional: 1, added: 0, removed: 0 },
    { day: '2026-12-02', functional: 2, non_functional: 0, added: 0, removed: 0 },
    { day: '2026-12-03', functional: 2, non_functional: 0, added: 1, removed: 1 },
  ])
  assert.ok(!JSON.stringify(p).includes('Mall'), 'store names are not kept')
  assert.match(platform.readStoreStatusCsv('"Store Name","2026-12-01"\n"A","Open"').error, /Unexpected value "Open"/)
  assert.match(platform.readStoreStatusCsv('"Name","x"\n').error, /not a store status download/)
  assert.equal(platform.tenantOfUrl('https://barns.taqtics.co/dashboard'), 'barns')
  const ok = platform.parsePlatformUpload({ accountId: id(1), fileName: 'barns_login_users.csv', days: p.days }, today)
  assert.equal(ok.days.length, 3)
  assert.match(platform.parsePlatformUpload({ accountId: id(1), fileName: '', days: [{ day: '2027-01-01', functional: 1, non_functional: 0, added: 0, removed: 0 }] }, today).error, /future/)
  assert.match(platform.parsePlatformUpload({ accountId: id(1), fileName: '', days: [{ day: '2026-12-01', functional: -1, non_functional: 0, added: 0, removed: 0 }] }, today).error, /whole numbers/)
  assert.match(read('src/app/(app)/csm/actions.ts'), /\.from\('csm_platform_days'\)\.upsert\([^\n]*\{ onConflict: 'account_id,day' \}\)/)
})
check('a rate needs its currency; a cross-sale is its own kind of adjustment', () => {
  const lineForm = { accountId: id(1), label: '', billingEntity: '', billingType: 'store', billingCycle: '', status: 'active', serviceStart: '' }
  assert.equal(billing.parseLineInput({ ...lineForm, rate: '100', currency: '' }).error, 'Choose the currency of the rate.')
  assert.equal(billing.parseLineInput({ ...lineForm, rate: '100', currency: 'INR' }).currency, 'INR')
  assert.equal(billing.parseLineInput({ ...lineForm, rate: '', currency: 'USD' }).currency, null, 'no rate, no currency kept')
  assert.equal(billing.parseLineInput({ ...lineForm, rate: '1', currency: 'EUR' }).error, 'Choose INR, USD or AED.')
  assert.ok(billing.ADJUSTMENT_KINDS.some(k => k.value === 'cross_sell'))
  assert.match(read('supabase/migrations/20261218120000_csm_workspace.sql'), /'billing_start', 'cross_sell', 'other'/)
})
check('the quarter report compares the month before the quarter with its last month, from entered counts only', () => {
  const quarter = loadTs('src/lib/csm-quarter.ts')
  const adj = (n, accountN, on, extra = {}) => ({ id: id(80 + n), account_id: id(accountN), on_date: on, kind: 'cross_sell', stores: null, currency: 'USD', amount: 150, remarks: 'Custom report', confirmed_over: null, confirmed_by: null, approval_ref: null, collection_delay: null, source: 'manual', ...extra })
  const list = buildCsmAccounts({ ...raw,
    accounts: [account(10), account(11), account(12, { status: 'churned', churned_on: '2026-11-10', churn_reason: 'price' }), account(13), account(14)],
    lines: [line(10, 10, { rate: 100, currency: 'INR' }), line(11, 11), line(12, 12), line(13, 13, { rate: '2', currency: 'USD' }), line(14, 14)],
    counts: [count(10, '2026-09-01', 10), count(10, '2026-12-01', 12), count(11, '2026-11-01', 3), count(11, '2026-12-01', 4), count(12, '2026-09-01', 5), count(13, '2026-09-01', 20), count(13, '2026-12-01', 15), count(14, '2026-09-01', 8)],
    adjustments: [adj(1, 10, '2026-11-05'), adj(2, 10, '2026-09-30'), adj(3, 13, '2026-11-05', { kind: 'other' })],
    platformDays: [
      { account_id: id(10), day: '2026-09-30', functional: 10, non_functional: 0, added: 0, removed: 0, file_name: 'x' },
      { account_id: id(10), day: '2026-10-01', functional: 12, non_functional: 0, added: 2, removed: 0, file_name: 'x' },
      { account_id: id(10), day: '2026-12-31', functional: 11, non_functional: 0, added: 0, removed: 1, file_name: 'x' },
    ],
  }, today)
  assert.equal(quarter.quarterStart('2026-12-01'), '2026-10-01'); assert.equal(quarter.quarterName('2026-10-01'), 'Q4 2026')
  const q = quarter.quarterReport(list, '2026-10-01')
  assert.equal(q.before, '2026-09-01'); assert.equal(q.last, '2026-12-01')
  const kind = Object.fromEntries(q.rows.map(r => [r.account.name, r.kind]))
  assert.deepEqual(kind, { 'Account 10': 'up', 'Account 11': 'new', 'Account 12': 'closed', 'Account 13': 'down', 'Account 14': 'not_counted' })
  assert.equal(q.totals.storesStart, 10 + 0 + 5 + 20, 'not counted is left out, not half-counted'); assert.equal(q.totals.storesEnd, 12 + 4 + 0 + 15)
  assert.equal(q.totals.accountsStart, 3); assert.equal(q.totals.accountsEnd, 3)
  assert.deepEqual(q.totals.billingChange, { INR: 200, USD: -10 }, 'each currency on its own, never converted')
  assert.equal(q.totals.billingCounted, 2); assert.equal(q.totals.billingMissing, 2)
  const a10 = q.rows.find(r => r.account.name === 'Account 10')
  assert.deepEqual(a10.platform, { added: 2, removed: 1, from: '2026-10-01', to: '2026-12-31', covers: true })
  assert.equal(q.rows.find(r => r.account.name === 'Account 11').billingEnd, null, 'a counted line without a rate is not guessed')
  assert.deepEqual(q.crossSells.map(j => j.on_date), ['2026-11-05'], 'only cross-sales dated in the quarter')
  assert.doesNotMatch(read('src/lib/csm-quarter.ts'), /INR_PER|toInr|\* ?9[0-9]/, 'no exchange rate')
})
check('the store-count email: tick accounts, remove churned ones, rename, send only to Taqtics addresses', () => {
  const sc = loadTs('src/lib/csm-counts.ts')
  const counts = [
    { cluster: 'operation2', tenant: 'barns', snapshot_date: '2026-12-01', functional: 730, non_functional: 70, total: 800 },
    { cluster: 'operation2', tenant: 'barns', snapshot_date: '2026-12-15', functional: 741, non_functional: 75, total: 816 },
    { cluster: 'operation1', tenant: 'oldclient', snapshot_date: '2026-12-15', functional: 0, non_functional: 12, total: 12 },
    { cluster: 'operation5', tenant: 'samsonite', snapshot_date: '2026-12-15', functional: 3, non_functional: 0, total: 3 },
    { cluster: 'operation2', tenant: 'samsonite', snapshot_date: '2026-12-15', functional: 3, non_functional: 0, total: 3 },
  ]
  const tenants = [
    { cluster: 'operation2', tenant: 'barns', name: 'BARNS Alamjaad', removed: false, changed_by_name: null, changed_at: '' },
    { cluster: 'operation1', tenant: 'oldclient', name: null, removed: true, changed_by_name: 'Nikhil', changed_at: '' },
  ]
  assert.deepEqual(sc.snapshotDays(counts), ['2026-12-15', '2026-12-01'])
  const rows = sc.countRows(counts, tenants, '2026-12-15')
  assert.equal(rows.length, 4, 'the same tenant name on two clusters stays two accounts')
  const barns = rows.find(r => r.tenant === 'barns')
  assert.equal(barns.name, 'BARNS Alamjaad'); assert.equal(barns.previous, 730, 'last time is the snapshot before, as recorded')
  assert.equal(rows.find(r => r.tenant === 'oldclient').removed, true)
  const lines = sc.emailLines(rows, ['operation5/samsonite'])
  assert.deepEqual(lines.map(l => `${l.cluster}/${l.tenant}`), ['operation2/barns', 'operation2/samsonite'], 'removed and unticked accounts are left out')
  const body = sc.emailBody('Hi <team>,\n\nCounts below.', lines)
  assert.match(body.text, /BARNS Alamjaad \(barns\) \| 741 \| 75 \| 816/); assert.match(body.text, /Total functional stores: 744 across 2 accounts/)
  assert.match(body.html, /Hi &lt;team&gt;,/, 'the edited message is escaped'); assert.doesNotMatch(body.html, /<team>/)
  assert.match(sc.defaultEmail('2026-12-15').subject, /15 Dec 2026/)
  // Recipients: Taqtics only.
  assert.deepEqual(sc.parseRecipients('Finance@taqtics.co, nikhil.v@taqtics.co'), ['finance@taqtics.co', 'nikhil.v@taqtics.co'])
  assert.match(sc.parseRecipients('finance@taqtics.co, someone@gmail.com').error, /not a @taqtics\.co address/)
  assert.match(sc.parseRecipients('a@taqtics.co.evil.com').error, /not a @taqtics\.co/)
  const ok = sc.parseCountEmail({ day: '2026-12-15', to: 'finance@taqtics.co', subject: ' Counts ', intro: 'Hi', leftOut: ['operation5/samsonite'] })
  assert.equal(ok.subject, 'Counts'); assert.deepEqual(ok.left_out, ['operation5/samsonite'])
  assert.equal(sc.parseCountEmail({ day: '2026-12-15', to: 'finance@taqtics.co', subject: 'x', intro: '', leftOut: ['evil/../x'] }).error, 'Unknown account.')
  assert.deepEqual(sc.parseTenantForm({ keys: ['operation1/oldclient', 'operation1/oldclient'], removed: true }), { keys: [{ cluster: 'operation1', tenant: 'oldclient' }], patch: { removed: true } })
  assert.equal(sc.parseTenantForm({ keys: ['operation2/barns', 'operation1/oldclient'], name: 'X' }).error, 'Rename one account at a time.')
  assert.deepEqual(sc.parseTenantForm({ keys: ['operation2/barns'], name: '  ' }).patch, { name: null }, 'a blank name goes back to the portal name')
  const ui = read('src/app/(app)/csm/StoreCountEmail.tsx')
  assert.match(ui, /Remove the \{plural\(unticked\.length, 'unticked account'\)\} from the list/)
  assert.match(ui, /You can put them back under Removed/)
  const sql = read('supabase/migrations/20261218120000_csm_workspace.sql')
  assert.match(sql, /CHECK \(\(sent_at IS NULL\) = \(sent_lines IS NULL\)\)/, 'a sent email keeps exactly what was sent')
})
check('store changes: each store added, deleted or switched, by name and day, in the email, the account page and for the client', () => {
  const sc = loadTs('src/lib/csm-counts.ts')
  assert.equal(sc.periodStart('2027-01-01'), '2026-12-15'); assert.equal(sc.periodStart('2026-12-15'), '2026-12-01')
  assert.equal(sc.periodStart('2026-12-23'), '2026-12-15'); assert.equal(sc.periodStart('2026-12-16'), '2026-12-15'); assert.equal(sc.periodStart('2026-03-01'), '2026-02-15')
  const ch = (tenant, change_date, store_name, change, stores = 1) => ({ cluster: 'operation2', tenant, change_date, store_name, change, stores })
  const changes = [
    ch('barns', '2026-12-01', 'Old Mall', 'removed'),            // belongs to the 1 Dec count, not 15 Dec
    ch('barns', '2026-12-03', 'Riyadh Park', 'added_functional'),
    ch('barns', '2026-12-09', 'Jeddah Corniche', 'removed'),
    ch('barns', '2026-12-15', 'Twin', 'added_non_functional', 2),
    ch('barns', '2026-12-16', 'Late', 'added_functional'),       // after the count
    ch('samsonite', '2026-12-10', 'Airport', 'to_non_functional'),
  ]
  const counts = [{ cluster: 'operation2', tenant: 'barns', snapshot_date: '2026-12-15', functional: 741, non_functional: 75, total: 816 }, { cluster: 'operation2', tenant: 'samsonite', snapshot_date: '2026-12-15', functional: 3, non_functional: 0, total: 3 }]
  const rows = sc.countRows(counts, [], '2026-12-15', [], changes)
  const barns = rows.find(r => r.tenant === 'barns')
  assert.deepEqual(barns.changes.map(c => c.store_name), ['Riyadh Park', 'Jeddah Corniche', 'Twin'], 'after the 1st up to and including the 15th, oldest first')
  assert.equal(sc.summaryWords(sc.changeSummary(barns.changes)), '3 added, 1 deleted')
  assert.equal(sc.summaryWords(sc.changeSummary([])), 'No changes')
  const lines = sc.emailLines(rows, [])
  assert.deepEqual(lines[0].changes[0], { date: '2026-12-03', name: 'Riyadh Park', change: 'added_functional', stores: 1 }, 'what was sent keeps the changes')
  const body = sc.emailBody('Hi', lines, '2026-12-15')
  assert.match(body.text, /Stores added or deleted from 2 Dec 2026 to 15 Dec 2026/)
  assert.match(body.text, /barns \| 741 \| 75 \| 816 \| 3 added, 1 deleted/)
  assert.match(body.text, /3 Dec 2026: Added \(functional\): Riyadh Park/); assert.match(body.text, /9 Dec 2026: Deleted: Jeddah Corniche/)
  assert.match(body.text, /15 Dec 2026: Added \(non-functional\): Twin \(2 stores\)/); assert.match(body.text, /10 Dec 2026: Made non-functional: Airport/)
  assert.match(body.html, /<td[^>]*>Riyadh Park<\/td>/)
  assert.doesNotMatch(sc.emailBody('Hi', lines).text, /Store changes/, 'without a day the email is as before')
  const none = sc.emailBody('Hi', sc.emailLines(sc.countRows(counts, [], '2026-12-15', [], []), []), '2026-12-15')
  assert.match(none.text, /No store was added, deleted or switched in any account above\./)
  // For the client: grouped, dated, by name; the range is inclusive of both days shown.
  const list = sc.changesFor(changes, ['operation2/barns'], '2026-11-30', '2026-12-31')
  assert.equal(list.length, 5)
  const text = sc.clientText('BARNS Alamjaad', list, '2026-11-30', '2026-12-31')
  assert.match(text, /^Store changes for BARNS Alamjaad, 1 Dec 2026 to 31 Dec 2026, from the Taqtics platform:/)
  assert.match(text, /Added \(4\):\n3 Dec 2026  Riyadh Park\n15 Dec 2026  Twin \(2 stores\) \(non-functional\)\n16 Dec 2026  Late/)
  assert.match(text, /Deleted \(2\):\n1 Dec 2026  Old Mall\n9 Dec 2026  Jeddah Corniche/)
  assert.match(sc.clientText('X', [], '2026-11-30', '2026-12-31'), /No stores were added, deleted or switched/)
  assert.deepEqual(sc.parseStoreListForm({ cluster: 'operation2', tenant: 'barns', day: '2026-12-15' }), { cluster: 'operation2', tenant: 'barns', day: '2026-12-15' })
  assert.equal(sc.parseStoreListForm({ cluster: 'evil.com', tenant: 'barns', day: '2026-12-15' }).error, 'Unknown portal URL.')
  const sql = read('supabase/migrations/20261223130000_csm_store_changes.sql')
  assert.match(sql, /GRANT SELECT ON public\.ops_store_changes TO authenticated;/)
  assert.match(sql, /CREATE POLICY team_read ON public\.ops_store_changes FOR SELECT TO authenticated USING \(\(SELECT private\.can_see_csm\(\)\)\)/)
  assert.doesNotMatch(sql, /GRANT (INSERT|UPDATE|DELETE)/, 'only the job writes store changes')
  assert.match(read('.gitignore'), /^ops-store-details-\*\.local\.json$/m, 'store names saved by a local preview are never committed')
  const page = read('src/app/(app)/csm/page.tsx')
  assert.match(page, /allRows\(\(from, to\) => supabase\.from\('ops_store_changes'\)[^\n]*\.range\(from, to\)\)/, 'changes are read in pages')
  assert.doesNotMatch(page, /from\('ops_tenant_counts'\)\.select\('[^']*stores/, 'the store lists are not loaded with the page; one is read when asked for')
})
check('portal URLs: an account with one store line fills from its URL(s); shared URLs and several lines are shown, not split', () => {
  const sc = loadTs('src/lib/csm-counts.ts')
  const pc = (cluster, tenant, snapshot_date, functional) => ({ cluster, tenant, snapshot_date, functional })
  const r = {
    ...raw,
    accounts: [account(1), account(2), account(6, { name: 'Barns COCO' }), account(7, { name: 'Barns FOFO' }), account(8, { name: 'Two lines' })],
    lines: [line(1, 1), line(2, 2), line(3, 2, { billing_type: 'user' }), line(7, 6), line(8, 7), line(9, 8), line(10, 8)],
    counts: [count(1, '2027-01-01', 140, { start_source: 'portal' })], clients: [], storeCounts: [],
    portalLinks: [
      { account_id: id(1), cluster: 'operation2', tenant: 'gmg' }, { account_id: id(1), cluster: 'operation2', tenant: 'healthcare' },
      { account_id: id(2), cluster: 'operation1', tenant: 'herfy' },
      { account_id: id(6), cluster: 'operation2', tenant: 'barns' }, { account_id: id(7), cluster: 'operation2', tenant: 'barns' },
      { account_id: id(8), cluster: 'operation1', tenant: 'maiz' },
    ],
    portalCounts: [pc('operation2', 'gmg', '2027-01-01', 40), pc('operation2', 'healthcare', '2027-01-01', 100), pc('operation2', 'gmg', '2027-01-15', 41),
      pc('operation1', 'herfy', '2027-01-03', 60), pc('operation1', 'herfy', '2027-01-22', 61), pc('operation1', 'herfy', '2027-01-25', 99),
      pc('operation2', 'barns', '2027-01-01', 741), pc('operation1', 'maiz', '2027-01-01', 30)],
  }
  const accts = buildCsmAccounts(r, '2027-01-26')
  const by = n => accts.find(a => a.id === id(n))
  assert.deepEqual(by(6).portals[0].sharedWith, ['Barns FOFO'])
  assert.equal(billing.portalCount(by(1).portals, '2027-01-01', 'start'), 140, 'two URLs are added up')
  assert.equal(billing.portalCount(by(1).portals, '2027-01-01', 'mid'), null, 'the 15th stays empty while one URL has no count')
  assert.equal(billing.portalCount(by(2).portals, '2027-01-01', 'start'), 60, 'the first count from the 1st to the 14th')
  assert.equal(billing.portalCount(by(2).portals, '2027-01-01', 'mid'), 61, 'the first count from the 15th, not a later one')
  assert.equal(billing.portalLineOf(by(1)), id(51)); assert.equal(billing.portalLineOf(by(2)), id(52), 'a user line beside one store line still fills the store line')
  assert.equal(billing.portalLineOf(by(6)), null, 'a shared URL never fills'); assert.equal(billing.portalLineOf(by(8)), null, 'several store lines never fill')
  assert.equal(billing.portalLineOf({ ...by(1), status: 'hold' }), null)
  assert.equal(billing.portalLineOf({ ...by(1), lines: [...by(1).lines, { ...by(1).lines[0], id: id(99), billing_type: null }] }), null, 'a line with no billing type may be a store line, so nothing is filled')
  const rows = billing.gridRows(accts, '2027-01-01'), row = n => rows.find(x => x.line.id === id(50 + n))
  assert.equal(row(1).portal.scope, 'line'); assert.equal(row(1).entry.startSource, 'portal')
  assert.equal(row(3).portal, null, 'per-user lines get no portal number')
  assert.equal(row(7).portal.scope, 'shared'); assert.equal(row(7).portal.start, 741)
  assert.equal(row(9).portal.scope, 'account'); assert.equal(row(10).portal.start, 30)
  // The finance email uses the book's name when exactly one account is linked.
  const t = [{ cluster: 'operation1', tenant: 'herfy', name: null, removed: false }, { cluster: 'operation2', tenant: 'barns', name: null, removed: false }, { cluster: 'operation1', tenant: 'zz', name: 'Given', removed: false }]
  const oc = [{ cluster: 'operation1', tenant: 'herfy', snapshot_date: '2027-01-15', functional: 1, non_functional: 0, total: 1 }, { cluster: 'operation2', tenant: 'barns', snapshot_date: '2027-01-15', functional: 1, non_functional: 0, total: 1 }, { cluster: 'operation1', tenant: 'zz', snapshot_date: '2027-01-15', functional: 1, non_functional: 0, total: 1 }]
  const er = sc.countRows(oc, t, '2027-01-15', [{ cluster: 'operation1', tenant: 'herfy', name: 'Herfy', status: 'active' }, { cluster: 'operation2', tenant: 'barns', name: 'A', status: 'active' }, { cluster: 'operation2', tenant: 'barns', name: 'B', status: 'churned' }, { cluster: 'operation1', tenant: 'zz', name: 'Book name', status: 'active' }])
  assert.equal(er.find(x => x.tenant === 'herfy').name, 'Herfy'); assert.equal(er.find(x => x.tenant === 'barns').name, 'barns', 'two accounts: the URL name')
  assert.equal(er.find(x => x.tenant === 'zz').name, 'Given', 'a name typed for finance wins')
  assert.deepEqual(sc.parsePortalLinks({ accountId: id(1), keys: ['operation2/gmg', 'operation2/gmg'] }).keys, [{ cluster: 'operation2', tenant: 'gmg' }])
  assert.equal(sc.parsePortalLinks({ accountId: id(1), keys: ['operation9/x'] }).error, 'Unknown portal URL.')
  assert.equal(sc.parsePortalLinks({ accountId: 'x', keys: [] }).error, 'Unknown account.')
  // A typed number is the CSM's own: the portal never changes it again.
  const act = read('src/app/(app)/csm/actions.ts')
  assert.match(act, /before\?\.start_source === 'portal' && before\.start_count === parsed\.start_count \? 'portal' : null/)
  assert.match(act, /rpc\('csm_fill_counts_from_portal'/)
  const sql = read('supabase/migrations/20261223120000_csm_portal_links.sql')
  assert.match(sql, /SECURITY DEFINER/); assert.match(sql, /verified_by_name IS NULL/); assert.match(sql, /NOT c\.invoiced|c\.invoiced = false|NOT invoiced/)
  assert.doesNotMatch(read('src/lib/store-count-run.ts'), /OPS_PORTAL_PASSWORD|DB_URL/, 'the app never holds the portal sign-in')
})
check('the person picker shows only where it changes the page, and keeps you on that page', () => {
  const ws = read('src/app/(app)/csm/CsmWorkspace.tsx')
  assert.match(ws, /const pickPerson = !account && !openId && view !== 'team' && view !== 'storecounts'/)
  assert.match(ws, /onChange=\{e => show\(e\.target\.value, true\)\}/)
  assert.match(ws, /Show the whole team/)
})
console.log(`${checks} CSM workspace checks passed`)
if (skipped.length) console.log(`Not on this computer, so their checks were skipped: ${[...new Set(skipped)].join(', ')}`)
