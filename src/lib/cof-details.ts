import { COUNTRIES } from './countries'

/**
 * Account details read from a COF's text, for prefilling "Add an implementation". Works on the
 * current COF (Parts A–F plus annexures) and the older one (Part A "Details of Customer",
 * "Customer URL Name", "Monthly Subscription Fee (After Discount)"). It never needs the scope sheet.
 * Anything not found stays blank and is listed in `missing`, so the person fills it in by hand.
 */
export interface CofDetails {
  /** Registered company name: what finance knows the client by. */
  businessName: string
  /** The workspace subdomain, e.g. "hundred-coffee" from hundred-coffee.taqtics.co. */
  subdomain: string
  country: string
  salesExecutive: string
  /** The scope sheet's Taqtics Project Manager: our Implementation SPOC. */
  projectManager: { name: string; email: string } | null
  contact: { name: string; role: string; email: string; phone: string } | null
  stores: number | null
  /** Monthly subscription in USD after any discount. */
  mrrUsd: number | null
  /** The monthly subscription as written when the COF is priced in another currency, e.g. "INR 2,120.00". */
  mrrOtherCurrency: string
  onboardingDays: number | null
  cofNumber: string
  /** yyyy-mm-dd */
  issueDate: string
  /** yyyy-mm-dd: the e-signature completion date when the file has one, otherwise the issue date. */
  signedOn: string
  billingCycle: string
  plan: string
  phased: boolean
  modules: string[]
  missing: string[]
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const DIAL_CODES: [string, string][] = [
  ['971', 'United Arab Emirates'], ['974', 'Qatar'], ['966', 'Saudi Arabia'], ['965', 'Kuwait'], ['973', 'Bahrain'], ['968', 'Oman'],
  ['962', 'Jordan'], ['961', 'Lebanon'], ['20', 'Egypt'], ['92', 'Pakistan'], ['91', 'India'], ['94', 'Sri Lanka'], ['880', 'Bangladesh'],
  ['977', 'Nepal'], ['65', 'Singapore'], ['60', 'Malaysia'], ['62', 'Indonesia'], ['63', 'Philippines'], ['66', 'Thailand'], ['84', 'Vietnam'],
  ['61', 'Australia'], ['44', 'United Kingdom'], ['27', 'South Africa'], ['254', 'Kenya'], ['234', 'Nigeria'], ['1', 'United States'],
]

const EMAIL = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}/
const blankish = (value: string) => /^(?:[—–\-_.\s]*|n\/?a|to be confirmed|client to complete)$/i.test(value)

function norm(line: string): string {
  return line.replace(/ /g, ' ').replace(/[ \t]+$/, '').trim()
}

/** The value after a row label: a tab, a colon or two spaces apart, or one space for labels that are never prose. */
function after(line: string, labels: RegExp): string | null {
  const match = norm(line).match(new RegExp(`^(?:${labels.source})(?:\\s*\\t\\s*|\\s*:\\s*|\\s{2,}|\\s)(.+)$`, 'i'))
  if (!match) return null
  const value = match[1].replace(/\t+/g, ' ').trim()
  return blankish(value) ? '' : value
}

function first(lines: string[], labels: RegExp, from = 0, to = lines.length): { value: string; at: number } | null {
  for (let i = from; i < Math.min(to, lines.length); i++) {
    const value = after(lines[i], labels)
    if (value !== null) return { value, at: i }
  }
  return null
}

/** "18 November 2026", "4 Nov 2026", "2026-12-01" → yyyy-mm-dd. */
export function isoDate(text: string): string {
  const iso = text.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const words = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(20\d\d)\b/)
  if (!words) return ''
  const month = MONTHS.findIndex(m => m.startsWith(words[2].toLowerCase().slice(0, 3)))
  const day = Number(words[1])
  if (month < 0 || day < 1 || day > 31) return ''
  return `${words[3]}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function countryIn(text: string): string {
  let best = '', at = -1
  for (const country of COUNTRIES) {
    const index = text.search(new RegExp(`\\b${country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'))
    if (index > at) { best = country; at = index }
  }
  if (best) return best
  if (/\b(?:UAE|Dubai|Abu Dhabi|Sharjah)\b/i.test(text)) return 'United Arab Emirates'
  if (/\b(?:KSA|Riyadh|Jeddah)\b/i.test(text)) return 'Saudi Arabia'
  if (/\bDoha\b/i.test(text)) return 'Qatar'
  return ''
}

function countryForPhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '')
  if (!digits.startsWith('+') && !digits.startsWith('00')) return ''
  const code = digits.replace(/^(?:\+|00)/, '')
  return DIAL_CODES.find(([prefix]) => code.startsWith(prefix))?.[1] ?? ''
}

function wholeNumber(text: string): number | null {
  const match = text.replace(/,/g, '').match(/\d+/)
  return match ? Number(match[0]) : null
}

/** The last amount on a line ("USD 499.50  USD 399.00"): the discounted price when a list price comes first. */
function lastAmount(text: string): { currency: string; amount: number; written: string } | null {
  const amounts = [...text.matchAll(/(USD|US\$|\$|INR|Rs\.?|₹|AED|SAR|QAR|PKR|KWD|BHD|OMR|EGP|GBP|EUR)\s*(\d[\d,]*(?:\.\d+)?)/gi)]
  const last = amounts[amounts.length - 1]
  if (!last) return null
  const currency = /^(?:USD|US\$|\$)$/i.test(last[1]) ? 'USD' : last[1].toUpperCase()
  return { currency, amount: Number(last[2].replace(/,/g, '')), written: `${last[1]} ${last[2]}` }
}

export function cofDetails(rawLines: string[]): CofDetails {
  const lines = rawLines.map(norm).filter(Boolean)
  // Part A is the client; Part B is Taqtics and repeats the same labels.
  const partA = lines.findIndex(l => /^Part A\b/i.test(l))
  const partB = lines.findIndex((l, i) => i > partA && /^Part B\b/i.test(l))
  const clientFrom = Math.max(0, partA), clientTo = partB > partA ? partB : lines.length

  const businessName = first(lines, /Registered Company Name|Company Name|Client Name/, clientFrom, clientTo)?.value ?? ''

  const addressRow = first(lines, /Registered Address|Address/, clientFrom, clientTo)
  let address = addressRow?.value ?? ''
  // Addresses wrap onto plain lines until the next row label.
  if (addressRow) for (const line of lines.slice(addressRow.at + 1, addressRow.at + 3)) {
    if (/^(?:Authori[sz]ed|Contact|E-?mail|Phone|Part\b)/i.test(line)) break
    address += ` ${line}`
  }

  const contactRow = first(lines, /Authori[sz]ed Point of Contacts?|Point of Contact|Contact Person/, clientFrom, clientTo)
  const contactName = contactRow?.value.replace(EMAIL, '').replace(/[,;|]\s*$/, '').trim() ?? ''
  let email = '', phone = ''
  if (contactRow) {
    // The older COF puts the email on the line under the name, with no label.
    email = contactRow.value.match(EMAIL)?.[0] ?? ''
    for (const line of lines.slice(contactRow.at + 1, Math.min(contactRow.at + 4, clientTo))) {
      const labelled = after(line, /E-?mail(?: Address)?/)
      email ||= (labelled ?? (/^[^\t]*$/.test(line) ? line : '')).match(EMAIL)?.[0] ?? ''
      phone ||= (after(line, /Contact Number|Phone(?: Number)?|Mobile(?: Number)?|Tel(?:ephone)?/) ?? '').match(/^[\d\s()+.-]{7,40}$/)?.[0]?.trim() ?? ''
    }
  }
  // The scope sheet's Client SPOC adds the role: "Patrick Selleau, Expansion and Delivery manager".
  const spoc = first(lines, /Client SPOC/)?.value ?? ''
  const spocParts = spoc.replace(EMAIL, '').split(/\s*,\s*/).map(s => s.trim()).filter(Boolean)
  const role = spocParts.length > 1 && (!contactName || spocParts[0].toLowerCase() === contactName.toLowerCase()) ? spocParts.slice(1).join(', ') : ''
  email ||= spoc.match(EMAIL)?.[0] ?? ''
  const contact = contactName ? { name: contactName.slice(0, 200), role: role.slice(0, 200), email: email.slice(0, 320), phone } : null

  const country = countryIn(address) || countryForPhone(phone)

  const url = first(lines, /Customer Platform URL|Customer URL Name|Platform URL|Customer URL/)?.value ?? ''
  const sub = url.toLowerCase().replace(/^https?:\/\//, '').match(/^([a-z0-9][a-z0-9-]{0,62})\.taqtics\.(?:co|in)\b/)?.[1] ?? ''

  const issueDate = isoDate(first(lines, /COF Issue Date|Issue Date/)?.value ?? '')
  const completed = lines.find(l => /^Completed:\s*20\d\d-\d\d-\d\d/i.test(l))
  const signedOn = (completed && isoDate(completed)) || issueDate

  const period = first(lines, /Onboarding Period|Implementation Period/)?.value ?? ''
  const days = period.match(/^(\d{1,3})\s*(?:calendar\s+)?days?\b/i)

  const sll = first(lines, /Subscribed Location Licen[cs]es(?: \(SLL\))?/)?.value ?? ''
  const committed = first(lines, /Subscribed Location Licen[cs]es\s+Committed locations/)?.value ?? ''
  const stores = wholeNumber(sll) ?? wholeNumber(committed)

  // The older COF wraps "(After Discount)" onto the next line, and the amount can sit on either.
  const mrrIndex = lines.findIndex(l => /^Monthly Subscription(?: Fee)?\b/i.test(l))
  const monthly = mrrIndex >= 0 ? lastAmount(lines[mrrIndex]) ?? lastAmount(lines.slice(mrrIndex + 1, mrrIndex + 3).join(' ')) : null
  const mrrUsd = monthly?.currency === 'USD' ? monthly.amount : null

  const cofNumber = (first(lines, /COF Reference|COF Number|COF No\.?|Document Reference/)?.value ?? '').split(/\s/)[0]

  // The scope sheet's module rows ("5  Checklists & Forms  Yes  Up to 10") between Modules and Product add-ons.
  const modules: string[] = []
  const modulesAt = lines.findIndex(l => /^Modules$/i.test(l))
  if (modulesAt >= 0) for (const line of lines.slice(modulesAt + 1, modulesAt + 20)) {
    if (/^(?:Product|Platform) add-?ons$/i.test(line) || /^\d+\.\s/.test(line)) break
    const cells = line.split('\t').map(c => c.trim()).filter(Boolean)
    const row = cells.length >= 3 ? cells : line.match(/^(\d+)\s+(.+?)\s+(Yes|No)\b/i)?.slice(1) ?? []
    if (/^\d+$/.test(row[0] ?? '') && /^yes$/i.test(row[2] ?? '') && row[1]) modules.push(row[1].slice(0, 120))
  }

  const pmRow = first(lines, /Taqtics Project Manager|Project Manager/)
  // The email is on the same line or the next one.
  const pmEmail = pmRow ? ((pmRow.value.match(EMAIL) ?? lines[pmRow.at + 1]?.match(new RegExp(`^${EMAIL.source}$`)))?.[0] ?? '') : ''
  const pmName = pmRow?.value.replace(EMAIL, '').replace(/[,;|]\s*$/, '').trim() ?? ''

  const details: CofDetails = {
    businessName: businessName.slice(0, 200),
    subdomain: sub,
    country,
    salesExecutive: (first(lines, /Sales Executive|Sales Person|Salesperson/)?.value ?? '').slice(0, 120),
    projectManager: pmName || pmEmail ? { name: pmName.slice(0, 120), email: pmEmail.toLowerCase() } : null,
    contact,
    stores: stores !== null && stores <= 100000 ? stores : null,
    mrrUsd: mrrUsd !== null && mrrUsd <= 10000000 ? mrrUsd : null,
    mrrOtherCurrency: monthly && monthly.currency !== 'USD' ? monthly.written.slice(0, 40) : '',
    onboardingDays: days && Number(days[1]) >= 1 && Number(days[1]) <= 730 ? Number(days[1]) : null,
    cofNumber: /^[A-Z0-9][\w-]{3,119}$/i.test(cofNumber) ? cofNumber : '',
    issueDate,
    signedOn,
    billingCycle: (first(lines, /Billing Cycle|Standard Billing Cycle/)?.value ?? '').replace(/\s+/g, ' ').slice(0, 80),
    plan: (first(lines, /Subscription Plan/)?.value ?? '').match(/^P\d+\s*\[[^\]]*\]|^P\d+/i)?.[0] ?? '',
    phased: /^yes$/i.test(first(lines, /Phased Roll-?Out/)?.value ?? ''),
    modules: [...new Set(modules)],
    missing: [],
  }
  const labels: [unknown, string][] = [
    [details.businessName, 'business name'], [details.subdomain, 'platform URL'], [details.country, 'country'],
    [details.salesExecutive, 'sales executive'], [details.contact, 'client contact'], [details.stores, 'stores'],
    [details.mrrUsd, details.mrrOtherCurrency ? `MRR in USD (the COF says ${details.mrrOtherCurrency} a month)` : 'monthly subscription'], [details.onboardingDays, 'onboarding period'], [details.cofNumber, 'COF number'], [details.signedOn, 'signed date'],
  ]
  details.missing = labels.filter(([value]) => value === null || value === '').map(([, label]) => label)
  return details
}

/**
 * The account name the implementation team uses: the workspace subdomain in words ("hundred-coffee" →
 * "Hundred Coffee"), or, with no subdomain yet, the registered name without "Pvt Ltd", "Limited", "WLL"…
 */
export function accountNameFor(details: Pick<CofDetails, 'subdomain' | 'businessName'>): string {
  if (details.subdomain) return details.subdomain.split(/[-_.]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ')
  return details.businessName
    .replace(/\(\s*(?:pvt|private)\s*\)/gi, '')
    .replace(/[\s,.]+(?:(?:pvt|private)\.?\s*)?(?:ltd\.?|limited|llc|l\.l\.c\.?|wll|w\.l\.l\.?|fze|fzco|fz-?llc|inc\.?|co\.?|company|plc|gmbh|sdn\.?\s*bhd\.?|pte\.?\s*ltd\.?|spc)\.?\s*$/i, '')
    .replace(/[\s,.]+(?:pvt|private)\.?\s*$/i, '')
    .trim()
}
