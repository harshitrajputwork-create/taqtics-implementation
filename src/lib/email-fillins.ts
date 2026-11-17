import { format, parseISO } from 'date-fns'

export const FILL_INS = [
  { key: 'contact_first_name', label: 'Contact first name' },
  { key: 'contact_full_name', label: 'Contact full name' },
  { key: 'account_name', label: 'Account name' },
  { key: 'my_name', label: 'My name' },
  { key: 'sales_spoc', label: 'Sales SPOC' },
  { key: 'impl_spoc', label: 'Implementation SPOC' },
  { key: 'start_date', label: 'Start date' },
  { key: 'go_live_date', label: 'Go-live date' },
  { key: 'platform_url', label: 'Platform URL' },
] as const

export type FillKey = typeof FILL_INS[number]['key']
export type FillValues = Record<FillKey, string | null>
export type FillSource = {
  kind: 'client' | 'trial'; accountName: string; salesSpoc: string | null; implSpoc: string | null
  start: string | null; goLive: string | null; platformUrl: string | null; contactName: string; senderName: string
}

const keys = new Set<string>(FILL_INS.map(f => f.key))
const clean = (s: string | null | undefined) => s?.trim() || null
const date = (iso: string | null) => (iso ? format(parseISO(iso), 'd MMM yyyy') : null)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function fillInValues(src: FillSource): FillValues {
  const contact = clean(src.contactName)
  return {
    contact_first_name: contact?.split(/\s+/)[0] ?? null,
    contact_full_name: contact,
    account_name: clean(src.accountName),
    my_name: clean(src.senderName),
    sales_spoc: clean(src.salesSpoc),
    impl_spoc: clean(src.implSpoc),
    start_date: date(src.start),
    go_live_date: date(src.goLive),
    platform_url: clean(src.platformUrl),
  }
}

export function fillHtml(html: string, values: FillValues): { html: string; missing: FillKey[] } {
  const missing: FillKey[] = []
  const out = html.replace(/<span\b[^>]*\bdata-fill="(\w+)"[^>]*>[\s\S]*?<\/span>/g, (whole, key: string) => {
    if (!keys.has(key)) return whole
    const v = values[key as FillKey]
    if (v) return esc(v)
    if (!missing.includes(key as FillKey)) missing.push(key as FillKey)
    return whole
  })
  return { html: out, missing }
}

export function fillSubject(subject: string, values: FillValues): { subject: string; missing: FillKey[] } {
  const missing: FillKey[] = []
  const out = subject.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => {
    if (!keys.has(key)) return whole
    const v = values[key as FillKey]
    if (v) return v
    if (!missing.includes(key as FillKey)) missing.push(key as FillKey)
    return whole
  })
  return { subject: out, missing }
}

export const hasFillIns = (html: string, subject: string) => /\bdata-fill="/.test(html) || /\{\{\w+\}\}/.test(subject)
