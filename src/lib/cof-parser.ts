import { createHash } from 'node:crypto'
import { Inflate, strFromU8 } from 'fflate'
import { getDocumentProxy } from 'unpdf'
import { buildScopePlan, scopeItemId, scopeWarnings } from './cof-plan'
import { validateScope } from './cof-validation'
import { parseCofConditions } from './cof-conditions'
import type { CofContact, CofImportResult, CofScope, ScopeGroup } from './cof-types'
import { cofDetails, type CofDetails } from './cof-details'
import { invoiceDetails, type InvoiceDetails } from './invoice-details'

export const MAX_COF_BYTES = 8 * 1024 * 1024
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const MAX_TEXT = 500_000
const MAX_ZIP_ENTRIES = 2_000
const MAX_PAGE_ITEMS = 10_000
const MAX_LINE = 2_000
const MAX_DOCUMENT_XML = 4_000_000

const GROUP_HEADINGS: Record<string, ScopeGroup> = { 'general': 'general', 'modules': 'modules', 'product add-ons': 'product_addons', 'product addons': 'product_addons', 'platform add-ons': 'platform_addons', 'platform addons': 'platform_addons' }
const groupOf = (text: string): ScopeGroup | undefined => GROUP_HEADINGS[text.replace(/\s+/g, ' ').trim().toLowerCase()]

// Every line is bounded before any pattern runs on it: no line breaks inside, whitespace
// runs of at most two (so "two or more spaces" still separates a label) and MAX_LINE characters.
function bounded(value: string): string {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[\n\r\u2028\u2029]/g, ' ').replace(/[^\S\t]{3,}/g, '  ').slice(0, MAX_LINE)
}
function clean(value: string): string {
  return bounded(value).replace(/\u00a0/g, ' ').trim()
}
function supplied(value: string): string {
  const v = clean(value)
  return /^(?:[—–\-�●\s]+|client to complete|to be completed by client|to be confirmed|\[.*\]|\{.*\})$/i.test(v) ? '' : v
}

// Finds <w:tag ...>...</w:tag> elements in one pass. Lazy regexes rescan to the
// end of the document for every unclosed tag, so a crafted file could take minutes.
function wordElements(xml: string, tags: string[]): { tag: string; inner: string }[] {
  const open = new RegExp(`<w:(${tags.join('|')})\\b`, 'g')
  // The first occurrence at or after a position, reused while it is still ahead.
  const found = new Map<string, { from: number; at: number }>()
  const find = (needle: string, from: number) => {
    const cached = found.get(needle)
    if (cached && from >= cached.from && (cached.at === -1 || from <= cached.at)) return cached.at
    const at = xml.indexOf(needle, from)
    found.set(needle, { from, at })
    return at
  }
  const elements: { tag: string; inner: string }[] = []
  for (let match = open.exec(xml); match; match = open.exec(xml)) {
    const tag = match[1]
    const tagEnd = find('>', open.lastIndex)
    if (tagEnd === -1) break
    if (xml[tagEnd - 1] === '/') {
      elements.push({ tag, inner: '' })
      open.lastIndex = tagEnd + 1
      continue
    }
    const close = find(`</w:${tag}>`, tagEnd + 1)
    if (close === -1) continue
    elements.push({ tag, inner: xml.slice(tagEnd + 1, close) })
    open.lastIndex = close + `</w:${tag}>`.length
  }
  return elements
}

function xmlText(xml: string): string {
  return wordElements(xml, ['t']).map(element => element.inner).join('')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n: string) => { const code = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n); return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '' })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

/**
 * Reads word/document.xml from the ZIP central directory and inflates it in small
 * steps. Header sizes are not trusted: duplicate entries are rejected and inflating
 * stops once the output passes MAX_DOCUMENT_XML, so a ZIP bomb cannot pin the CPU.
 */
function docxDocument(data: Uint8Array): Uint8Array {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const notWord = () => new Error('This file is not a Word COF. Upload a .docx or PDF file.')
  const unsupported = () => new Error('This Word document uses an unsupported format. Export it as PDF and try again.')
  const tooLarge = () => new Error('This Word document is too large to read. Export a smaller COF.')
  const stop = Math.max(0, data.length - 65_557)
  let end = data.length - 22
  while (end >= stop && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < stop) throw notWord()
  let count = view.getUint16(end + 10, true), at = view.getUint32(end + 16, true)
  // A ZIP64 record overrides those fields, so its (possibly forged) entry count is checked too.
  if (end >= 20 && view.getUint32(end - 20, true) === 0x07064b50) {
    const z = view.getUint32(end - 12, true)
    if (view.getUint32(z, true) === 0x06064b50) { count = Number(view.getBigUint64(z + 32, true)); at = Number(view.getBigUint64(z + 48, true)) }
  }
  if (count > MAX_ZIP_ENTRIES) throw new Error('This Word document has too many parts to read. Export it as PDF and try again.')
  const names = new Set<string>()
  let entry: { method: number; size: number; originalSize: number; local: number } | undefined
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw unsupported()
    const nameLength = view.getUint16(at + 28, true)
    const name = strFromU8(data.subarray(at + 46, at + 46 + nameLength), true)
    if (names.has(name)) throw unsupported()
    names.add(name)
    if (name === 'word/document.xml') entry = { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), originalSize: view.getUint32(at + 24, true), local: view.getUint32(at + 42, true) }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  if (!entry) throw notWord()
  if (entry.size === 0xffffffff || entry.local === 0xffffffff) throw unsupported() // ZIP64 sizes; a COF never needs them.
  if (entry.originalSize > MAX_DOCUMENT_XML) throw tooLarge()
  if (view.getUint32(entry.local, true) !== 0x04034b50) throw unsupported()
  const start = entry.local + 30 + view.getUint16(entry.local + 26, true) + view.getUint16(entry.local + 28, true)
  const compressed = data.subarray(start, start + entry.size)
  if (compressed.length !== entry.size) throw unsupported()
  if (entry.method === 0) { if (entry.size > MAX_DOCUMENT_XML) throw tooLarge(); return compressed }
  if (entry.method !== 8) throw unsupported()
  const chunks: Uint8Array[] = []
  let total = 0
  const inflate = new Inflate(chunk => {
    total += chunk.length
    if (total > MAX_DOCUMENT_XML) throw tooLarge()
    chunks.push(chunk)
  })
  // 4 KB of deflate expands to at most about 4 MB, so one step cannot overshoot the cap by much.
  for (let i = 0; i < compressed.length; i += 4096) inflate.push(compressed.subarray(i, i + 4096), i + 4096 >= compressed.length)
  const xml = new Uint8Array(total)
  chunks.reduce((offset, chunk) => { xml.set(chunk, offset); return offset + chunk.length }, 0)
  return xml
}

function docxLines(data: Uint8Array): string[] {
  const xml = strFromU8(docxDocument(data))
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('This Word document uses an unsupported format. Export it as PDF and try again.')
  const lines: string[] = []
  // Read document order and preserve table cells. We never render uploaded XML or HTML.
  for (const element of wordElements(xml, ['tr', 'p'])) {
    if (element.tag === 'tr') {
      lines.push(wordElements(element.inner, ['tc']).map(cell => clean(wordElements(cell.inner, ['p']).map(p => xmlText(p.inner)).join(' '))).join('\t'))
    } else lines.push(clean(xmlText(element.inner)))
  }
  return lines.map(bounded).filter(Boolean)
}

async function pdfLines(data: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(data, { stopAtErrors: true })
  try {
    if (pdf.numPages > 60) throw new Error('This PDF has more than 60 pages. Upload only the COF and its scope annexure.')
    const lines: string[] = []
    let length = 0
    let columns: number[] | null = null
    let lastTableRow = -1
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const content = await page.getTextContent()
      if (content.items.length > MAX_PAGE_ITEMS) throw new Error('This PDF contains too much text. Upload only the COF and scope annexure.')
      const rows: { y: number; items: { x: number; width: number; text: string }[] }[] = []
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue
        const y = item.transform[5]
        let row = rows.find(r => Math.abs(r.y - y) < 2.2)
        if (!row) { row = { y, items: [] }; rows.push(row) }
        row.items.push({ x: item.transform[4], width: item.width, text: item.str })
      }
      for (const row of rows.sort((a, b) => b.y - a.y)) {
        const items = row.items.sort((a, b) => a.x - b.x)
        const line = items.map((item, i) => `${i ? item.x - (items[i - 1].x + items[i - 1].width) > 9 ? '\t' : ' ' : ''}${item.text}`).join('')
        length += line.length
        if (length > MAX_TEXT) throw new Error('This PDF contains too much text. Upload only the COF and scope annexure.')
        if (/^\d+$/.test(line.trim()) && row.y < 45) continue // Page footer, never a quantity cell.
        if (/^(?:\d+[.)]?\s+(?:CLIENT|ONBOARDING|IMPLEMENTATION|MODULES|CONFIGURATION|TRAINING|HOW|SIGNATURES)\b|ANNEXURE\b)/i.test(line.trim())) { columns = null; lastTableRow = -1 }
        const segments: { x: number; text: string }[] = []
        for (let i = 0; i < items.length; i++) {
          const item = items[i], previous = items[i - 1]
          if (!previous || item.x - (previous.x + previous.width) > 9) segments.push({ x: item.x, text: item.text.trim() })
          else segments[segments.length - 1].text += ` ${item.text.trim()}`
        }
        const headings = segments.map(s => s.text.toLowerCase())
        if (headings[0] === '#' && headings[1]?.startsWith('module') && headings.includes('in scope')) {
          columns = segments.map(s => s.x)
          lastTableRow = -1
          lines.push(clean(line))
        } else if (columns && groupOf(segments.map(s => s.text).join(' '))) {
          // Group headings span the table; they never continue the previous row.
          lines.push(clean(segments.map(s => s.text).join(' ')))
          lastTableRow = -1
        } else if (columns) {
          const cells: string[] = columns.map(() => '')
          for (const item of items) {
            let col = 0
            for (let i = 1; i < columns.length; i++) if (item.x >= columns[i] - 5) col = i
            cells[col] += `${cells[col] ? ' ' : ''}${item.text.trim()}`
          }
          if (!cells[0] && lastTableRow >= 0) {
            const previous = lines[lastTableRow].split('\t')
            lines[lastTableRow] = cells.map((cell, i) => [previous[i], cell].filter(Boolean).join(' ')).join('\t')
          } else {
            lines.push(cells.join('\t'))
            lastTableRow = lines.length - 1
          }
        } else lines.push(clean(line))
      }
      page.cleanup()
    }
    if (lines.join('').length < 100) throw new Error('This PDF has no readable text. Upload the original COF export or a searchable PDF; scanned images cannot be read here.')
    return lines.map(bounded)
  } finally { await pdf.loadingTask.destroy() }
}

function rowValue(lines: string[], label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // One whitespace loop per branch; supplied() trims whatever space starts the value.
  const expression = new RegExp(`^${escaped}(?:\\t|\\s\\s|\\s*:)(.+)$`, 'i')
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(expression)
    if (match) {
      let value = match[1].replace(/\t/g, ' ')
      // Multiline contact details are separate PDF rows.
      if (/spoc|project manager/i.test(label) && lines[i + 1] && emailIn(lines[i + 1]) === lines[i + 1]) value += `, ${lines[i + 1]}`
      return supplied(value)
    }
  }
  return ''
}

function section(lines: string[], from: RegExp, to: RegExp): string[] {
  const start = lines.findIndex(l => from.test(l))
  if (start < 0) return []
  const end = lines.findIndex((l, i) => i > start && to.test(l))
  return lines.slice(start + 1, end < 0 ? undefined : end)
}

// E-signature services (Sign Swiftly) stamp every page with a footer and append an audit certificate;
// neither is part of the COF, and a footer can land inside a scope row.
const SIGNATURE_FOOTER = /Sign Swiftly *[·•|] *Record +[\w-]+ *[·•|] *Page +\d+ +of +\d+/gi
export function withoutSignatureStamps(lines: string[]): string[] {
  const certificate = lines.findIndex((line, i) => /^CERTIFICATE OF COMPLETION$/i.test(line.trim()) && /electronic signature audit record/i.test(lines[i + 1] ?? ''))
  return (certificate < 0 ? lines : lines.slice(0, certificate)).flatMap(line => {
    if (!/Sign Swiftly/i.test(line)) return [line]
    const cleaned = line.replace(SIGNATURE_FOOTER, '').replace(/ +(?=\t)|(?<=\t) +/g, '').trim()
    return cleaned ? [cleaned] : []
  })
}

/** Reads the scope sheet by content, regardless of its annexure number. */
export function parseScopeLines(rawLines: string[]): { scope: CofScope; annexure: string; excerpt: string; warnings: string[] } {
  const lines = withoutSignatureStamps(rawLines)
  const start = lines.findIndex(l => /^(?:platform\s+)?configuration(?:\s*(?:&|and))?\s*(?:onboarding\s+)?scope(?:\s+sheet)?\s*$/i.test(l))
  if (start < 0) throw new Error('The configuration scope sheet was not found. Upload the complete COF with its scope annexure, not only the subscription pages.')
  const next = lines.findIndex((l, i) => i > start && /^ANNEXURE\s+[IVX\d]+\s*$/i.test(l))
  const scopeLines = lines.slice(start, next < 0 ? undefined : next)
  const annexure = lines.slice(Math.max(0, start - 4), start).reverse().find(l => /^ANNEXURE\s+[IVX\d]+\s*$/i.test(l)) || 'Configuration scope sheet'
  const tableHeading = /^(?:\d+[.)]?\s*)?modules,?\s+features\s*(?:&|and)\s*add-?ons\s+in\s+scope$/i
  const tableLines = section(scopeLines, tableHeading, /^(?:\d+[.)]?\s*)?how (?:onboarding|implementation) works$/i)
  if (!tableLines.length) throw new Error('The “Modules, Features & Add-ons in Scope” table was not found. Upload the complete signed COF in the current scope sheet format.')
  const warnings: string[] = []
  const items: CofScope['items'] = []
  let group: ScopeGroup | undefined
  let phased = false
  for (const line of tableLines) {
    const cells = line.split('\t').map(clean)
    const filled = cells.filter(Boolean)
    if (tableHeading.test(line.trim())) continue // The heading repeats when the table continues on the next page.
    if (cells[0] === '#') { phased ||= cells.some(cell => /^phase$/i.test(cell)); continue }
    if (filled.length === 1 && groupOf(filled[0])) { group = groupOf(filled[0]); continue }
    if (/^\d+$/.test(cells[0]) && cells.length >= 3) {
      const label = cells[1], answer = cells[2]
      if (!label) { warnings.push(`Could not read scope row ${cells[0]}. Check it in the document.`); continue }
      if (!/^(?:yes|no)$/i.test(answer)) warnings.push(`${label}: the COF shows “${answer || 'blank'}” for In Scope. It is treated as not included; correct it if the signed COF says otherwise.`)
      const base = scopeItemId(label) || `item-${cells[0]}`
      let id = base
      for (let n = 2; items.some(item => item.id === id); n++) id = `${base}-${n}`
      items.push({ id, group: group ?? 'general', label, included: /^yes$/i.test(answer), quantity: supplied(cells[3] ?? '') })
    }
    // Other lines are wrapped Phase cells ("Phase 2: 40"), which this version does not track.
  }
  if (!items.length) throw new Error('The scope rows could not be read. Upload the original PDF or Word COF export.')
  const period = rowValue(scopeLines, 'Onboarding Period') || rowValue(scopeLines, 'Implementation Period') || rowValue(lines, 'Onboarding Period')
  const days = period.match(/^(\d+)\s*(?:calendar\s*)?days?$/i)
  const clientArea = section(lines, /^Part A\b/i, /^Part B\b/i)
  const address = rowValue(clientArea, 'Registered Address')
  const country = ['India', 'United Arab Emirates', 'Saudi Arabia', 'United States', 'United Kingdom', 'Singapore', 'Malaysia', 'Indonesia', 'Philippines', 'Thailand', 'Vietnam', 'Australia', 'Canada', 'South Africa', 'Qatar', 'Kuwait', 'Bahrain', 'Oman'].find(c => new RegExp(`\\b${c}\\b`, 'i').test(address)) || ''
  // A COF sent before the workspace exists shows a blank to fill in (https://____.taqtics.co/); keep it empty.
  const url = rowValue(lines, 'Customer Platform URL').replace(/^.*_{3,}.*$/, '')
  const scope = validateScope({ version: 2,
    reference: rowValue(scopeLines, 'COF Reference') || rowValue(scopeLines, 'Document Reference'),
    client: { name: rowValue(scopeLines, 'Client') || rowValue(clientArea, 'Registered Company Name'), country, accountUrl: url && /^[\w.-]+\.\w+(?:\/.*)?$/.test(url) ? `https://${url}` : /^https?:\/\//i.test(url) ? url : '', salesSpoc: rowValue(lines, 'Sales Executive') },
    implementationDays: days && Number(days[1]) <= 366 ? Number(days[1]) : null,
    contacts: { clientSpoc: rowValue(scopeLines, 'Client SPOC'), projectManager: rowValue(scopeLines, 'Taqtics Project Manager') },
    items,
    conditions: parseCofConditions(scopeLines.join('\n').slice(0, 24000)),
  })
  if (phased || /^yes$/i.test(rowValue(lines, 'Phased Roll-Out'))) warnings.push('This COF uses a phased roll-out. Phases are not tracked yet: the plan covers the whole scope in one onboarding period from the first fee receipt.')
  if (country) warnings.push('Country was read from the registered address. Check it in Client details.')
  return { scope, annexure, excerpt: scopeLines.join('\n').slice(0, 24000), warnings: [...warnings, ...scopeWarnings(scope)] }
}

// Tested only against single bounded tokens, so it never scans a long run of text.
const EMAIL = /^[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}$/
function emailIn(text: string): string {
  for (const token of text.split(/[^\w.+@-]+/)) {
    const candidate = token.length <= 320 ? token.replace(/\.+$/, '') : '' // "Write to a@b.com."
    if (EMAIL.test(candidate)) return candidate
  }
  return ''
}
const PHONE = /^[\d\s()+.-]{7,40}$/

/**
 * The client SPOC from the scope sheet ("Name, Role, email"), with the phone
 * number and any missing details from Part A's authorised point of contact.
 */
export function parseClientContact(lines: string[], clientSpoc: string): CofContact | null {
  const parts = clientSpoc.split(/\s*[,;|]\s*/).map(part => part.trim()).filter(Boolean)
  const plain = parts.filter(part => !emailIn(part) && !PHONE.test(part))
  let name = plain[0] ?? ''
  let email = emailIn(parts.join(' '))
  let phone = parts.find(part => PHONE.test(part)) ?? ''
  const department = plain.slice(1).join(', ')
  // Part A lists the client's contact first (Part B is Taqtics), so the first match is the client.
  const at = lines.findIndex(line => {
    const match = line.match(/^Authori[sz]ed Point of Contact\t(.+)$/i)
    return !!match && (!name || match[1].trim().toLowerCase() === name.toLowerCase())
  })
  if (at >= 0) {
    name ||= lines[at].split('\t')[1].trim()
    for (const line of lines.slice(at + 1, at + 4)) {
      phone ||= line.match(/^(?:Contact Number|Phone|Mobile)[^\t]*\t(.+)$/i)?.[1].trim() ?? ''
      email ||= emailIn(line.match(/^E-?mail[^\t]*\t(.+)$/i)?.[1] ?? '')
    }
  }
  return name ? { name: name.slice(0, 200), department: department.slice(0, 200), email: email.slice(0, 320), phone: PHONE.test(phone) ? phone : '' } : null
}

export async function parseCofFile(file: File, kind: 'upload' | 'proposal' = 'upload'): Promise<CofImportResult> {
  if (!file.size || file.size > MAX_COF_BYTES) throw new Error('Choose a COF file between 1 byte and 8 MB.')
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (extension !== 'pdf' && extension !== 'docx') throw new Error('Upload a PDF or Word (.docx) COF.')
  const data = new Uint8Array(await file.arrayBuffer())
  const sha256 = createHash('sha256').update(data).digest('hex')
  const pdf = extension === 'pdf'
  if (pdf ? new TextDecoder().decode(data.slice(0, 5)) !== '%PDF-' : data[0] !== 0x50 || data[1] !== 0x4b) throw new Error('The file content does not match its extension. Upload the original COF export.')
  let lines: string[]
  try { lines = pdf ? await pdfLines(data) : docxLines(data) }
  catch (error) {
    if (error instanceof Error && /password/i.test(error.message)) throw new Error('This PDF is password protected. Upload an unlocked copy of the COF.')
    if (error instanceof Error && /upload|export|too|readable|unsupported|60 pages/i.test(error.message)) throw error
    throw new Error('This document could not be read. Export a fresh PDF or Word COF and try again.')
  }
  if (lines.join('').length > MAX_TEXT) throw new Error('This COF contains too much text. Upload a smaller document.')
  const parsed = parseScopeLines(lines)
  return { scope: parsed.scope, source: { kind, fileName: clean(file.name).slice(0, 240), mimeType: pdf ? 'application/pdf' : DOCX_MIME, sha256, annexure: parsed.annexure, excerpt: parsed.excerpt }, warnings: parsed.warnings, plan: buildScopePlan(parsed.scope), contact: parseClientContact(lines, parsed.scope.contacts.clientSpoc) }
}

/**
 * Reads only the account details (client, contact, subdomain, stores, MRR…) for prefilling
 * "Add an implementation". Unlike parseCofFile it needs no scope sheet, so older COFs work too.
 * A scanned COF has no text to read: it returns `unreadable` instead of throwing.
 */
/** The text lines of a PDF or Word document, or why there are none (a scan, a password). */
export async function documentLines(file: File): Promise<{ lines: string[] } | { unreadable: string }> {
  if (!file.size || file.size > MAX_COF_BYTES) throw new Error('Choose a file between 1 byte and 8 MB.')
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (extension !== 'pdf' && extension !== 'docx') return { unreadable: 'Only PDF and Word files can be read.' }
  const data = new Uint8Array(await file.arrayBuffer())
  const pdf = extension === 'pdf'
  if (pdf ? new TextDecoder().decode(data.slice(0, 5)) !== '%PDF-' : data[0] !== 0x50 || data[1] !== 0x4b) throw new Error('The file content does not match its extension. Upload the original export.')
  try { return { lines: pdf ? await pdfLines(data) : docxLines(data) } }
  catch (error) {
    if (error instanceof Error && /no readable text/i.test(error.message)) return { unreadable: 'It is a scanned image, so there is no text to read.' }
    if (error instanceof Error && /password/i.test(error.message)) return { unreadable: 'This PDF is password protected.' }
    return { unreadable: 'It could not be read.' }
  }
}

/**
 * Reads only the account details (client, contact, subdomain, stores, MRR…) for prefilling
 * "Add an implementation". Unlike parseCofFile it needs no scope sheet, so older COFs work too.
 * A scanned COF has no text to read: it returns `unreadable` instead of throwing.
 */
export async function readCofDetails(file: File): Promise<{ details: CofDetails | null; unreadable?: string }> {
  const read = await documentLines(file)
  if ('unreadable' in read) return { details: null, unreadable: `This COF: ${read.unreadable}`.replace('This COF: It', 'This COF') }
  return { details: cofDetails(withoutSignatureStamps(read.lines).concat(read.lines.filter(line => /^Completed:/i.test(line)))) }
}

/** Reads an invoice for the Signed documents card: number, date, paid or not, and what it bills. */
export async function readInvoiceDetails(file: File): Promise<{ details: InvoiceDetails | null; unreadable?: string }> {
  const read = await documentLines(file)
  if ('unreadable' in read) return { details: null, unreadable: `This invoice: ${read.unreadable}`.replace('This invoice: It', 'This invoice') }
  return { details: invoiceDetails(read.lines) }
}
