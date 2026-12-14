import type { CofDetails } from './cof-details'
import type { InvoiceDetails } from './invoice-details'

/** The Sales SPOC option for the COF's sales executive: the same name, or the same first name. */
export function matchSpoc(name: string, labels: string[]): string {
  const want = name.trim().toLowerCase()
  if (!want) return ''
  return labels.find(l => l.toLowerCase() === want) ?? labels.find(l => l.toLowerCase().split(/\s+/)[0] === want.split(/\s+/)[0]) ?? ''
}

/** The member who is the COF's Taqtics Project Manager: by email, else by name. */
export function matchMember<M extends { id: string; email: string; full_name: string | null }>(pm: CofDetails['projectManager'], members: M[]): M | undefined {
  if (!pm) return undefined
  return members.find(m => pm.email && m.email.toLowerCase() === pm.email) ?? members.find(m => pm.name && (m.full_name ?? '').toLowerCase() === pm.name.toLowerCase())
}

export const urlForSubdomain = (sub: string) => sub ? `https://${sub}.taqtics.co/` : ''

type AccountNow = {
  business_name?: string | null; country?: string | null; sales_spoc?: string | null; owner_id?: string | null
  stores_subscribed?: number | null; mrr_usd?: number | null; onboarding_period_days?: number | null
  cof_number?: string | null; account_url?: string | null; modules?: string[] | null; payment_reference?: string | null
}

/** One account field the COF has a value for. Shown as "current → from the COF"; ticked when the account has nothing yet. */
export interface CofChange {
  key: 'businessName' | 'country' | 'salesSpoc' | 'ownerId' | 'storesSubscribed' | 'mrrUsd' | 'onboardingPeriodDays' | 'cofNumber' | 'accountUrl' | 'modules' | 'paymentReference'
  label: string
  current: string
  next: string
  /** What is sent to updateAccountAction. */
  value: string | number | string[]
  /** True when the account field is empty, so filling it overwrites nothing. */
  empty: boolean
}

/**
 * What an uploaded COF would fill in on an existing account. Values the account already has the same
 * are left out; different ones are listed but not ticked, so nothing typed by hand is replaced by default.
 * An onboarding period already set is never offered: changing it needs a reason in Edit details.
 */
export function cofAccountChanges(d: CofDetails, now: AccountNow, options: { spocLabels: string[]; members: { id: string; email: string; full_name: string | null }[]; moduleLabels?: string[] }): CofChange[] {
  const changes: CofChange[] = []
  const add = (key: CofChange['key'], label: string, current: string, next: string, value: CofChange['value']) => {
    if (!next || current.trim().toLowerCase() === next.trim().toLowerCase()) return
    changes.push({ key, label, current, next, value, empty: !current.trim() })
  }
  add('businessName', 'Business name', now.business_name ?? '', d.businessName, d.businessName)
  add('country', 'Country', now.country ?? '', d.country, d.country)
  const spoc = matchSpoc(d.salesExecutive, options.spocLabels)
  add('salesSpoc', 'Sales SPOC', now.sales_spoc ?? '', spoc, spoc)
  const pm = matchMember(d.projectManager, options.members)
  const owner = options.members.find(m => m.id === now.owner_id)
  if (pm && pm.id !== now.owner_id) add('ownerId', 'Implementation SPOC', owner ? owner.full_name ?? owner.email : '', pm.full_name ?? pm.email, pm.id)
  add('storesSubscribed', 'Stores subscribed', now.stores_subscribed == null ? '' : String(now.stores_subscribed), d.stores == null ? '' : String(d.stores), d.stores ?? '')
  add('mrrUsd', 'MRR (USD / month)', now.mrr_usd == null ? '' : String(Number(now.mrr_usd)), d.mrrUsd == null ? '' : String(d.mrrUsd), d.mrrUsd ?? '')
  if (now.onboarding_period_days == null && d.onboardingDays) add('onboardingPeriodDays', 'Onboarding period', '', `${d.onboardingDays} days`, d.onboardingDays)
  add('cofNumber', 'COF number', now.cof_number ?? '', d.cofNumber, d.cofNumber)
  const url = urlForSubdomain(d.subdomain)
  const sameHost = (a: string, b: string) => a.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '') === b.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  if (url && !(now.account_url && sameHost(now.account_url, url))) add('accountUrl', 'Platform URL', now.account_url ?? '', url, url)
  const modules = matchModules(d.modules, options.moduleLabels ?? [])
  if (!(now.modules ?? []).length && modules.length) add('modules', 'Modules', '', modules.join(', '), modules)
  return changes
}

// Product names differ between the COF, the invoice and the tracker's module list.
const MODULE_WORDS: [RegExp, RegExp][] = [
  [/task|checklist|form/i, /task|checklist/i], [/audit/i, /audit/i], [/notice/i, /notice/i], [/issue|ticket/i, /issue|ticket/i],
  [/visual|\bvm\b|merchandis/i, /visual|\bvm\b|merchandis/i], [/roster/i, /roster/i], [/knowledge|learning/i, /knowledge|learning/i],
  [/chat/i, /chat/i], [/asset/i, /asset/i],
]

/** Each product name as the tracker's module label when one clearly matches ("Task & Checklist" → "Tasks & Checklists"), else as written. */
export function matchModules(names: string[], labels: string[]): string[] {
  const out = names.map(name => {
    const pair = MODULE_WORDS.find(([own]) => own.test(name))
    return (pair && labels.find(label => pair[1].test(label))) || name
  })
  return [...new Set(out)]
}

/**
 * What an invoice would fill in: the same fields as a COF where it has them (billed-to name, country,
 * stores, a USD monthly amount, modules), plus the invoice number as the payment reference.
 */
export function invoiceAccountChanges(inv: InvoiceDetails, now: AccountNow, options: { spocLabels: string[]; members: { id: string; email: string; full_name: string | null }[]; moduleLabels?: string[] }): CofChange[] {
  const asCof: CofDetails = {
    businessName: inv.billTo, subdomain: '', country: inv.country, salesExecutive: '', projectManager: null, contact: null,
    stores: inv.stores, mrrUsd: inv.mrrUsd, mrrOtherCurrency: '', onboardingDays: null, cofNumber: '', issueDate: '', signedOn: '',
    billingCycle: '', plan: '', phased: false, modules: inv.modules, missing: [],
  }
  const changes = cofAccountChanges(asCof, now, options)
  if (inv.invoiceNumber && !now.payment_reference?.trim()) changes.push({ key: 'paymentReference', label: 'Payment reference', current: '', next: inv.invoiceNumber, value: inv.invoiceNumber, empty: true })
  return changes
}
