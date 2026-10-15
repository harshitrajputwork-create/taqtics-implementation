import { createHash } from 'node:crypto'
import { unzipSync, strFromU8 } from 'fflate'
import { getDocumentProxy } from 'unpdf'
import { buildScopePlan, scopeItemId, scopeWarnings } from './cof-plan'
import { validateScope } from './cof-validation'
import { parseCofConditions } from './cof-conditions'
import type { CofContact, CofImportResult, CofScope, ScopeGroup } from './cof-types'

export const MAX_COF_BYTES = 8 * 1024 * 1024
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const MAX_TEXT = 500_000
const MAX_ZIP_ENTRIES = 2_000
const MAX_PAGE_ITEMS = 10_000

const GROUP_HEADINGS: Record<string, ScopeGroup> = { 'general': 'general', 'modules': 'modules', 'product add-ons': 'product_addons', 'product addons': 'product_addons', 'platform add-ons': 'platform_addons', 'platform addons': 'platform_addons' }
const groupOf = (text: string): ScopeGroup | undefined => GROUP_HEADINGS[text.replace(/\s+/g, ' ').trim().toLowerCase()]

function clean(value: string): string {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\u00a0/g, ' ').trim()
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

function docxLines(data: Uint8Array): string[] {
  let entries = 0
  const zip = unzipSync(data, { filter(entry) {
    // A forged ZIP64 entry count otherwise makes unzip loop over billions of empty entries.
    if (++entries > MAX_ZIP_ENTRIES) throw new Error('This Word document has too many parts to read. Export it as PDF and try again.')
    if (entry.name !== 'word/document.xml') return false
    if (entry.originalSize > 4_000_000) throw new Error('This Word document is too large to read. Export a smaller COF.')
    return true
  } })
  if (!zip['word/document.xml']) throw new Error('This file is not a Word COF. Upload a .docx or PDF file.')
  const xml = strFromU8(zip['word/document.xml'])
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('This Word document uses an unsupported format. Export it as PDF and try again.')
  const lines: string[] = []
  // Read document order and preserve table cells. We never render uploaded XML or HTML.
  for (const element of wordElements(xml, ['tr', 'p'])) {
    if (element.tag === 'tr') {
      lines.push(wordElements(element.inner, ['tc']).map(cell => clean(wordElements(cell.inner, ['p']).map(p => xmlText(p.inner)).join(' '))).join('\t'))
    } else lines.push(clean(xmlText(element.inner)))
  }
  return lines.filter(Boolean)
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
    return lines
  } finally { await pdf.loadingTask.destroy() }
}

function rowValue(lines: string[], label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const expression = new RegExp(`^${escaped}(?:\\t|\\s{2,}|\\s*:\\s*)(.+)$`, 'i')
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(expression)
    if (match) {
      let value = match[1].replace(/\t/g, ' ')
      // Multiline contact details are separate PDF rows.
      if (/spoc|project manager/i.test(label) && lines[i + 1] && /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(lines[i + 1])) value += `, ${lines[i + 1]}`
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

/** Reads the scope sheet by content, regardless of its annexure number. */
export function parseScopeLines(lines: string[]): { scope: CofScope; annexure: string; excerpt: string; warnings: string[] } {
  const start = lines.findIndex(l => /^(?:platform\s+)?configuration\s*(?:&|and)?\s*(?:onboarding\s+)?scope(?:\s+sheet)?\s*$/i.test(l))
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
  const country = ['India', 'United Arab Emirates', 'Saudi Arabia', 'United States', 'United Kingdom', 'Singapore', 'Malaysia', 'Indonesia', 'Philippines', 'Thailand', 'Vietnam', 'Australia', 'Canada', 'South Africa', 'Qatar', 'Kuwait', 'Bahrain', 'Oman'].find(c => new RegExp(`\b${c}\b`, 'i').test(address)) || ''
  const url = rowValue(lines, 'Customer Platform URL')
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

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/
const PHONE = /^[\d\s()+.-]{7,40}$/

/**
 * The client SPOC from the scope sheet ("Name, Role, email"), with the phone
 * number and any missing details from Part A's authorised point of contact.
 */
export function parseClientContact(lines: string[], clientSpoc: string): CofContact | null {
  const parts = clientSpoc.split(/\s*[,;|]\s*/).map(part => part.trim()).filter(Boolean)
  const plain = parts.filter(part => !EMAIL.test(part) && !PHONE.test(part))
  let name = plain[0] ?? ''
  let email = parts.join(' ').match(EMAIL)?.[0] ?? ''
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
      email ||= line.match(/^E-?mail[^\t]*\t(.+)$/i)?.[1].match(EMAIL)?.[0] ?? ''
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
