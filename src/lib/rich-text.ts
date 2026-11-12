/**
 * Notes and remarks are stored as plain text with three light markers, so old notes, emails and
 * exports keep reading normally:  **bold**,  *italic*,  and a line starting with "# " for larger text.
 */
export type TextFormat = 'bold' | 'italic' | 'larger'

export interface FormattedText { value: string; start: number; end: number }

const MARKER: Record<'bold' | 'italic', string> = { bold: '**', italic: '*' }
const LARGER = '# '

/** Applies or removes a format on the selected text, returning the new value and selection. */
export function applyFormat(value: string, start: number, end: number, format: TextFormat): FormattedText {
  if (format === 'larger') return toggleLarger(value, start, end)
  const marker = MARKER[format]
  // A double-clicked word on Windows includes its trailing space; keep that space outside the markers.
  while (end > start && /\s/.test(value[end - 1])) end--
  // Stars touching the selection: bold needs two on each side, italic an odd run (* or ***),
  // so italic never mistakes a bold marker's inner star for its own.
  const before = /\*+$/.exec(value.slice(0, start))?.[0].length ?? 0
  const after = /^\*+/.exec(value.slice(end))?.[0].length ?? 0
  const wrapped = format === 'bold' ? before >= 2 && after >= 2 : before % 2 === 1 && after % 2 === 1
  if (wrapped) {
    return {
      value: value.slice(0, start - marker.length) + value.slice(start, end) + value.slice(end + marker.length),
      start: start - marker.length,
      end: end - marker.length,
    }
  }
  const selected = value.slice(start, end)
  return {
    value: value.slice(0, start) + marker + selected + marker + value.slice(end),
    start: start + marker.length,
    end: end + marker.length,
  }
}

function toggleLarger(value: string, start: number, end: number): FormattedText {
  const from = value.lastIndexOf('\n', start - 1) + 1
  const lineEnd = value.indexOf('\n', Math.max(end - (end > start ? 1 : 0), start))
  const to = lineEnd === -1 ? value.length : lineEnd
  const lines = value.slice(from, to).split('\n')
  const remove = lines.every(line => line.startsWith(LARGER))
  let shiftStart = 0
  let shiftEnd = 0
  const next = lines.map((line, i) => {
    const delta = remove ? -LARGER.length : line.startsWith(LARGER) ? 0 : LARGER.length
    if (i === 0) shiftStart = delta
    shiftEnd += delta
    return delta < 0 ? line.slice(LARGER.length) : delta > 0 ? LARGER + line : line
  }).join('\n')
  return {
    value: value.slice(0, from) + next + value.slice(to),
    start: Math.max(from, start + shiftStart),
    end: Math.max(from, end + shiftEnd),
  }
}

export interface InlinePart { text: string; bold?: boolean; italic?: boolean }
export interface FormattedLine { larger: boolean; parts: InlinePart[] }

const INLINE = /\*\*\*(?=[^\s*])([^*\n]*?[^\s*]|[^\s*])\*\*\*|\*\*(?=\S)([\s\S]*?\S)\*\*|\*(?=[^\s*])([^*\n]*?[^\s*]|[^\s*])\*/g

/** Splits stored text into lines and bold / italic runs for display. Unpaired markers stay as typed. */
export function parseFormatted(text: string): FormattedLine[] {
  return text.split('\n').map(raw => {
    const larger = raw.startsWith(LARGER)
    const line = larger ? raw.slice(LARGER.length) : raw
    const parts: InlinePart[] = []
    let last = 0
    for (const match of line.matchAll(INLINE)) {
      if (match.index > last) parts.push({ text: line.slice(last, match.index) })
      if (match[1] !== undefined) parts.push({ text: match[1], bold: true, italic: true })
      else if (match[2] !== undefined) parts.push({ text: match[2], bold: true })
      else parts.push({ text: match[3], italic: true })
      last = match.index + match[0].length
    }
    if (last < line.length) parts.push({ text: line.slice(last) })
    return { larger, parts }
  })
}

/** The text without its markers, for previews, notifications and emails. */
export function plainText(text: string): string {
  return parseFormatted(text).map(line => line.parts.map(part => part.text).join('')).join('\n')
}
