// Rows copied from the Taqtics Process or Audit list (or typed as "FORMID  Name" lines) read into use
// cases: the Form ID and the checklist's name. Every other column (owner, date, period, stores, users)
// is ignored, and a row cut short by the copy still counts as long as its Form ID is there.

export type PastedUseCase = { formId: string; title: string }

/**
 * A Taqtics form or audit ID: capital letters then digits, e.g. IPLFORM753, ADTFORM41. At least four
 * capitals, so words like "Store1" or "Day2" in a typed requirement are not taken for IDs.
 */
const ID = /^[A-Z][A-Z_-]{3,}\d+$/
const LINE = /^([A-Z][A-Z_-]{3,}\d+)(?:\s+(.*))?$/

/**
 * The forms to spread over rows when this text is pasted into a use case field, or null to let the
 * paste happen as usual: a single plain ID typed or pasted into the Form ID box stays a normal paste.
 */
export function pastedRows(text: string): PastedUseCase[] | null {
  const rows = parseUseCasePaste(text)
  return rows.length > 1 || (rows.length === 1 && (text.includes('\t') || !!rows[0].title)) ? rows : null
}

/** The forms in pasted text, in order, each ID once (the first name seen wins). */
export function parseUseCasePaste(text: string): PastedUseCase[] {
  const found = new Map<string, PastedUseCase>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/ /g, ' ').trim()
    if (!line) continue
    let formId: string | null = null
    let title = ''
    if (line.includes('\t')) {
      // A copied table row: the ID is the first cell that looks like one, the name the next non-empty cell.
      const cells = line.split('\t').map(c => c.trim())
      const at = cells.findIndex(c => ID.test(c))
      if (at < 0) continue
      formId = cells[at]
      title = cells.slice(at + 1).find(c => c) ?? ''
    } else {
      // A typed line: "IPLFORM702  03 Bain-Marie Temperature Record v3". Two or more spaces end the name.
      const m = LINE.exec(line)
      if (!m) continue
      formId = m[1]
      title = (m[2] ?? '').split(/\s{2,}/)[0].trim()
    }
    const key = formId.toUpperCase()
    if (!found.has(key)) found.set(key, { formId: key, title: title.replace(/\s+/g, ' ').slice(0, 200) })
  }
  return [...found.values()]
}

/**
 * The module for pasted rows: the Audit module when every ID says AUDIT, otherwise the checklist module.
 * Prefixes like ADT or IPL are the client's account, not the module, so only the word AUDIT counts.
 */
export function pastedModule(rows: PastedUseCase[], modules: string[], fallback: string): string {
  const audit = modules.find(m => /audit/i.test(m))
  return audit && rows.length && rows.every(r => /AUDIT/i.test(r.formId)) ? audit : fallback
}
