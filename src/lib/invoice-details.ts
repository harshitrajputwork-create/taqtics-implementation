import { countryIn, isoDate } from './cof-details'

/**
 * What a Taqtics invoice says, for the Signed documents card: its number and date, whether it is paid,
 * and what it bills (stores, the monthly licence amount, months, onboarding fee, modules). Read from the
 * Zoho layouts of all three Taqtics entities (FZE, Subsidiary FZE LLC, Private Limited).
 */
export interface InvoiceDetails {
  invoiceNumber: string
  /** yyyy-mm-dd */
  invoiceDate: string
  billTo: string
  country: string
  /** USD, INR, AED… */
  currency: string
  total: number | null
  balanceDue: number | null
  /** A balance due of 0 on a non-zero total. */
  paid: boolean
  stores: number | null
  /** The licence amount of one month. */
  monthlyAmount: number | null
  /** The monthly amount when the invoice is in USD (the tracker's MRR is in USD). */
  mrrUsd: number | null
  /** How many monthly licence lines the invoice has: 3 for a quarter, 6 for half a year. */
  monthsBilled: number
  onboardingFee: number | null
  /** Product names on the licence line, e.g. ["Task & Checklist", "Audit & Reports", "Noticeboard"]. */
  modules: string[]
  /** "USD 1,347.00", for the document title. */
  totalWritten: string
}

const AMOUNT = /^\(?-?\)?\s*(?:[$₹]|USD|INR|AED|SAR|QAR|PKR|Rs\.?)?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:[$₹]|USD|INR|AED)?$/i
const amountOf = (cell: string | undefined): number | null => {
  const match = cell?.replace(/^\(-\)\s*/, '').trim().match(AMOUNT)
  return match ? Number(match[1].replace(/,/g, '')) : null
}

/** The amount in the cell after a label cell ("Balance Due", "Total"), wherever the label sits on its line. */
function labelled(lines: string[], label: RegExp): { amount: number; cell: string } | null {
  for (const line of lines) {
    const cells = line.split('\t').map(c => c.trim())
    const at = cells.findIndex(c => label.test(c))
    if (at >= 0 && at + 1 < cells.length) {
      const amount = amountOf(cells[at + 1])
      if (amount !== null) return { amount, cell: cells[at + 1] }
    }
  }
  return null
}

/** "02 Dec 2026", "18 Nov 2026" or the Indian "05/11/2026" (day first). */
function invoiceDate(text: string): string {
  const words = isoDate(text)
  if (words) return words
  const dmy = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d\d)\b/)
  if (!dmy || Number(dmy[2]) > 12 || Number(dmy[1]) > 31) return ''
  return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
}

function currencyOf(cell: string, all: string): string {
  if (/₹|INR|\bRs\b/i.test(cell)) return 'INR'
  const code = cell.match(/\b(USD|AED|SAR|QAR|PKR|KWD|BHD|OMR|GBP|EUR)\b/i)?.[1]
  if (code) return code.toUpperCase()
  if (/\$/.test(cell)) return 'USD'
  if (/Indian Rupee|₹/i.test(all)) return 'INR'
  return /\$/.test(all) ? 'USD' : ''
}

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function invoiceDetails(rawLines: string[]): InvoiceDetails {
  const lines = rawLines.map(l => l.replace(/ /g, ' ').trim()).filter(Boolean)
  const all = lines.join('\n')

  let invoiceNumber = ''
  for (const line of lines) {
    const match = line.match(/^(?:Invoice\s*(?:#|No\.?|Number)|#)\s*\t?\s*:?\s*\t?\s*([A-Z]{2,}[A-Z0-9]*[/-][\w/-]{2,40})/i)
    if (match) { invoiceNumber = match[1]; break }
  }

  const dateLine = lines.find(l => /^Invoice Date\b/i.test(l)) ?? lines.find(l => /\bInvoice Date\b/i.test(l)) ?? ''
  const date = invoiceDate(dateLine.replace(/^.*?Invoice Date\s*:?\s*/i, ''))

  // Bill To: the name, then address lines (mixed with "Invoice Date :" cells in some layouts) up to the items table.
  const billAt = lines.findIndex(l => /^Bill To\b/i.test(l))
  const tableAt = lines.findIndex((l, i) => i > billAt && /^#\s*\t/.test(l))
  const billLines = billAt < 0 ? [] : lines.slice(billAt + 1, tableAt > billAt ? tableAt : billAt + 10)
    .map(l => l.split('\t')[0].trim()).filter(l => l && !/^(?:Invoice|Due|Terms|Place Of Supply|GSTIN|TRN|VAT)\b.*:?/i.test(l))
  const billTo = (billLines[0] ?? '').slice(0, 200)
  const country = countryIn(billLines.slice(1).join(' ')) || countryIn(billLines.slice(1).join(' ').replace(/\bU\.?A\.?E\.?\b/i, 'UAE'))

  const totalCell = labelled(lines, /^Total$/i)
  const balance = labelled(lines, /^Balance Due$/i)
  const currency = currencyOf(totalCell?.cell ?? balance?.cell ?? '', all)

  // Item rows: "2 \t Multi Product License Fees \t [HSN] \t 30.00 \t 13.30 \t … \t 399.00", with the products on the next line.
  const items = lines.map((line, i) => ({ cells: line.split('\t').map(c => c.trim()), i })).filter(r => /^\d{1,3}$/.test(r.cells[0]) && r.cells.length >= 4)
  const licence = items.filter(r => /licen[cs]e\s+fee/i.test(r.cells[1] ?? ''))
  const first = licence[0]
  // The quantity is the first decimal number after the description (an HSN code has no decimals).
  const qty = first ? first.cells.slice(2).find(c => /^\d[\d,]*\.\d+$/.test(c)) : undefined
  const monthlyAmount = first ? amountOf(first.cells[first.cells.length - 1]) : null
  const products = first ? (lines[first.i + 1] ?? '').split('\t')[0] : ''
  const modules = /^Month\s+\d/i.test(products) ? [] : products.split(/\s*,\s*/).map(m => m.trim()).filter(m => m && m.length <= 80)
  const onboarding = items.find(r => /onboarding/i.test(r.cells[1] ?? ''))

  const total = totalCell?.amount ?? null
  const stores = qty ? Math.round(Number(qty.replace(/,/g, ''))) : null
  return {
    invoiceNumber: invoiceNumber.slice(0, 60),
    invoiceDate: date,
    billTo,
    country,
    currency,
    total,
    balanceDue: balance?.amount ?? null,
    paid: total !== null && total > 0 && balance?.amount === 0,
    stores: stores !== null && stores > 0 && stores <= 100000 ? stores : null,
    monthlyAmount,
    mrrUsd: currency === 'USD' && monthlyAmount !== null ? monthlyAmount : null,
    monthsBilled: licence.length,
    onboardingFee: onboarding ? amountOf(onboarding.cells[onboarding.cells.length - 1]) : null,
    modules,
    totalWritten: total !== null ? `${currency || ''} ${money(total)}`.trim() : '',
  }
}
