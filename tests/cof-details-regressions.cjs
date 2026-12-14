// Prefilling "Add an implementation" (and Signed documents) from a COF or invoice: account details read from the current and the older COF,
// with no scope sheet needed, and the form saving the file under Signed documents.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')
const { cofDetails, isoDate, accountNameFor } = loadTs('src/lib/cof-details.ts')
const { invoiceDetails } = loadTs('src/lib/invoice-details.ts')

// Invoices as the PDF reader lays them out (bank details left out).
const fzeInvoice = [
  'Peachy Technologies FZE', 'TAX INVOICE', 'Invoice# \t: PTF/2026/141', 'Invoice Date \t: 02 Dec 2026', 'Terms \t: Due on Receipt', 'Due Date \t: 02 Dec 2026',
  'Bill To', 'AHG Flavours (pvt) Limited', '181 Abubakar Block New Garden Town Lahore', 'Pakistan',
  '# \tItem & Description \tQty \tRate \tTax % \tTax \tAmount',
  '1 \tOnboarding Fee \t1.00 \t150.00 \t0.00 \t0.00 \t150.00',
  '2 \tMulti Product License Fees \t30.00 \t13.30 \t0.00 \t0.00 \t399.00', 'Task & Checklist, Audit & Reports, Noticeboard \tStores', 'Month 1 (Effective License Commencement Date)',
  '3 \tMulti Product License Fees \t30.00 \t13.30 \t0.00 \t0.00 \t399.00', 'Task & Checklist, Audit & Reports, Noticeboard \tStores', 'Month 2 (Effective License Commencement Date)',
  '4 \tMulti Product License Fees \t30.00 \t13.30 \t0.00 \t0.00 \t399.00', 'Task & Checklist, Audit & Reports, Noticeboard \tStores', 'Month 3 (Effective License Commencement Date)',
  'Sub Total \t1,347.00', 'Account Name : Peachy Technologies FZE \tTotal \t1,347.00$', 'Payment Made \t(-) 1,347.00', 'BIC Code : X \tBalance Due \t0.00$',
]
const indiaInvoice = [
  'Peachy Technologies Private', 'Limited', 'TAX INVOICE', 'Invoice Number \t: PTPL/26-27/0416 \tPlace Of Supply \t: Rajasthan (08)', 'Invoice Date \t: 05/11/2026', 'Terms \t: Due on Receipt',
  'Bill To', 'SHHA RESTAURANTS PRIVATE LIMITED', 'Plot No.27 Hari Niwas', 'JAIPUR', '302006 Rajasthan', 'India', 'GSTIN 08AAWCS7850H1ZK', 'IGST',
  '# \tItem & Description \tHSN/SAC \tQty \tRate \t% \tAmt \tAmount',
  '1 \tOne-time Onboarding Fees \t998319 \t1.00 \t15,000.00 \t18% \t2,700.00 \t15,000.00',
  '2 \tMulti Product License Fees \t998319 \t2.00 \t1,060.00 \t18% \t381.60 \t2,120.00', 'Task & Checklist \tstores', 'Month 1 (Effective License', 'Commencement Date)',
  '3 \tMulti Product License Fees \t998319 \t2.00 \t1,060.00 \t18% \t381.60 \t2,120.00', 'Task & Checklist \tstores', 'Month 2 (Effective License', 'Commencement Date)',
  'Sub Total \t27,720.00', 'Indian Rupee Thirty-Two Thousand Seven Hundred Ten Only', 'Notes \tTotal \t\u20b932,710.00', 'Payment Made \t(-) 30,208.00', 'Credits Applied \t(-) 2,502.00', 'Account Number - X \tBalance Due \t\u20b90.00',
]
const unpaidInvoice = [
  'INVOICE', '# PTS/2026/003', 'Peachy Technologies Subsidiary FZE LLC', 'Balance Due', 'Business Centre \t$972.00', 'Sharjah', 'U.A.E',
  'Bill To', 'Hundred Coffee', 'Invoice Date : \t18 Nov 2026', 'Room 4603, Floor 46, Palm Tower B', 'West Bay \tTerms : \tDue on Receipt', 'Box 38221 Doha', 'Due Date : \t18 Nov 2026', 'Qatar',
  '# \tItem & Description \tQty \tRate \tAmount',
  '1 \tOne-time Onboarding Fees \t1.00 \t300.00 \t300.00',
  '2 \tMulti Product License fee \t8.00 \t14.00 \t112.00', 'Task & Checklists', 'Month 1 (Effective License Commencement Date)',
  'Sub Total \t972.00', 'Total \t$972.00', 'Balance Due \t$972.00',
]

// The current COF as the PDF reader lays it out: label and value split by a tab.
const current = [
  'Peachy Technologies Subsidiary FZE LLC', 'CUSTOMER ORDER FORM',
  'Part A – Client Details', 'Particulars\tDetails',
  'Registered Company Name\tAHG Flavours (pvt) Limited',
  'Registered Address\t181 Abubakar Block New Garden Town Lahore',
  'Authorised Point of Contact\tShehzad Khan', 'Contact Number\t+92 323 141 0788', 'Email\tshehzad.shahid@ahgflavours.com.pk',
  'Part B – Taqtics Contracting Party', 'Registered Company Name\tPeachy Technologies Subsidiary FZE LLC',
  'Registered Address\tBusiness Centre, Sharjah Publishing City Free Zone, Sharjah, United Arab Emirates',
  'Authorised Point of Contact\tTaqtics', 'Sales Executive\tShivangee Dey', 'Contact Number\t(+971) 50165 1670', 'Email\tinfo@taqtics.co',
  'Part C – COF Details', 'COF Issue Date\t30 November 2026',
  'Part D – Subscription & License Details', 'Subscription Plan\tP2 [11-50]', 'Onboarding Period\t15 calendar days',
  'Subscribed Location Licenses (SLL)\t30 Locations', 'Customer Platform URL\tahg-flavors.taqtics.co', 'Billing Cycle\tQuarterly – Upfront',
  'COMMERCIAL SUMMARY', 'Monthly Subscription\tPer month\tUSD 499.50\tUSD 399.00',
  'ANNEXURE II', '1. Client & Contacts', 'COF Reference\tTQ-COF-AHG-FLAVOURS-PVT-LIMITED-2026-001',
  'Client SPOC\tShehzad Khan, Operation Manager', 'shehzad.shahid@ahgflavours.com.pk',
  'Taqtics Project Manager\tHarshit Rajput', 'harshit.rajput@taqtics.co',
  'Modules', '5\tChecklists & Forms\tYes\tUp to 10', '6\tOperational Audit\tYes\tUp to 10', '7\tNoticeboard\tYes\t—', 'Product add-ons',
  'Completed: 2026-12-01 05:48:53 UTC',
]

// The older COF (October 2026), read from its text: "Details of Customer", "Customer URL Name" left blank,
// the email on the line under the contact's name and the MRR on "Monthly Subscription Fee (After Discount)".
const older = [
  'CUSTOMER ORDER FORM', 'Part A – Details of Customer',
  'Registered Company Name\tFamily Food Centre WLL', 'Registered Address\tPO Box No. 5483', 'Doha, Qatar',
  'Authorised Point of Contacts\tFaisal Habeebulla', 'faisalh@family.qa',
  'Part B – Customer Order Form (“COF”) Details', 'COF Issue Date\t14 October 2026',
  'Part C – License', 'Subscription Plan\tP3 [ 1-10 ]', 'Subscribed Location Licenses (SLL)\t6 Locations', 'Customer URL Name\t____________.taqtics.co',
  'Part D – Commercial Terms Summary', 'Monthly Subscription Fee\tUSD 237.30\tper Month', '(After Discount)',
  'Standard Billing Cycle\tQuarterly Upfront',
]

const tests = [
  ['the current COF fills the account, contact, subdomain, stores, discounted MRR and signed date', () => {
    const d = cofDetails(current)
    assert.equal(d.businessName, 'AHG Flavours (pvt) Limited')
    assert.equal(d.subdomain, 'ahg-flavors')
    assert.equal(d.country, 'Pakistan', 'the address names no country, so the +92 phone decides it')
    assert.equal(d.salesExecutive, 'Shivangee Dey', 'Part B, not the Taqtics contact')
    assert.deepEqual(d.projectManager, { name: 'Harshit Rajput', email: 'harshit.rajput@taqtics.co' }, 'the scope sheet PM is the Implementation SPOC')
    assert.deepEqual(d.contact, { name: 'Shehzad Khan', role: 'Operation Manager', email: 'shehzad.shahid@ahgflavours.com.pk', phone: '+92 323 141 0788' })
    assert.equal(d.stores, 30)
    assert.equal(d.mrrUsd, 399, 'the discounted price, not the list price')
    assert.equal(d.onboardingDays, 15)
    assert.equal(d.cofNumber, 'TQ-COF-AHG-FLAVOURS-PVT-LIMITED-2026-001')
    assert.equal(d.issueDate, '2026-11-30')
    assert.equal(d.signedOn, '2026-12-01', 'the e-signature completion date wins over the issue date')
    assert.deepEqual(d.modules, ['Checklists & Forms', 'Operational Audit', 'Noticeboard'])
    assert.deepEqual(d.missing, [])
  }],
  ['the older COF still fills what it has and lists the rest', () => {
    const d = cofDetails(older)
    assert.equal(d.businessName, 'Family Food Centre WLL')
    assert.equal(d.country, 'Qatar')
    assert.deepEqual(d.contact, { name: 'Faisal Habeebulla', role: '', email: 'faisalh@family.qa', phone: '' })
    assert.equal(d.stores, 6)
    assert.equal(d.mrrUsd, 237.3)
    assert.equal(d.subdomain, '', 'a blank URL line is not a subdomain')
    assert.equal(d.projectManager, null)
    assert.equal(d.signedOn, '2026-10-14')
    assert.equal(d.billingCycle, 'Quarterly Upfront')
    assert.ok(d.missing.includes('platform URL') && d.missing.includes('sales executive') && d.missing.includes('onboarding period'))
  }],
  ['a COF priced in rupees leaves the USD MRR blank and says what it shows', () => {
    const d = cofDetails([...current.filter(l => !l.startsWith('Monthly Subscription')), 'Monthly Subscription Fee\tPer month\tINR 2,120.00'])
    assert.equal(d.mrrUsd, null)
    assert.equal(d.mrrOtherCurrency, 'INR 2,120.00')
    assert.ok(d.missing.some(m => /INR 2,120\.00/.test(m)))
  }],
  ['the account name comes from the subdomain, else the registered name without its company suffix', () => {
    assert.equal(accountNameFor({ subdomain: 'hundred-coffee', businessName: 'Hundred Coffee' }), 'Hundred Coffee')
    assert.equal(accountNameFor({ subdomain: 'ahg-flavors', businessName: 'AHG Flavours (pvt) Limited' }), 'Ahg Flavors')
    assert.equal(accountNameFor({ subdomain: '', businessName: 'SHHA Restaurants Pvt. Ltd' }), 'SHHA Restaurants')
    assert.equal(accountNameFor({ subdomain: '', businessName: 'Family Food Centre WLL' }), 'Family Food Centre')
    assert.equal(accountNameFor({ subdomain: '', businessName: 'AHG Flavours (pvt) Limited' }), 'AHG Flavours')
  }],
  ['an existing account: the COF fills empty fields, lists different ones unticked, and skips matching ones', () => {
    const { cofAccountChanges } = loadTs('src/lib/cof-fill.ts')
    const d = cofDetails(current)
    const members = [{ id: 'lak', email: 'lakshmi.s@taqtics.co', full_name: 'Lakshmi Sharma' }, { id: 'har', email: 'harshit.rajput@taqtics.co', full_name: 'Harshit Rajput' }]
    // Like Baskin Robbins: created in a hurry with a sector, country, Sales SPOC and owner only.
    const now = { business_name: null, country: 'Pakistan', sales_spoc: 'Shivangee', owner_id: 'lak', stores_subscribed: null, mrr_usd: 450, onboarding_period_days: 30, cof_number: null, account_url: 'https://ahg-flavors.taqtics.co/', modules: [] }
    const changes = cofAccountChanges(d, now, { spocLabels: ['Shivangee', 'Riti Mishra'], members })
    const byKey = Object.fromEntries(changes.map(c => [c.key, c]))
    assert.deepEqual(Object.keys(byKey).sort(), ['businessName', 'cofNumber', 'modules', 'mrrUsd', 'ownerId', 'storesSubscribed'])
    assert.equal(byKey.businessName.empty, true)
    assert.equal(byKey.storesSubscribed.value, 30)
    assert.equal(byKey.mrrUsd.empty, false, 'an MRR already entered is listed, not ticked')
    assert.equal(byKey.mrrUsd.current, '450')
    assert.equal(byKey.ownerId.value, 'har')
    assert.equal(byKey.ownerId.empty, false, 'someone already owns it')
    assert.deepEqual(byKey.modules.value, ['Checklists & Forms', 'Operational Audit', 'Noticeboard'])
    assert.ok(!byKey.onboardingPeriodDays, 'a set onboarding period is never offered: changing it needs a reason')
  }],
  ['the Signed documents card reads a COF or invoice and fills the account on save', () => {
    const card = read('src/app/(app)/clients/[id]/AccountSideCards.tsx')
    assert.match(card, /if \(isReadable\(f\.docType\)\) void readDocument\(next, f\.docType\)/)
    assert.match(card, /setPicked\(new Set\(list\.filter\(c => c\.empty\)/, 'only empty fields are ticked by default')
    assert.match(card, /updateAccountAction\(clientId, fields, null\)/)
    assert.match(card, /addSpocAction\(clientId/)
    assert.match(card, /setMarkerAction\(clientId, 'paid', true, paidOn \|\| null\)/, 'a paid invoice ticks Paid')
    assert.match(card, /!fill\.paidMarked && !fill\.phased/, 'Paid is offered once, and not on phased accounts')
    const page = read('src/app/(app)/clients/[id]/page.tsx')
    assert.match(page, /fill=\{\{ client: typedClient/)
    assert.match(page, /moduleLabels: configOptions\.filter\(o => o\.config_key === 'module'\)/)
    assert.match(read('src/app/api/cof/parse/route.ts'), /form\.get\('mode'\) === 'invoice'\) return Response\.json\(await readInvoiceDetails\(file\)/)
    assert.match(read('src/lib/implementations.ts'), /\{ value: 'invoice', label: 'Invoice'/)
    assert.match(read('supabase/migrations/20261216120000_business_name_and_invoices.sql'), /'msa', 'invoice', 'payment_receipt'/)
    assert.match(read('src/app/(app)/clients/account-actions.ts'), /doc_type: 'payment_receipt' \}\)/, 'an invoice saved before the migration is kept as a receipt')
  }],
  ['an FZE invoice (paid, USD, quarterly) is read', () => {
    const v = invoiceDetails(fzeInvoice)
    assert.equal(v.invoiceNumber, 'PTF/2026/141')
    assert.equal(v.invoiceDate, '2026-12-02')
    assert.equal(v.billTo, 'AHG Flavours (pvt) Limited')
    assert.equal(v.country, 'Pakistan')
    assert.equal(v.currency, 'USD')
    assert.equal(v.total, 1347)
    assert.equal(v.balanceDue, 0)
    assert.equal(v.paid, true)
    assert.equal(v.stores, 30)
    assert.equal(v.mrrUsd, 399)
    assert.equal(v.monthsBilled, 3)
    assert.equal(v.onboardingFee, 150)
    assert.deepEqual(v.modules, ['Task & Checklist', 'Audit & Reports', 'Noticeboard'])
    assert.equal(v.totalWritten, 'USD 1,347.00')
  }],
  ['an Indian GST invoice (INR, day-first date, HSN column) is read without a USD MRR', () => {
    const v = invoiceDetails(indiaInvoice)
    assert.equal(v.invoiceNumber, 'PTPL/26-27/0416')
    assert.equal(v.invoiceDate, '2026-11-05')
    assert.equal(v.billTo, 'SHHA RESTAURANTS PRIVATE LIMITED')
    assert.equal(v.country, 'India')
    assert.equal(v.currency, 'INR')
    assert.equal(v.total, 32710)
    assert.equal(v.paid, true)
    assert.equal(v.stores, 2, 'the HSN code is not the quantity')
    assert.equal(v.monthlyAmount, 2120)
    assert.equal(v.mrrUsd, null)
    assert.equal(v.monthsBilled, 2)
  }],
  ['an unpaid invoice with the date beside the address is read', () => {
    const v = invoiceDetails(unpaidInvoice)
    assert.equal(v.invoiceNumber, 'PTS/2026/003')
    assert.equal(v.invoiceDate, '2026-11-18')
    assert.equal(v.billTo, 'Hundred Coffee')
    assert.equal(v.country, 'Qatar')
    assert.equal(v.paid, false)
    assert.equal(v.balanceDue, 972)
    assert.equal(v.stores, 8)
    assert.equal(v.mrrUsd, 112)
  }],
  ['an invoice fills only what the account lacks, and the payment reference', () => {
    const { invoiceAccountChanges, matchModules } = loadTs('src/lib/cof-fill.ts')
    const labels = ['Tasks & Checklists', 'Operational Audit', 'Noticeboard', 'Issue Tickets']
    assert.deepEqual(matchModules(['Task & Checklist', 'Audit & Reports', 'Noticeboard', 'Rostering'], labels), ['Tasks & Checklists', 'Operational Audit', 'Noticeboard', 'Rostering'])
    const now = { name: 'Ahg', business_name: null, country: 'Pakistan', sales_spoc: null, owner_id: null, stores_subscribed: 25, mrr_usd: null, onboarding_period_days: null, cof_number: 'X', account_url: null, modules: [], payment_reference: null }
    const changes = invoiceAccountChanges(invoiceDetails(fzeInvoice), now, { spocLabels: [], members: [], moduleLabels: labels })
    const by = Object.fromEntries(changes.map(c => [c.key, c]))
    assert.equal(by.businessName.next, 'AHG Flavours (pvt) Limited')
    assert.equal(by.country, undefined, 'the same country is not offered')
    assert.equal(by.storesSubscribed.empty, false, '25 → 30 is offered unticked')
    assert.equal(by.mrrUsd.value, 399)
    assert.deepEqual(by.modules.value, ['Tasks & Checklists', 'Operational Audit', 'Noticeboard'])
    assert.equal(by.paymentReference.value, 'PTF/2026/141')
    assert.equal(by.cofNumber, undefined)
    assert.equal(invoiceAccountChanges(invoiceDetails(fzeInvoice), { ...now, payment_reference: 'TT 123' }, { spocLabels: [], members: [] }).some(c => c.key === 'paymentReference'), false)
  }],
  ['the To-do asks for the invoice once payment is in', () => {
    const { accountTodos } = loadTs('src/lib/implementations.ts')
    const client = { tentative_start: '2026-12-01', onboarding_period_days: 30, hold_status: null, is_handed_over: false, markers: [{ marker: 'paid', done_on: '2026-12-02', phase_id: null }] }
    const keys = docs => accountTodos({ client, documents: docs, goLive: null, hasSignedScope: true, today: new Date('2026-12-14') }).map(t => t.key)
    assert.ok(keys([]).includes('invoice'))
    assert.ok(!keys([{ doc_type: 'invoice' }]).includes('invoice'))
    assert.ok(!accountTodos({ client: { ...client, markers: [] }, documents: [], goLive: null, hasSignedScope: true, today: new Date('2026-12-14') }).some(t => t.key === 'invoice'))
  }],
  ['dates in words and ISO are read', () => {
    assert.equal(isoDate('18 November 2026'), '2026-11-18')
    assert.equal(isoDate('4 Nov 2026'), '2026-11-04')
    assert.equal(isoDate('Completed: 2026-12-01 05:48:53 UTC'), '2026-12-01')
    assert.equal(isoDate('As determined in accordance with Clause 3.1.34'), '')
  }],
  ['Add an implementation reads the COF in place, saves it as the signed COF, and stores the business name', () => {
    const panel = read('src/app/(app)/dashboard/AddAccountPanel.tsx')
    assert.match(panel, /body\.append\('mode', 'details'\)/)
    assert.match(panel, /Upload it to fill in this form/)
    assert.doesNotMatch(panel, /Upload it to prefill the account and scope/, 'no longer sends the person to the three-step page')
    assert.match(panel, /docType: 'cof'/)
    assert.match(panel, /attachCof\(result\.id, cof\.file\)/)
    const route = read('src/app/api/cof/parse/route.ts')
    assert.match(route, /form\.get\('mode'\) === 'details'[^\n]*readCofDetails/)
    const actions = read('src/app/(app)/clients/account-actions.ts')
    assert.match(actions, /payload\.business_name = shortText\(fields\.businessName/)
    assert.match(actions, /from\('client_spocs'\)\.insert\(\{ client_id: id, \.\.\.contact/)
    assert.match(actions, /\['Business name \(COF\)', client\.business_name/)
    assert.match(read('src/app/(app)/clients/[id]/actions.ts'), /\['Business name \(COF\)', client\.business_name/)
    assert.match(read('supabase/migrations/20261216120000_business_name_and_invoices.sql'), /ADD COLUMN IF NOT EXISTS business_name text/)
  }],
]

let failed = 0
for (const [name, fn] of tests) {
  try { fn(); console.log(`ok - ${name}`) } catch (error) { failed++; console.error(`not ok - ${name}\n  ${error.message}`) }
}
console.log(`${tests.length - failed}/${tests.length} COF prefill checks passed`)
if (failed) process.exit(1)
