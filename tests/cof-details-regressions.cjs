// Prefilling "Add an implementation" from a COF: account details read from the current and the older COF,
// with no scope sheet needed, and the form saving the file under Signed documents.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')
const { cofDetails, isoDate, accountNameFor } = loadTs('src/lib/cof-details.ts')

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
  ['the Signed documents card reads a COF and fills the account on save', () => {
    const card = read('src/app/(app)/clients/[id]/AccountSideCards.tsx')
    assert.match(card, /if \(f\.docType === 'cof'\) void readCof\(next\)/)
    assert.match(card, /setPicked\(new Set\(found\.filter\(c => c\.empty\)/, 'only empty fields are ticked by default')
    assert.match(card, /updateAccountAction\(clientId, fields, null\)/)
    assert.match(card, /addSpocAction\(clientId/)
    assert.match(read('src/app/(app)/clients/[id]/page.tsx'), /fill=\{\{ client: typedClient/)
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
    assert.match(read('supabase/migrations/20261216120000_client_business_name.sql'), /ADD COLUMN IF NOT EXISTS business_name text/)
  }],
]

let failed = 0
for (const [name, fn] of tests) {
  try { fn(); console.log(`ok - ${name}`) } catch (error) { failed++; console.error(`not ok - ${name}\n  ${error.message}`) }
}
console.log(`${tests.length - failed}/${tests.length} COF prefill checks passed`)
if (failed) process.exit(1)
